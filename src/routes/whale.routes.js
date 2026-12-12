// 鲸鲸启动 App 的「套餐」：只做免费档，没有付费升级。
//
// 为什么需要这个接口：App 的套餐页会 GET /api/whale/plan；这个路由不存在时它拿到 404，
// 界面上只能显示「启梦服务器还没有开放这个功能」，而引擎又拿不到额度信息。
//
// 数据来源是真实钱包（services/tokenWallet.service.js）：免费用户注册时有一次新人额度，
// 之后每过一个 UTC 日往 plan 里补 dailyTokens（补到 dailyCapTokens 为止）。所以这里不编数字，
// 如实报「当前还剩多少 token」——用完时聊天接口的 billing 会拒绝，App 那边会看到额度用完的提示。
const express = require("express");
const { requireAuth } = require("../middleware/auth");
const tokenWallet = require("../services/tokenWallet.service");
const { planOf } = require("../config/tokens");

const router = express.Router();

const FREE_PRODUCT_NAME = "免费额度";

/** 把钱包读出来，换算成 App 认的形状 */
router.get("/plan", requireAuth, async (req, res, next) => {
  try {
    const wallet = await tokenWallet.getWallet(req.user._id);
    const plan = Number(wallet?.plan) || 0;
    const addon = Number(wallet?.addon) || 0;
    const balance = Math.max(0, plan + addon);
    const freePlan = planOf("free");
    res.json({
      ok: true,
      // App 的 toPlan(): active=false + tier="free" ⇒ 免费档；quota/usedTokens 用来显示进度
      pass: {
        active: false,
        until: 0,
        tier: "free",
        // 这里把「当前余额」当作额度：免费档是每日补、可攒几天，没有「本月总量」这种东西，
        // 报余额比编一个月度总数更诚实。
        quota: balance,
        usedTokens: 0,
        freePaused: false,
      },
      product: {
        name: FREE_PRODUCT_NAME,
        amountFen: 0,
        months: 0,
        monthlyTokens: balance,
      },
      // 只有免费档：不卖、不续、没有支付渠道
      free: { monthlyTokens: balance },
      channels: [],
      payable: false,
      mock: false,
      // 额外给出明细，App 用来画进度条；老 App 忽略这些字段也不会坏
      balance: { plan, addon, total: balance },
      daily: {
        // 免费档的机制：每过一个 UTC 日往 plan 里补 topUpTokens，补到 capTokens 为止（默认 2000 / 14000）
        topUpTokens: freePlan.dailyTokens,
        capTokens: freePlan.dailyCapTokens,
        welcomeTokens: freePlan.welcomeTokens,
        inPlan: plan,
      },
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
