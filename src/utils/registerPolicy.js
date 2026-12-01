// src/utils/registerPolicy.js
//
// 注册加固（2026-11-30）的开关与参数**唯一实现**。改「注册这道闸切在哪」只改这里。
//
// 分两层，默认安全、可回退：
//   第一层（默认生效，不改 App 请求形状）：同 IP 每小时 / 每天各一道限流 + 同邮箱重复 409。
//     参数给保守默认（5/小时、10/天），环境变量 REGISTER_RATE_IP_HOUR / REGISTER_RATE_IP_DAY 可调。
//   ⚠ 旧文档里的 REGISTER_RATE_MAX（30/小时）**不再读取**：这次收紧的正是 30 这个值，
//     留着别名会让「生产上还配着旧名」变成「加固静默没生效」—— 那种配了却看不出来的失效方向。
//   第二层（默认关）：REGISTER_REQUIRE_OTP=on 时 /api/auth/register 必须带邮箱验证码。
//     ★ 默认必须是关：线上 App 走的还是无验证码那条路，打开之前 App 要先支持 OTP 流程
//     （capabilities.registerRequiresOtp 就是给 App 探的）。打开/关闭都是运维决策，
//     代码里不做任何「看起来该开了」的推断。
//
// 为什么集中在一处：两道限流器在路由装配时各读一次、controller 每次请求又读一次，
// 散着写的话「文档写 5/小时、某处写死 30」这种分叉没人发现得了（铁律六）。

/** 同 IP 每小时注册次数上限的缺省值。保守：注册是低频动作，正常用户一小时一次都算多 */
const DEFAULT_HOUR_LIMIT = 5;
/** 同 IP 每天注册次数上限的缺省值。CGNAT 出口误伤时用 env 往大调（见 .env.example） */
const DEFAULT_DAY_LIMIT = 10;

/** 注册验证码的 OTP purpose：与 /api/auth/email/register/start|verify 完全同一个用途码 */
const REGISTER_OTP_PURPOSE = "email_register";

/** 正整数 env；写坏 / 缺省时回退。限流参数写坏按**更严**的默认走，不因配置错误把保护关掉。 */
function positiveInt(raw, fallback) {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

/** 同 IP 每小时注册请求上限。env 名按本轮契约：REGISTER_RATE_IP_HOUR。 */
function registerHourlyMax() {
  return positiveInt(process.env.REGISTER_RATE_IP_HOUR, DEFAULT_HOUR_LIMIT);
}

/** 同 IP 每天注册请求上限。env 名按本轮契约：REGISTER_RATE_IP_DAY。 */
function registerDailyMax() {
  return positiveInt(process.env.REGISTER_RATE_IP_DAY, DEFAULT_DAY_LIMIT);
}

/**
 * 开关类 env 的解析：true / false / null（没写或认不出）。
 * ★ 认不出**绝不猜**：调用方 registerRequiresOtp 把它当 false（第二层保持关，默认安全方向），
 *   生产配置自检（config/preflight）另把「写了但认不出」当配置错误报出来 —— 免得运维
 *   以为打开了、实际一直没打开。
 */
function parseSwitch(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const v = raw.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(v)) return true;
  if (["0", "false", "no", "off"].includes(v)) return false;
  return null;
}

/** 第二层开关：/api/auth/register 是否强制邮箱验证码。默认关（env 没写 / 写错都算关）。 */
function registerRequiresOtp() {
  return parseSwitch(process.env.REGISTER_REQUIRE_OTP) === true;
}

module.exports = {
  DEFAULT_HOUR_LIMIT,
  DEFAULT_DAY_LIMIT,
  REGISTER_OTP_PURPOSE,
  registerHourlyMax,
  registerDailyMax,
  parseSwitch,
  registerRequiresOtp,
};
