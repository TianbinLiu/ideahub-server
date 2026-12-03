//otp.service.js

const crypto = require("crypto");
const OtpToken = require("../models/OtpToken");
const { badRequest, otpCooldown } = require("../utils/http");
const { sendEmailOtp } = require("./email.service");

function normEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function genCode6() {
  const n = crypto.randomInt(0, 1000000);
  return String(n).padStart(6, "0");
}

function hashCode(code) {
  const pepper = process.env.OTP_PEPPER || "dev_pepper_change_me";
  return crypto.createHash("sha256").update(`${code}:${pepper}`).digest("hex");
}

function minutesFromNow(m) {
  return new Date(Date.now() + m * 60 * 1000);
}

async function canResend(latest) {
  const cd = parseInt(process.env.OTP_RESEND_COOLDOWN_SECONDS || "60", 10);
  if (!latest?.lastSentAt) return true;
  return Date.now() - new Date(latest.lastSentAt).getTime() >= cd * 1000;
}

async function createOtp({ target, purpose }) {
  const ttl = parseInt(process.env.OTP_TTL_MINUTES || "10", 10);

  // 读取最新一条，做 resend 冷却（避免刷接口）
  const latest = await OtpToken.findOne({ target, purpose }).sort({ createdAt: -1 }).lean();
  if (latest && latest.usedAt == null && latest.expiresAt && new Date(latest.expiresAt) > new Date()) {
    const ok = await canResend(latest);
    if (!ok) badRequest("Please wait before requesting another code");
  }
  // If not ok, provide retryAfter seconds to client via otpCooldown
  if (latest && latest.usedAt == null && latest.expiresAt && new Date(latest.expiresAt) > new Date()) {
    const cd = parseInt(process.env.OTP_RESEND_COOLDOWN_SECONDS || "60", 10);
    const since = Date.now() - new Date(latest.lastSentAt).getTime();
    const retryAfter = Math.max(0, cd - Math.floor(since / 1000));
    const ok = await canResend(latest);
    if (!ok) otpCooldown("Please wait before requesting another code", retryAfter);
  }
  const code = genCode6();
  const token = await OtpToken.create({
    target,
    purpose,
    codeHash: hashCode(code),
    attempts: 0,
    usedAt: null,
    expiresAt: minutesFromNow(ttl),
    lastSentAt: new Date(),
  });

  return { code, tokenId: token._id };
}

/**
 * 发 OTP 邮件，并把 Resend 回包的 email id 写回这条 token（2026-12-02）。
 * 发信仍然只走 email.service（所有邮件从那一个出口出去）；这里多做的只有"把 id 记下来"。
 *
 * ★ 写 emailId 失败**不抛**：信已经发出去了，这时候让请求失败，用户会以为没发出去、
 *   再点一次又撞 60 秒冷却。代价只是这封信以后退信时找不到 token（依赖 webhook 的
 *   bounce → deliveryFailed 那条提示），所以打一行 error 让人看得见。
 * ★ dev 通道 / 回包没有 id 时返回 emailId:null，调用方照常回 ok。
 */
async function sendOtpEmail({ tokenId, to, code }) {
  const sent = await sendEmailOtp({ to, code });
  const emailId = sent && typeof sent.id === "string" ? sent.id.trim() : "";
  if (!tokenId || !emailId) return { ...sent, emailId: null };
  try {
    await OtpToken.updateOne({ _id: tokenId }, { $set: { emailId } });
  } catch (err) {
    console.error("[otp] 发信成功但没记上 emailId（这封的退信将找不到对应 token）：", (err && err.message) || err);
  }
  return { ...sent, emailId };
}

/**
 * 这条验证码 token 现在该不该提示「邮件可能没收到」。
 * 只认未使用、未过期的最新 token；查不到 / 过期 / 已用掉都回 false（客户端不用再提示）。
 * requestId 是 24 位 ObjectId hex；形状不对直接 false，不查库。
 */
async function otpDeliveryFailed(requestId) {
  const id = String(requestId || "").trim();
  if (!/^[a-f\d]{24}$/i.test(id)) return false;
  const doc = await OtpToken.findOne({ _id: id, usedAt: null, expiresAt: { $gt: new Date() } })
    .select("deliveryFailed")
    .lean();
  return Boolean(doc && doc.deliveryFailed);
}

async function verifyOtp({ target, purpose, code }) {
  const maxAttempts = parseInt(process.env.OTP_MAX_ATTEMPTS || "5", 10);
  const now = new Date();

  const doc = await OtpToken.findOne({ target, purpose }).sort({ createdAt: -1 });
  if (!doc) badRequest("Invalid or expired code");
  if (doc.usedAt) badRequest("Code already used");
  if (doc.expiresAt <= now) badRequest("Code expired");

  doc.attempts = (doc.attempts || 0) + 1;
  if (doc.attempts > maxAttempts) {
    doc.usedAt = now;
    await doc.save();
    badRequest("Too many attempts. Please request a new code.");
  }

  const ok = doc.codeHash === hashCode(String(code || ""));
  if (!ok) {
    await doc.save();
    badRequest("Invalid code");
  }

  doc.usedAt = now;
  await doc.save();
  return { ok: true };
}

module.exports = { normEmail, createOtp, sendOtpEmail, otpDeliveryFailed, verifyOtp };
