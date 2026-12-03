//OtpToken.js

const mongoose = require("mongoose");

const otpTokenSchema = new mongoose.Schema(
  {
    target: { type: String, required: true, index: true }, // email 或 phone
    purpose: { type: String, required: true, index: true }, // email_register / phone_login ...
    codeHash: { type: String, required: true },
    attempts: { type: Number, default: 0 },
    usedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
    // resend 冷却
    lastSentAt: { type: Date, default: null },
    // 发信那一拍从 Resend 回包拿到的 email id（2026-12-02）。webhook 按它找回这条 token：
    // bounced 时标 deliveryFailed，客户端据此提示「邮件可能没收到，点此重发」。
    // 老 token / dev 发信通道 / 短信通道没有这一位（不写这一格，sparse 索引也就不收它）。
    emailId: { type: String },
    // webhook 报告这封邮件永久退信（email.bounced）之后置真。只给客户端做提示用：
    // 不改变验码逻辑，也不代表验证码作废（用户仍可输入已收到的码）。
    deliveryFailed: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// TTL：过期自动清理（Mongo 会延迟执行，正常）
otpTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// webhook 按 emailId 回连 token。sparse：老数据 / 短信 token 的 emailId 是 null，
// 不进索引（普通索引会把它们全塞进一个 null 键）。
otpTokenSchema.index({ emailId: 1 }, { sparse: true });

// 目标+用途（查最新一条即可）
otpTokenSchema.index({ target: 1, purpose: 1, createdAt: -1 });

module.exports = mongoose.model("OtpToken", otpTokenSchema);
