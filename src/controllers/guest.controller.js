// src/controllers/guest.controller.js
// 游客账号的三个入口（2026-11-29，真实游客登录）：
//   POST /api/auth/guest                 设备键 → 同一个游客账号 + token（幂等）
//   POST /api/auth/guest/upgrade/start   游客绑定手机号 / 邮箱：发验证码
//   POST /api/auth/guest/upgrade/verify  验码 → **同一个 userId** 变成正式账号，返回新 token
//
// ★ 出参与正式登录同形（{ ok, token, user }），App 不用为游客写第二套登录流程；
//   差别只在 user 多了 guest / guestExpiresAt 两位（正式账号恒为 false / null）。
//
// ★ 升级是「原地改身份」：不新建 User、不迁移任何数据（_id 不变，卡组/对局/通知都还在原账号下）。
//   tokenVersion++ 让旧游客 token 立刻失效，回包给一张新 token。
//   guestKeyHash 保留（见 services/guest.service 的说明）：同一台设备再用游客入口会回到
//   这个**已升级**的账号，而不是多开一个游客。
//
// ★ 升级必须验码，不做「直接绑一个邮箱/手机号」的捷径：不验码的话，谁先把别人的邮箱绑到
//   自己名下，那个邮箱真正的主人以后就注册不了（手机号更严重：对方用登录即注册进来会落到
//   攻击者的账号里）。验证码走仓库现成的 OtpToken / sms 抽象，与注册、手机登录同一套冷却与上限。
const bcrypt = require("bcryptjs");
const User = require("../models/User");
const AppError = require("../utils/AppError");
const CODES = require("../utils/errorCodes");
const { badRequest } = require("../utils/http");
const { signToken } = require("../utils/jwt");
const { normalizeNewUsername, CI_COLLATION } = require("../utils/username");
const { normEmail, createOtp, sendOtpEmail, verifyOtp } = require("../services/otp.service");
const { sendPhoneOtp, checkPhoneOtp } = require("../services/sms.service");
const { grantSignupBonus } = require("../services/points.service");
const { SIGNUP_GRANT_POINTS } = require("../config/points");
const { normPhone, isCnMobile } = require("../utils/phone");
const {
  guestKeyFromBody,
  normalizeGuestNickname,
  guestAccountsEnabled,
  GUEST_UPGRADE_EMAIL_PURPOSE,
  GUEST_UPGRADE_PHONE_PURPOSE,
} = require("../utils/guest");
const { ensureGuestAccount } = require("../services/guest.service");
// 与登录/注册同一个序列化器（同形的唯一实现；游客只是在它里面多两个字段）
const { serializeAuthUser } = require("./auth.controller");

/** 昵称长度上限：displayName 在 User 上没有 maxlength（存量数据可能更长），这里只约束**新写入**的游客昵称 */
const GUEST_NICKNAME_MAX_LEN = 32;

function cooldownSeconds() {
  const n = Number(process.env.OTP_RESEND_COOLDOWN_SECONDS || 60);
  return Number.isFinite(n) && n > 0 ? n : 60;
}

function nicknameOf(value) {
  const nickname = normalizeGuestNickname(value);
  if (nickname.length > GUEST_NICKNAME_MAX_LEN) {
    badRequest(`nickname must be at most ${GUEST_NICKNAME_MAX_LEN} characters`);
  }
  return nickname;
}

function assertGuestAccount(user) {
  if (!user || user.guest !== true) {
    throw new AppError({
      code: CODES.NOT_GUEST,
      status: 400,
      message: "当前账号不是游客账号",
    });
  }
}

/**
 * 解析升级目标。两种模式共用一个「目标」形状：{ mode, target, purpose }。
 * 邮箱走本地 OtpToken（verifyOtp），手机走 sms.service 抽象（aliyun-pnvs 时是平台校验）。
 */
function upgradeTargetOf(body) {
  const mode = String(body?.mode || "").trim().toLowerCase();
  if (mode === "email") {
    const email = normEmail(body?.email);
    if (!email) badRequest("email is required");
    // 游客/手机/QQ 账号的合成邮箱（*.ideahub.local）不是真邮箱：绑它收不到码，
    // 而且会把一个「永远收不回来」的地址当成正式身份。直接拒。
    if (/@(?:guest|no-email)\.ideahub\.local$/i.test(email)) badRequest("该邮箱不能用于绑定");
    return { mode, target: email, purpose: GUEST_UPGRADE_EMAIL_PURPOSE };
  }
  if (mode === "phone") {
    const phone = normPhone(body?.phone);
    if (!isCnMobile(phone)) badRequest("请输入有效的中国大陆手机号");
    return { mode, target: phone, purpose: GUEST_UPGRADE_PHONE_PURPOSE };
  }
  badRequest('mode must be "email" or "phone"');
}

/** 目标已被别的账号占用 → 409 ACCOUNT_TAKEN（start 与 verify 都查一次：中间有人抢注也拦得住）。 */
async function assertTargetFree({ mode, target }, selfId) {
  const filter = mode === "email" ? { email: target } : { phone: target };
  // 邮箱查重与注册同一口径（大小写不敏感）；手机号是数字串，collation 不影响结果。
  const owner = await User.findOne(filter).collation(CI_COLLATION).select("_id").lean();
  if (owner && String(owner._id) !== String(selfId)) {
    throw new AppError({
      code: CODES.ACCOUNT_TAKEN,
      status: 409,
      message: mode === "email" ? "该邮箱已绑定其他账号，请登录那个账号" : "该手机号已绑定其他账号，请登录那个账号",
    });
  }
}

