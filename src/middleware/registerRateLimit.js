// src/middleware/registerRateLimit.js
//
// 注册加固第一层（2026-11-30）：同 IP 每小时 / 每天各一道限流。
//
// 为什么要两道：只按小时的拦不住「每小时 5 个、连刷 24 小时」这种慢速批量注册，
// 而只按天的又让攻击者在一天内把额度一次打完。两道叠起来才把「每 IP 每天最多 M 个号」
// 变成真正的上限。参数见 utils/registerPolicy（5/小时、10/天，env REGISTER_RATE_IP_HOUR /
// REGISTER_RATE_IP_DAY 可调）。
//
// ★ 计数的是**请求次数**，不是成功建号数。User 上没有注册 IP 字段（事后也判不出来），
//   所以「今天这个 IP 建了几个号」无从按账号精确统计；按请求计更严、也顺带挡住
//   「拿无效请求试探」的刷量。代价是填错一次也算一次 —— 对正常用户，5/小时的余量足够。
//
// ★ 为什么复用 rateLimit 而不是新写一个：Redis 桶（pm2 cluster 共享）、Redis 挂了回退
//   进程内计数、Retry-After 头、惰性清桶，这些都已经在 middleware/rateLimit.js 里了。
//   这里只负责「几道、窗口多长、上限多少、超限回哪个 code」。
//
// ★ 超限回 REGISTER_RATE_LIMITED（不是通用的 RATE_LIMIT_EXCEEDED）：App 要能对注册
//   单独说「注册太频繁，请稍后再试 / 换网络」，而不是把登录、评论的限流提示混用。
//   Retry-After 头与 details.retryAfter（秒）两个都给，老客户端只认状态码也退得回去。

const { rateLimit } = require("./rateLimit");
const CODES = require("../utils/errorCodes");
const { registerHourlyMax, registerDailyMax } = require("../utils/registerPolicy");

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** 返回挂到 POST /api/auth/register 前面的两个中间件（先小时、再天）。 */
function registerRateLimit() {
  return [
    rateLimit({
      windowMs: HOUR_MS,
      max: registerHourlyMax(),
      scope: "register:hour",
      code: CODES.REGISTER_RATE_LIMITED,
      message: "Too many registration attempts from this network, try again later",
    }),
    rateLimit({
      windowMs: DAY_MS,
      max: registerDailyMax(),
      scope: "register:day",
      code: CODES.REGISTER_RATE_LIMITED,
      message: "Too many accounts registered from this network today",
    }),
  ];
}

module.exports = { registerRateLimit, HOUR_MS, DAY_MS };
