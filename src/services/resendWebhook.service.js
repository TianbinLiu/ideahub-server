// src/services/resendWebhook.service.js
// Resend webhook 的验签 + 事件落库 + 告警（2026-12-02）。
//
// 背景：生产用 Resend 发验证码邮件，但没接 webhook —— 退信 / 投诉只在 Resend 面板里可见，
// 服务端一行日志都没有（docs/register-otp-rollout.md §8 第 3 条）。这个服务只做四件事：
//   ① 用 Svix 官方库验签（Resend 的签名头就是 svix-id / svix-timestamp / svix-signature）；
//   ② 把四类事件写进 emailEvents（幂等，见模型文件头）；
//   ③ bounced / complained 打 `[RESEND-EVENT]` 开头的 error 日志（收件人脱敏）；
//   ④ bounced 回连 OtpToken（发信时写下的 emailId）标 deliveryFailed，供客户端提示重发。
//
// ★ 验签用官方 `svix` 库，不自己写 HMAC：签名方案（v1、whsec_ 前缀、多签名空格分隔、
//   时间戳 ±5 分钟、timing-safe 比较）里任何一处抄错都是**静默**的安全问题 —— 要么永远
//   验不过（webhook 全丢），要么比较不恒定时间。官方库的 `Webhook.verify()` 把这几件事
//   一起做对，代价只是一个纯 JS 依赖（svix@1.x + standardwebhooks + fast-sha256，
//   无原生模块；2.x 要求 Node ≥22，而生产在 20.20.2，所以锁 1.x）。
// ★ 必须拿**原始字节**验签：app.js 在全局 express.json() 之前给这条路径挂了 express.raw，
//   先解析成 JSON 再 stringify 会改空白/转义，签名当场对不上。
// ★ 缺 secret 时拒绝一切请求（503），绝不放行未验签的事件 —— 这条端点不接受匿名写入。
//
// 事件字段来自 Resend 文档（2026-12-02 核对）：
//   { type, created_at, data: { email_id, to[], subject, bounce?: { type, subType, message } } }
//   - email.bounced：只有它带 data.bounce
//   - email.complained / delivered / delivery_delayed：没有 bounce
const { Webhook, WebhookVerificationError } = require("svix");
const EmailEvent = require("../models/EmailEvent");
const OtpToken = require("../models/OtpToken");
const { logSafe } = require("../utils/logSafe");

/** 面板里只勾这四类（docs/api-contract.md「Resend 邮件事件回调」） */
const SUPPORTED_EVENTS = new Set([
  "email.delivered",
  "email.bounced",
  "email.complained",
  "email.delivery_delayed",
]);

const LOG_PREFIX = "[RESEND-EVENT]";

