//authOtp.routes.js

const router = require("express").Router();
const ctrl = require("../controllers/authOtp.controller");
const { rateLimit } = require("../middleware/rateLimit");

// Apply light IP rate-limit to OTP start endpoints to prevent abuse (max 10 req/min by default)
router.post("/email/register/start", rateLimit({ windowMs: 60 * 1000, max: 10 }), ctrl.emailRegisterStart);
router.post("/email/register/verify", ctrl.emailRegisterVerify);
router.post("/email/reset/start", rateLimit({ windowMs: 60 * 1000, max: 10 }), ctrl.emailResetStart);
router.post("/email/reset/verify", ctrl.emailResetVerify);

// 发码之后的退信状态查询（2026-12-02）：Resend webhook 报 bounced 时 token 会带
// deliveryFailed，客户端在验证码页轮询这一条来提示「邮件可能没收到，点此重发」。
// ★ 按 requestId（start 回包里那张）查，**不按邮箱查** —— 按邮箱查等于给了一个
//   「这个邮箱最近有没有发过码」的探测器，而 start 本来刻意不透露用户是否存在。
// 60 次/分钟：正常 5~10 秒轮一次，够；脚本刷不出什么（只回一个布尔）。
router.get("/email/otp/status", rateLimit({ windowMs: 60 * 1000, max: 60, scope: "otp-status" }), ctrl.emailOtpStatus);

// 手机号 + 短信验证码登录（登录即注册）。start 会真发短信/扣费，限流更紧一点；
// verify 也限流，叠在 OTP 自身的 maxAttempts 之上再防一层暴力猜码。
router.post("/phone/login/start", rateLimit({ windowMs: 60 * 1000, max: 5 }), ctrl.phoneLoginStart);
router.post("/phone/login/verify", rateLimit({ windowMs: 60 * 1000, max: 20 }), ctrl.phoneLoginVerify);

module.exports = router;
