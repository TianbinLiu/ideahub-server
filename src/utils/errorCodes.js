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