/** 用户名占用（大小写不敏感，与注册同一口径）→ 409 USERNAME_TAKEN。 */
async function assertUsernameFree(username, selfId) {
  const owner = await User.findOne({ username, _id: { $ne: selfId } })
    .collation(CI_COLLATION)
    .select("_id")
    .lean();
  if (owner) {
    throw new AppError({
      code: CODES.USERNAME_TAKEN,
      status: 409,
      message: "该用户名已被占用，请换一个",
    });
  }
}

// ── POST /api/auth/guest ──────────────────────────────────────────────────
async function guestLogin(req, res, next) {
  try {
    if (!guestAccountsEnabled()) {
      throw new AppError({
        code: CODES.GUEST_ACCOUNTS_OFF,
        status: 503,
        message: "游客登录暂不可用",
      });
    }

    // 缺失 / 过短 / 过长 → 400。字段名同义：guestKey（App）与 deviceId（其他客户端）。
    const guestKey = guestKeyFromBody(req.body);
    if (!guestKey) {
      badRequest("guestKey (or deviceId) is required");
    }
    const nickname = nicknameOf(req.body?.nickname ?? req.body?.displayName);

    const { user, created } = await ensureGuestAccount({ guestKey, nickname });
    const token = signToken(user);

    res.status(created ? 201 : 200).json({
      ok: true,
      created,
      token,
      user: serializeAuthUser(user),
    });
  } catch (err) {
    next(err);
  }
}

// ── POST /api/auth/guest/upgrade/start ───────────────────────────────────
async function guestUpgradeStart(req, res, next) {
  try {
    assertGuestAccount(req.user);
    const want = upgradeTargetOf(req.body);
    await assertTargetFree(want, req.user._id);

    let requestId = null;
    if (want.mode === "email") {
      const { code, tokenId } = await createOtp({ target: want.target, purpose: want.purpose });
      await sendOtpEmail({ tokenId, to: want.target, code });
      // 客户端拿它轮询退信状态（与注册 / 重置共用 GET /api/auth/email/otp/status）
      requestId = String(tokenId);
    } else {
      await sendPhoneOtp({ phone: want.target, purpose: want.purpose });
    }

    res.json({ ok: true, mode: want.mode, cooldown: cooldownSeconds(), ...(requestId ? { requestId } : {}) });
  } catch (err) {
    next(err);
  }
}

// ── POST /api/auth/guest/upgrade/verify ──────────────────────────────────
async function guestUpgradeVerify(req, res, next) {
  try {
    assertGuestAccount(req.user);
    const want = upgradeTargetOf(req.body);
    const code = String(req.body?.code || "").trim();
    if (!code) badRequest("code is required");

    // 用户名与密码在 verify 这一发收（与 /email/register/verify 同一形状：start 只负责发码）。
    // 游客期间的 username 是 guest_xxx 占位，升级时必须换成用户自己的名字 —— 本仓没有改名接口，
    // 这一步不换，正式账号就永远顶着占位名。
    const username = normalizeNewUsername(req.body?.username);
    const password = String(req.body?.password ?? "");
    if (password.length < 6) badRequest("password must be at least 6 characters");
    const nickname = nicknameOf(req.body?.displayName);

    // 发码后目标被抢注 / 用户名被抢注的窗口：验码之前再查一次（fail fast，别让用户白输验证码）。
    await assertTargetFree(want, req.user._id);
    await assertUsernameFree(username, req.user._id);

    if (want.mode === "email") {
      await verifyOtp({ target: want.target, purpose: want.purpose, code });
    } else {
      // ★ 必须走 sms.service 的抽象：aliyun-pnvs 模式下验证码由平台校验，本地没有明文可比。
      await checkPhoneOtp({ phone: want.target, purpose: want.purpose, code });
    }

    // 验码之后重查一次：两次请求之间可能有人用同一个邮箱/手机号/用户名注册成功。
    await assertTargetFree(want, req.user._id);
    await assertUsernameFree(username, req.user._id);

    const user = await User.findById(req.user._id);
    if (!user || user.guest !== true) {
      // 并发重复提交：另一发已经升级成功（验证码也已被它用掉）。按 NOT_GUEST 让客户端刷新登录态。
      assertGuestAccount(user);
    }

    user.username = username;
    user.passwordHash = await bcrypt.hash(password, 10);
    if (want.mode === "email") {
      user.email = want.target;
      user.emailVerified = true;
    } else {
      user.phone = want.target;
      user.phoneVerified = true;
    }
    if (nickname) user.displayName = nickname;
    user.guest = false;
    user.guestUpgradedAt = new Date();
    user.guestExpiresAt = null;
    // ★ 旧游客 token 立刻作废（升级 = 身份换了，设备上那张 token 不能继续当正式账号用）。
    user.tokenVersion = Number(user.tokenVersion || 0) + 1;
    await user.save();

    // 正式账号的注册赠送：游客建号时 points 被显式压成 0（services/guest.service），
    // 补发点余额 + 唯一一条 signup 账本分录（同一个「唯一印钱口」，升级只走这一处）。
    await User.updateOne({ _id: user._id }, { $inc: { points: SIGNUP_GRANT_POINTS } });
    await grantSignupBonus(user._id);

    res.json({ ok: true, token: signToken(user), user: serializeAuthUser(user) });
  } catch (err) {
    next(err);
  }
}

module.exports = { guestLogin, guestUpgradeStart, guestUpgradeVerify };
