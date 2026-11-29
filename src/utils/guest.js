// src/utils/guest.js
// 游客账号的「设备键 → 稳定身份」唯一实现（铁律六：一条规则只有一处）。
//
// ★ 设备键（guestKey / deviceId）是设备侧长期保存的凭据（App 的 localStorage 一份），
//   拿到它 = 拿到这个游客账号的登录态。所以和密码同一口径：**只存 hash**，
//   库里没有明文；日志、Redis 限流桶里也不写明文（见 hashGuestKey 的调用点）。
//   hash = sha256(guestKey + GUEST_KEY_PEPPER)。
//
// ★★ pepper 缺省退回 JWT_SECRET：换了 pepper 等于所有设备键失配（老游客全部变成新号），
//   而 JWT_SECRET 本来就是生产强随机串；退回的取舍是「没有单独配 pepper 的部署照样能启动」，
//   不能让一次 merge（push main 即自动部署）因为少一个环境变量就把服务起不来。
//   生产最好单独配 GUEST_KEY_PEPPER（见 .env.example），配了之后**不要换**。
//
// ★ 合成 username / email：User 上这两个字段是 required + unique（且线上索引已经在了），
//   游客没有真实身份 —— 用由 hash 派生的稳定值既能满足索引，又不用改索引、不用放宽唯一性。
//   email 落在 guest.ideahub.local（.local 不是可投递域），**不可用于登录**；
//   username 只是占位，绑定正式账号时会被用户自己选的名字替换（升级路径写死的）。
const crypto = require("crypto");

/** 设备键长度闸：太短（可猜）与太长（塞爆索引 / Redis key）都不收。App 生成的是 32B 随机串（base64url ≈43 字符）。 */
const GUEST_KEY_MIN_LEN = 8;
const GUEST_KEY_MAX_LEN = 200;
/** 合成邮箱域：与 no-email.ideahub.local 同一类做法，.local 永不投递 */
const GUEST_EMAIL_DOMAIN = "guest.ideahub.local";
/** 游客有效期（滑动）：每次 /api/auth/guest 续期。过期 = 下次调用建新账号（旧数据留给清理脚本标记，不立即删） */
const GUEST_TTL_DAYS_DEFAULT = 90;
const GUEST_UPGRADE_EMAIL_PURPOSE = "guest_upgrade_email";
const GUEST_UPGRADE_PHONE_PURPOSE = "guest_upgrade_phone";

/** 总开关：GUEST_ACCOUNTS=off 时 /api/auth/guest 回 503，能力位 guestEnabled=false（App 隐藏游客入口）。 */
function guestAccountsEnabled() {
  return !/^(off|false|0|no|disabled)$/i.test(String(process.env.GUEST_ACCOUNTS || "on").trim());
}

/**
 * 归一 / 校验设备键。不合格返回 ""（调用方 400）。
 * @param {unknown} value
 * @returns {string}
 */
function normalizeGuestKey(value) {
  if (typeof value !== "string") return "";
  const key = value.trim();
  if (key.length < GUEST_KEY_MIN_LEN || key.length > GUEST_KEY_MAX_LEN) return "";
  return key;
}

/**
 * 从请求体取设备键。★ 同义字段：App 设计文档里叫 `guestKey`，服务端契约里同时接受 `deviceId`
 * （主人/其他客户端写法）—— 两个都看，先 guestKey 后 deviceId，一处解析。
 */
function guestKeyFromBody(body) {
  return normalizeGuestKey(body?.guestKey ?? body?.deviceId);
}

function guestPepper() {
  return process.env.GUEST_KEY_PEPPER || process.env.JWT_SECRET || "";
}

/** 明文设备键 → 落库/限流用的 hash（库里、Redis 里都只有这一个值）。 */
function hashGuestKey(guestKey) {
  return crypto.createHash("sha256").update(`${guestKey}:${guestPepper()}`).digest("hex");
}

/**
 * 由 hash 派生稳定的合成身份。
 * @param {string} guestKeyHash
 * @returns {{ username: string, email: string, displayName: string }}
 */
function guestIdentityOf(guestKeyHash) {
  const h = String(guestKeyHash);
  const suffix = (parseInt(h.slice(-4), 16) % 10000).toString().padStart(4, "0");
  return {
    username: `guest_${h.slice(0, 12)}`,
    email: `guest_${h.slice(0, 16)}@${GUEST_EMAIL_DOMAIN}`,
    displayName: `游客${suffix}`,
  };
}

/** 游客有效期（天）。env 写坏了就用默认值，不因配置错误让游客登录整体挂掉。 */
function guestTtlDays() {
  const n = Number(process.env.GUEST_TTL_DAYS);
  return Number.isFinite(n) && n > 0 ? n : GUEST_TTL_DAYS_DEFAULT;
}

/** 下一次续期到什么时候 */
function guestExpiresAt(now = new Date()) {
  return new Date(now.getTime() + guestTtlDays() * 24 * 60 * 60 * 1000);
}

/** 昵称（可选）：trim 后交给 controller 判长度；只挡类型，不在这里判长度（判长度要回 400，属于接口层）。 */
function normalizeGuestNickname(value) {
  if (value === undefined || value === null) return "";
  return String(value).trim();
}

module.exports = {
  GUEST_KEY_MIN_LEN,
  GUEST_KEY_MAX_LEN,
  GUEST_EMAIL_DOMAIN,
  GUEST_TTL_DAYS_DEFAULT,
  GUEST_UPGRADE_EMAIL_PURPOSE,
  GUEST_UPGRADE_PHONE_PURPOSE,
  guestAccountsEnabled,
  normalizeGuestKey,
  guestKeyFromBody,
  hashGuestKey,
  guestIdentityOf,
  guestTtlDays,
  guestExpiresAt,
  normalizeGuestNickname,
};
