module.exports = {
  VALIDATION_ERROR: "VALIDATION_ERROR",
  OTP_RESEND_COOLDOWN: "OTP_RESEND_COOLDOWN",
  COMMENT_COOLDOWN: "COMMENT_COOLDOWN",
  FEEDBACK_VALIDATION_FAILED: "FEEDBACK_VALIDATION_FAILED",
  INVALID_ID: "INVALID_ID",
  NOT_FOUND: "NOT_FOUND",
  UNAUTHORIZED: "UNAUTHORIZED",
  FORBIDDEN: "FORBIDDEN",
  DUPLICATE: "DUPLICATE",
  SERVER_ERROR: "SERVER_ERROR",
  // 通用限流（middleware/rateLimit.js 的缺省 code）。注册加固起从字面量收进枚举，
  // 值没变（一直是这个字符串），客户端按值判断的不受影响。
  RATE_LIMIT_EXCEEDED: "RATE_LIMIT_EXCEEDED",
  // ── 第三方回调（2026-12-02 Resend webhook）────────────────────────────
  // 缺 / 配错 RESEND_WEBHOOK_SECRET：整条端点不可用（503），拒绝一切未验签事件。
  WEBHOOK_NOT_CONFIGURED: "WEBHOOK_NOT_CONFIGURED",
  // Svix 签名缺失 / 不匹配 / 时间戳超出 ±5 分钟（401）。
  INVALID_SIGNATURE: "INVALID_SIGNATURE",
  // ── 注册加固（2026-11-30）──────────────────────────────────────────────
  // 第一层：同 IP 每小时 / 每天注册次数超限（429，带 Retry-After 与 details.retryAfter）。
  // 与通用 RATE_LIMIT_EXCEEDED 分开：注册有独立的用户提示与处置（不是"慢一点"）。
  REGISTER_RATE_LIMITED: "REGISTER_RATE_LIMITED",
  // 第二层：REGISTER_REQUIRE_OTP=on 时注册缺邮箱验证码（403）。App 读到
  // capabilities.registerRequiresOtp=true 却没走 OTP 流程时会拿到它。
  OTP_REQUIRED: "OTP_REQUIRED",
  PUBLIC_LIMIT_EXCEEDED: "PUBLIC_LIMIT_EXCEEDED",
  OAUTH_NOT_LINKED: "OAUTH_NOT_LINKED",
  OAUTH_UNLINK_LAST_METHOD: "OAUTH_UNLINK_LAST_METHOD",
  // 账号被平台封禁（403）。★ 与 UNAUTHORIZED(401) 分开：客户端对 401 的处置是
  // 「登出重登」，而封禁重登也没用 —— 客户端要按这个码把 message 里的原因展示出来。
  BANNED: "BANNED",
  PASSWORD_ALREADY_SET: "PASSWORD_ALREADY_SET",
  PASSWORD_NOT_SET: "PASSWORD_NOT_SET",
  INVALID_CURRENT_PASSWORD: "INVALID_CURRENT_PASSWORD",
  // ── 游客账号（2026-11-29）──────────────────────────────────────────────
  // 游客账号调用了「只有正式账号能做」的写操作（发布 / 评论 / 关注 / 私信 / 购买…）。
  // ★ 403 而不是 401：401 在 App 侧的处置是「清 token / 重登」，而游客重登还是游客 ——
  //   客户端要按这个 code 弹「绑定手机号 / 邮箱」的入口，不是把人踢回登录页。
  GUEST_FORBIDDEN: "GUEST_FORBIDDEN",
  // 游客登录总开关关着（GUEST_ACCOUNTS=off）。503：服务端明确不可用，App 隐藏入口 / 降级本机游客。
  GUEST_ACCOUNTS_OFF: "GUEST_ACCOUNTS_OFF",
  // 不是游客账号却调了升级接口（例如正式用户误调）。400，不需要客户端做特殊处置。
  NOT_GUEST: "NOT_GUEST",
  // 升级绑定时目标邮箱 / 手机号已被另一个账号占用。409，App 按设计文档给「登录老账号」入口。
  ACCOUNT_TAKEN: "ACCOUNT_TAKEN",
  // 升级绑定时想用的用户名已被占用。409，App 让用户换一个名字（与 ACCOUNT_TAKEN 分开：
  // 前者能换名字解决，后者只能去登录老账号）。
  USERNAME_TAKEN: "USERNAME_TAKEN",
};
