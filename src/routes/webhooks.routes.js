/**
 * @file webhooks.routes.js - 第三方服务端回调（目前只有 Resend 邮件事件）
 * @category Route
 * @base_path /api/webhooks
 *
 * 📖 [AI] 修改前必读: /.ai-instructions.md #修改API必备步骤
 * 🔄 [AI] 修改后必须: 同步更新 PROJECT_STRUCTURE.md 路由章节
 *
 * API端点:
 * @endpoint POST /resend - Resend 邮件事件回调（Svix 签名）
 *
 * 为什么有这个端点（2026-12-02）：生产用 Resend 发验证码，但没接 webhook —— 退信 / 投诉
 * 服务端看不见。接上之后：事件落 emailEvents；bounced/complained 打 `[RESEND-EVENT]` error
 * 日志；bounced 回连 OtpToken 标 deliveryFailed（客户端据此提示「邮件可能没收到，点此重发」）。
 *
 * ★ 验签是硬前提：没有/配错 RESEND_WEBHOOK_SECRET 时**拒绝一切请求**（503），不做"开发
 *   模式放行"；签名不对回 401。实现（含为什么用 svix 官方库而不是自己写 HMAC）见
 *   services/resendWebhook.service.js 文件头。
 * ★ 原始字节：app.js 在全局 express.json() 之前给 `/api/webhooks/resend` 挂了 express.raw，
 *   这里拿到的 req.body 是 Buffer。先解析成 JSON 再 stringify 会破坏签名。
 * ★ 不挂 requireAuth / 限流：这是 Resend 服务器打来的，没有用户 token；签名本身就是入口
 *   的唯一门槛。给外部回调加按 IP 限流只会误伤 Resend 的重试风暴。
 *
 * 依赖:
 * @uses services/resendWebhook.service.js - 验签 / 幂等落库 / 告警 / OTP 回连
 *
 * 认证要求:
 * - public（Svix 签名验证，见上）
 *
 * 被注册于:
 * @registered_in app.js - `app.use("/api/webhooks", …)`
 */
const router = require("express").Router();
const CODES = require("../utils/errorCodes");
const { verifyResendWebhook, handleResendEvent } = require("../services/resendWebhook.service");

router.post("/resend", async (req, res, next) => {
  try {
    // express.raw 只在有 body 时给 Buffer；空 body 也交给验签（缺签名会回 401，不会误放行）
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);

    let event;
    try {
      event = verifyResendWebhook(rawBody, {
        "svix-id": req.get("svix-id") || "",
        "svix-timestamp": req.get("svix-timestamp") || "",
        "svix-signature": req.get("svix-signature") || "",
      });
    } catch (err) {
      if (err.code === "WEBHOOK_NOT_CONFIGURED" || err.code === "WEBHOOK_BAD_SECRET") {
        // ★ 只记"没配好"，绝不打印 secret 本身。
        console.error(`[RESEND-EVENT] webhook unavailable: ${err.message}`);
        return res.status(503).json({ ok: false, code: CODES.WEBHOOK_NOT_CONFIGURED, message: "Webhook not configured" });
      }
      if (err.code === "WEBHOOK_INVALID_SIGNATURE") {
        // 不把 signature 头写进日志（它本身是一次性凭据，且没有排查价值）。
        console.warn(`[RESEND-EVENT] signature rejected: ${err.message}`);
        return res.status(401).json({ ok: false, code: CODES.INVALID_SIGNATURE, message: "Invalid webhook signature" });
      }
      if (err.code === "WEBHOOK_INVALID_PAYLOAD") {
        return res.status(400).json({ ok: false, code: CODES.VALIDATION_ERROR, message: "Invalid webhook payload" });
      }
      throw err;
    }

    const result = await handleResendEvent(event);
    // 2xx 才会让 Resend 停止重试；重复事件 / 不认识的事件都回 200（幂等语义在服务里）。
    return res.json({ ok: true, ...(result.duplicate ? { duplicate: true } : {}) });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