/** 带 code 的 Error：路由按 code 决定 401 / 400 / 503，不靠 message 判断（message 会变） */
function webhookFailure(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function readSecret() {
  return String(process.env.RESEND_WEBHOOK_SECRET || "").trim();
}

/**
 * 验签并返回解析后的事件对象。
 * @param {Buffer|string} rawBody 原始请求体（不是 JSON.stringify 之后的）
 * @param {{ "svix-id"?: string, "svix-timestamp"?: string, "svix-signature"?: string }} headers
 * @throws code=WEBHOOK_NOT_CONFIGURED | WEBHOOK_BAD_SECRET | WEBHOOK_INVALID_SIGNATURE | WEBHOOK_INVALID_PAYLOAD
 */
function verifyResendWebhook(rawBody, headers) {
  const secret = readSecret();
  // ★ 没配 secret 不是「放行开发模式」，是**整条端点不可用**：宁可 503 让 Resend 重试 /
  //   让运维看见，也不能接受任何未经签名的事件（否则任何人都能伪造退信、把用户验证码标成失败）。
  if (!secret) {
    throw webhookFailure("WEBHOOK_NOT_CONFIGURED", "RESEND_WEBHOOK_SECRET is not configured");
  }
  // Resend 面板给的签名密钥恒为 whsec_ 前缀。不是这个形状 = 配错了（少了前缀、贴成了
  // API key、被换行截断），此时每一次验签都会失败；直接按配置错误报 503，别伪装成 401
  // 让日志看起来像"有人伪造"。
  if (!secret.startsWith("whsec_")) {
    throw webhookFailure("WEBHOOK_BAD_SECRET", "RESEND_WEBHOOK_SECRET must be a whsec_ signing secret");
  }

  let verifier;
  try {
    verifier = new Webhook(secret);
  } catch {
    // 前缀对但 base64 解不开 —— 同样是配置错误。★ 不把 secret 本身写进任何日志。
    throw webhookFailure("WEBHOOK_BAD_SECRET", "RESEND_WEBHOOK_SECRET is not a valid Svix secret");
  }

  try {
    return verifier.verify(rawBody, headers);
  } catch (err) {
    if (err instanceof WebhookVerificationError) {
      // Message timestamp too old / No matching signature found / Missing required headers
      throw webhookFailure("WEBHOOK_INVALID_SIGNATURE", err.message || "Invalid webhook signature");
    }
    if (err instanceof SyntaxError) {
      throw webhookFailure("WEBHOOK_INVALID_PAYLOAD", "Webhook payload is not valid JSON");
    }
    throw err;
  }
}

/**
 * 收件人脱敏：`l***@gmail.com`。域名保留（排查时要看是哪家邮箱），本地部分只留首字符。
 * 没有 @ / 空值一律回 `***`（宁可看不到，也不把一整个畸形值原样写进日志）。
 */
function maskEmail(value) {
  const s = String(value || "").trim();
  const at = s.lastIndexOf("@");
  if (at <= 0 || at === s.length - 1) return "***";
  const local = s.slice(0, at);
  const domain = s.slice(at + 1);
  return `${local.slice(0, 1)}***@${domain}`.slice(0, 200);
}

function recipientsOf(data) {
  const raw = Array.isArray(data.to) ? data.to : data.to ? [data.to] : [];
  return raw
    .map((v) => String(v || "").trim())
    .filter(Boolean)
    .slice(0, 20)
    .map((v) => v.slice(0, 320));
}

function truncate(value, max) {
  return String(value == null ? "" : value).slice(0, max);
}

function eventTime(value) {
  const d = value ? new Date(value) : null;
  return d && !Number.isNaN(d.getTime()) ? d : new Date();
}

/**
 * bounced / complained 是 error 级（以后接告警就按这个前缀和级别抓）；delivery_delayed 是 warn；
 * delivered 是 info。★ 日志里**不带 reason**：Resend 的 bounce.message 常把收件人地址原样带出来，
 * 而它只该留在库里给人工排查，不该进 pm2 日志。
 */
function logEvent(doc) {
  const to = doc.to.length ? doc.to.map(maskEmail).join(",") : "-";
  const line =
    `${LOG_PREFIX} event=${logSafe(doc.event, 64)} emailId=${logSafe(doc.emailId, 200)} ` +
    `to=${logSafe(to, 600)} bounceType=${logSafe(doc.bounceType || "-", 100)}`;
  if (doc.event === "email.bounced" || doc.event === "email.complained") console.error(line);
  else if (doc.event === "email.delivery_delayed") console.warn(line);
  else console.log(line);
}

/**
 * 处理一条已验签的事件。
 * @returns {Promise<{ duplicate: boolean, ignored?: boolean, emailId?: string, event?: string }>}
 */
async function handleResendEvent(payload) {
  if (!payload || typeof payload !== "object") return { duplicate: false, ignored: true };

  const type = String(payload.type || "").trim();
  // 面板里就算多勾了 opened / clicked，也不要因此 400 → Resend 会一直重试一条我们永远
  // 不会处理的事件。回 200 + ignored，把"不支持"留在服务端（日志按需再加）。
  if (!SUPPORTED_EVENTS.has(type)) return { duplicate: false, ignored: true, event: type };

  const data = payload.data && typeof payload.data === "object" ? payload.data : {};
  const emailId = String(data.email_id || "").trim();
  if (!emailId) {
    // 签名是真的但没有 email id：重试也不可能变好，回 200（ignored）免得无限重投。
    console.warn(`${LOG_PREFIX} event=${logSafe(type, 64)} ignored: missing data.email_id`);
    return { duplicate: false, ignored: true };
  }

  const bounce = data.bounce && typeof data.bounce === "object" ? data.bounce : {};
  // bounceType 把 type 与 subType 一起留着（"Permanent/Suppressed"）：Suppressed（收件人在
  // 抑制名单）和 MailboxFull 的处置完全不同，只留 Permanent 会把这两种混成一种。
  const bounceType = [bounce.type, bounce.subType].filter(Boolean).join("/");

  const doc = {
    emailId,
    to: recipientsOf(data),
    subject: truncate(data.subject, 500),
    event: type,
    bounceType: truncate(bounceType, 100),
    reason: truncate(bounce.message, 2000),
    createdAt: eventTime(payload.created_at),
  };

  let duplicate = false;
  try {
    await EmailEvent.create(doc);
  } catch (err) {
    if (err && err.code === 11000) duplicate = true;
    else throw err;
  }

  // ★ 先落库再打日志：重复投递（重试 / replay）不再重复刷告警。
  //   OTP 回连放在日志之后且**重复投递也照做**：万一下面这次 update 失败，Resend 重试时
  //   事件行已经在了（duplicate），但标记仍要补上 —— 幂等的是结果，不是"做过就跳过"。
  if (!duplicate) logEvent(doc);

  if (type === "email.bounced") {
    // 按 emailId 找回发信时写下的那条 OTP token；老 token（本功能上线前发的）没有 emailId，
    // 匹配不到是正常的。只标退信：complained 是"已送达、但被标垃圾"，不能让用户以为没收到。
    await OtpToken.updateMany({ emailId }, { $set: { deliveryFailed: true } });
  }

  return { duplicate, emailId, event: type };
}

module.exports = {
  SUPPORTED_EVENTS,
  verifyResendWebhook,
  handleResendEvent,
  maskEmail,
};
