// src/models/EmailEvent.js
// Resend 邮件事件（2026-12-02）：一条 = 某个 Resend email id 上的某一类事件。
//
// 为什么要有这张表：生产用 Resend 发验证码，但一直没接 webhook —— 退信 / 投诉只存在
// Resend 面板里，服务端看不见（docs/register-otp-rollout.md §8 第 3 条记的就是这个缺口）。
// 接上之后事件落在这里，排查「这个用户为什么没收到码」有地方可查，退信还能回连 OTP token
// （OtpToken.emailId → deliveryFailed，见 services/resendWebhook.service）。
//
// ★ 只存事件的**元数据**：绝不落邮件正文 / HTML / 验证码。验证码在邮件里，落库就等于
//   把「一次性口令」变成一条长期可查的明文；正文里还可能带着用户内容，没有留存理由。
// ★ to 存真实收件人（排查要对得上人），日志里才脱敏（services/resendWebhook.service.maskEmail）。
// ★ 幂等键 = (emailId, event)：Resend 重试 / 面板 replay 会重复投递同一条，唯一索引让重复只留一行。
//   不能只按 emailId：同一封邮件会先后来的 delivered → bounced/complained，它们都要留。
const mongoose = require("mongoose");

const emailEventSchema = new mongoose.Schema(
  {
    /** Resend 的邮件 id（POST /emails 回包里的 id；发 OTP 时写进 OtpToken.emailId） */
    emailId: { type: String, required: true, maxlength: 200 },
    /** 收件人（Resend 的 data.to 原样数组；一般只有一位） */
    to: { type: [String], default: [] },
    /** 邮件主题（OTP 邮件是固定文案；别的邮件也不该把正文塞进来） */
    subject: { type: String, default: "", maxlength: 500 },
    /** email.delivered | email.bounced | email.complained | email.delivery_delayed */
    event: { type: String, required: true, maxlength: 64 },
    /** 退信类型：Resend 的 bounce.type（Permanent / Temporary）[/bounce.subType（Suppressed / MailboxFull…）] */
    bounceType: { type: String, default: "", maxlength: 100 },
    /** 退信原因：Resend 的 bounce.message（给人工排查用；可能含收件人地址，所以只落库不写日志） */
    reason: { type: String, default: "", maxlength: 2000 },
    /** 事件发生时间（Resend 的 created_at；缺失时用收到的时间） */
    createdAt: { type: Date, required: true },
  },
  { versionKey: false }
);

// 幂等的唯一实现：重复投递（Resend 重试 / 手动 replay）撞这个索引 → E11000 → 当作已处理。
// ★ 一条 email id 的同一类事件只会有一条；不同事件类型各留一条。
emailEventSchema.index({ emailId: 1, event: 1 }, { unique: true });
// 排查时的两种查法：按邮件 id 看这一封的全部事件、按时间倒序翻最近的退信/投诉。
emailEventSchema.index({ emailId: 1, createdAt: -1 });
emailEventSchema.index({ event: 1, createdAt: -1 });

module.exports = mongoose.model("EmailEvent", emailEventSchema, "emailEvents");
