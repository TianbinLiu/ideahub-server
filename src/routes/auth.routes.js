const router = require("express").Router();
const { register, login, me, setPassword, changePassword, logoutAllSessions, getAuthCapabilities } = require("../controllers/auth.controller");
const { guestLogin, guestUpgradeStart, guestUpgradeVerify } = require("../controllers/guest.controller");
const { requireAuth } = require("../middleware/auth");
const { rateLimit, loginRateLimit, userRateLimit } = require("../middleware/rateLimit");
// 设备键解析 / hash 与 controller 同一处（明文设备键是登录凭据，不能进 Redis 桶名或日志）
const { guestKeyFromBody, hashGuestKey } = require("../utils/guest");

// 登录/注册此前完全无节流 —— 撞库零成本，且 bcrypt(cost 10) 的每次校验都是
// 单线程 Node 上的 CPU 密集操作，爆破同时构成 CPU 放大 DoS（打的是自己的服务）。
// loginRateLimit 同时按 IP 与按账号两个维度计数，见 middleware/rateLimit.js 的说明。
// 注册按 IP 限，同样要照顾 NAT 后的真实用户（默认 30/小时，可用 REGISTER_RATE_MAX 调）。
// 防批量注册的主力应该是邮箱/短信验证，限流只是粗粒度兜底。
router.post("/register", rateLimit({
  windowMs: 60 * 60 * 1000,
  max: Number(process.env.REGISTER_RATE_MAX || 30),
  scope: "register",
}), register);
router.post("/login", ...loginRateLimit("emailOrUsername"), login);
router.get("/me", requireAuth, me);
router.post("/set-password", requireAuth, setPassword);
// 改密要求提供当前密码，同样是可爆破面（且已登录不代表知道原密码）
router.post("/change-password", requireAuth, rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  scope: "change-password",
  keyFor: (req) => String(req.user?._id ?? ""),
}), changePassword);
router.post("/logout-all", requireAuth, logoutAllSessions);
router.get("/capabilities", getAuthCapabilities);

// ── 游客登录（2026-11-29）────────────────────────────────────────────────
// POST /api/auth/guest：设备键 → 游客账号 + token。幂等（同一设备键回同一个 userId）。
// 限流两个维度：同 IP（防一台机器批量刷号）与同设备键（防同一设备狂换 token）。
// ★ 设备键维度用 hash 当桶名：明文设备键等于登录凭据，不能落进 Redis key。
router.post("/guest",
  rateLimit({
    windowMs: 60 * 60 * 1000,
    max: Number(process.env.GUEST_RATE_IP_MAX || 30),
    scope: "guest:ip",
  }),
  rateLimit({
    windowMs: 60 * 60 * 1000,
    max: Number(process.env.GUEST_RATE_KEY_MAX || 10),
    scope: "guest:key",
    keyFor: (req) => {
      const guestKey = guestKeyFromBody(req.body);
      return guestKey ? hashGuestKey(guestKey) : null; // 缺设备键时这一维不适用（controller 会回 400）
    },
  }),
  guestLogin);

// 升级绑定：游客 token 才调得动（controller 里判 guest，非游客 400 NOT_GUEST）。
// 发码比验码紧：同账号每小时最多 10 次发码（短信真花钱 / 邮件有成本），验码 30 次。
router.post("/guest/upgrade/start",
  requireAuth,
  userRateLimit({ windowMs: 60 * 60 * 1000, max: Number(process.env.GUEST_UPGRADE_RATE_MAX || 10), scope: "guest:upgrade-start" }),
  guestUpgradeStart);
router.post("/guest/upgrade/verify",
  requireAuth,
  userRateLimit({ windowMs: 60 * 60 * 1000, max: Number(process.env.GUEST_UPGRADE_VERIFY_MAX || 30), scope: "guest:upgrade-verify" }),
  guestUpgradeVerify);

module.exports = router;
