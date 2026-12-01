//auth.controller.js

const bcrypt = require("bcryptjs");
const { isRealSmsConfigured } = require("../services/sms.service");
const User = require("../models/User");
const AppError = require("../utils/AppError");
const CODES = require("../utils/errorCodes");
const { signToken } = require("../utils/jwt");
const { normalizeNewUsername, CI_COLLATION } = require("../utils/username");
const { grantSignupBonus } = require("../services/points.service");
const { countryOf, regionOf } = require("../utils/geo");
// 游客总开关：能力位 guestEnabled 与 /api/auth/guest 的 503 读同一处（utils/guest 一处实现）
const { guestAccountsEnabled } = require("../utils/guest");
// 注册加固（2026-11-30）的开关与 OTP purpose 只从这一处读（见 utils/registerPolicy 文件头）
const { registerRequiresOtp, REGISTER_OTP_PURPOSE } = require("../utils/registerPolicy");
// 验证码校验与 /api/auth/email/register/verify 用**同一处**实现：发码走
// /api/auth/email/register/start，注册端点只负责「带码时验一遍」。
const { normEmail, verifyOtp } = require("../services/otp.service");

function serializeAuthUser(user) {
  const guest = user.guest === true;
  return {
    _id: user._id,
    username: user.username,
    uid: user.uid ?? null,
    // ★ 游客的 email 是 hash 派生的合成地址（guest_xxx@guest.ideahub.local），不能用来登录，
    //   也不该出现在界面上 —— 对外一律给 ""（判否定：缺邮箱）。升级绑定后 guest=false，给真实值。
    email: guest ? "" : user.email,
    role: user.role,
    avatarUrl: user.avatarUrl || "",
    hasPassword: Boolean(user.passwordHash),
    // 游客标记（2026-11-29）：正式账号恒为 false；App 拿它决定要不要显示「绑定账号」入口。
    guest,
    // 游客有效期（ISO）：滑动续期，每次 POST /api/auth/guest 刷新；正式账号为 null。
    guestExpiresAt: guest && user.guestExpiresAt ? new Date(user.guestExpiresAt).toISOString() : null,
    // 同意到哪一版用户协议（空串 = 没同意过）。App 端登录/冷启动拿它对账：
    // 服务端已有当前版本就不再弹补签门（POST /api/me/accept-terms 是写入口）
    termsAcceptedVersion: user.termsAcceptedVersion || "",
    // IP 属地（2026-10-30）：只给粒度（国家码 + 境内省名），没算过就是 null
    ipRegion: user.ipRegion && user.ipRegion.at ? { country: user.ipRegion.country || "", region: user.ipRegion.region || "" } : null,
  };
}

/** IP 属地多久刷一次（GET /me 每次冷启动都会调；按天刷足够，也免得一个号在两地切换时每次都写库） */
const IP_REGION_TTL_MS = 24 * 60 * 60 * 1000;
/** 在 /me 上顺手把 IP 属地刷新进用户（即发即忘，失败只记日志：这不是登录成败的一部分） */
function refreshIpRegion(user, req) {
  const at = user.ipRegion?.at ? new Date(user.ipRegion.at).getTime() : 0;
  if (Date.now() - at < IP_REGION_TTL_MS) return;
  const { country, region } = regionOf(req);
  if (!country) return; // 查不到就留着上一次的；从没算过的就继续不画
  user.ipRegion = { country, region, at: new Date() };
  User.updateOne({ _id: user._id }, { $set: { ipRegion: user.ipRegion } }).catch((e) =>
    console.warn("[auth] ipRegion refresh failed:", (e && e.message) || e),
  );
}

function parseBooleanEnv(value) {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(v)) return true;
  if (["0", "false", "no", "off"].includes(v)) return false;
  return null;
}

// 国家码 → region：CN→CN，其它非空→GLOBAL，空→UNKNOWN。
// ★ 入参是 utils/geo.countryOf 归一过的国家码（两位大写；XX / T1 / 写法不对已经是 ""），
//   「什么算没有国家」只在那一处判，这里不再抄一份。
function regionFromCountry(country) {
  if (!country) return { country: "", region: "UNKNOWN" };
  if (country === "CN") return { country, region: "CN" };
  return { country, region: "GLOBAL" };
}

// 判定请求方所在地区（用于登录界面按地区切换：CN→微信/QQ 套，其它→Google/GitHub 套）。
//
// ★ 国家从哪来只问 utils/geo.countryOf（cf-ipcountry 优先、geoip 按 clientIp 兜底；出片地区门禁用的是同一个判定，
//   铁律六）。2026-10-26 收口时这里变了三处，都只在**不带 cf-ipcountry** 或被判成 Tor 的请求上显现：
//   ① 不再认 x-vercel-ip-country / x-country-code / x-appengine-country —— 我们的链路上没有任何一跳会覆盖它们，
//      全是客户端自己写的；
//   ② geoip 兜底改用 rateLimit.clientIp（X-Real-IP 优先），不再用 req.ip（取 IP 的顺序只有那一处实现）；
//   ③ Cloudflare 判成 Tor（T1）时不再拿出口节点的 IP 去查 geoip —— 回 UNKNOWN。
//   ①② 可能把 CN / 非 CN 的判定翻过来（也就翻了 oauthEnabled）：原来自报 CN 或 req.ip 查到 CN 的，现在按
//   clientIp 查到哪里算哪里。经 Cloudflare 来的请求带 cf-ipcountry、走不到这两步（这一点未在生产核实，见 geo.js）。
//
// ⚠️ 该判定在这里只驱动【展示哪套登录按钮】这类 UX，不是安全边界（两套 UI 最终走的是同一批鉴权后端）。
function detectRegion(req) {
  return regionFromCountry(countryOf(req).country);
}

function getAvailableOauthProviders() {
  const providers = [];
  if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
    providers.push("google");
  }
  if (process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET) {
    providers.push("github");
  }
  return providers;
}

async function register(req, res, next) {
  try {
    const { username: rawUsername, email, password, role, code } = req.body || {};

    if (!rawUsername || !email || !password) {
      res.status(400);
      throw new Error("username, email, password are required");
    }
    if (password.length < 6) {
      res.status(400);
      throw new Error("password must be at least 6 characters");
    }
    // ★ 长度上限在这里挡住，理由与"存量超长用户名怎么办"一起写在 utils/username.js：
    //   不挡的话，注册出来的账号在两条产品线上都**永远 @ 不到**（令牌只切前 32 个字符），
    //   而且表现是"打了 @ 没反应"，一个错都不报。
    const username = normalizeNewUsername(rawUsername);

    // ── 第二层（默认关）：REGISTER_REQUIRE_OTP=on 时必须带邮箱验证码 ──────────────
    // 发码不另开端点：仍走 /api/auth/email/register/start（它发的是同一个 purpose），
    // 这里只把 code 交给与 /api/auth/email/register/verify 同一个 verifyOtp 校验。
    // ★ target 必须 normEmail 归一：start 那边落库的是归一后的地址，这里拿原样大小写去
    //   查会永远验不过（同一个邮箱换个大小写就变成"验证码错误"，最难查的那种）。
    // ★ 缺码回 403 OTP_REQUIRED（App 据此切到 OTP 流程）；码本身不对 / 过期 / 尝试过多
    //   仍是 verifyOtp 原来的 400 VALIDATION_ERROR + 人话 —— 与 email/register/verify
    //   逐字一致，App 两边共用一份提示。
    const requiresOtp = registerRequiresOtp();
    if (requiresOtp) {
      const otpCode = typeof code === "string" ? code.trim() : "";
      if (!otpCode) {
        throw new AppError({
          code: CODES.OTP_REQUIRED,
          status: 403,
          message: "Email verification code is required",
          details: { startEndpoint: "/api/auth/email/register/start" },
        });
      }
      await verifyOtp({ target: normEmail(email), purpose: REGISTER_OTP_PURPOSE, code: otpCode });
    }

    // ★★ 查重必须带 CI_COLLATION：username 是本 app 公开的 @ 句柄，不带 collation 的话
    //   "tianbinliu" 已存在时还能注册出 "TianbinLiu" —— 两个账号在界面上肉眼几乎分不出，
    //   而 @ 的补全面板会把它们并排列出来，这就是最省事的冒名手法。
    //   ⚠ collation 是**整条查询**的属性，不能只作用于 $or 的某一个分支，所以 email 也一并
    //   变成大小写不敏感 —— 这对 email 恰好是**想要**的（邮箱本地部分理论上区分大小写，
    //   但没有任何真实邮箱服务商这么用，而 "A@x.com" 与 "a@x.com" 注册成两个账号只会制造
    //   找回密码时的悬案）。email 的唯一索引仍是区分大小写的那条，所以这里只是**更严**，
    //   不会放过任何原本会被挡下的重复。
    //   兜底仍在 DB：models/User.js 的 username_ci 索引现在是 unique，
    //   并发注册撞车时由它抛 E11000（下面的 catch 会转成 409）。
    const exists = await User.findOne({ $or: [{ username }, { email }] }).collation(CI_COLLATION);
    if (exists) {
      // 409 是这一条**从 2026-08 就有的语义**（App 按状态码提示"用户名或邮箱已被使用"），
      // 这里只把 "res.status(409) + 普通 Error" 换成带 code 的 AppError：原来 errorHandler
      // 会把 code 填成 SERVER_ERROR，客户端拿到「服务器错误 + 409」这种对不上的组合。
      throw new AppError({
        code: CODES.DUPLICATE,
        status: 409,
        message: "username or email already in use",
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const user = await User.create({
      username,
      email,
      passwordHash,
      role: role === "company" ? "company" : "user", // Phase 2 先允许 user/company
      bio: "",
      // 验过码 = 邮箱已验证（与 /api/auth/email/register/verify 建出来的账号同形）；
      // 第二层关着时不写这一位，走 schema 默认 false —— 与老流程逐字相同。
      ...(requiresOtp ? { emailVerified: true } : {}),
    });

    // 注册赠送虚拟点数（唯一的印钱口）。余额本身来自 User schema 的 default，
    // 这里只是把它记进账本；幂等，同一个 user 不会有第二条 signup 分录。
    await grantSignupBonus(user._id);

    const token = signToken(user);

    res.status(201).json({
      ok: true,
      token,
      user: serializeAuthUser(user),
    });
  } catch (err) {
    next(err);
  }
}

async function login(req, res, next) {
  try {
    const { emailOrUsername, password } = req.body;

    if (!emailOrUsername || !password) {
      throw new AppError({
        code: CODES.VALIDATION_ERROR,
        status: 400,
        message: "emailOrUsername and password are required",
      });
    }

    const user = await User.findOne({
      $or: [{ email: emailOrUsername }, { username: emailOrUsername }],
    });

    if (!user) {
      throw new AppError({
        code: CODES.UNAUTHORIZED,
        status: 401,
        message: "Invalid credentials",
      });
    }

    const ok = await bcrypt.compare(password, user.passwordHash || "");
    if (!ok) {
      throw new AppError({
        code: CODES.UNAUTHORIZED,
        status: 401,
        message: "Invalid credentials",
      });
    }

    const token = signToken(user);

    res.json({
      ok: true,
      token,
      user: serializeAuthUser(user),
    });
  } catch (err) {
    next(err);
  }
}

async function me(req, res, next) {
  try {
    const user = await User.findById(req.user._id).select("_id username uid email role avatarUrl passwordHash termsAcceptedVersion ipRegion guest guestExpiresAt");
    if (!user) {
      throw new AppError({
        code: CODES.UNAUTHORIZED,
        status: 401,
        message: "User not found",
      });
    }
    refreshIpRegion(user, req);

    res.json({ ok: true, user: serializeAuthUser(user) });
  } catch (err) {
    next(err);
  }
}

async function setPassword(req, res, next) {
  try {
    const { newPassword } = req.body || {};
    if (!newPassword || String(newPassword).length < 6) {
      throw new AppError({
        code: CODES.VALIDATION_ERROR,
        status: 400,
        message: "Password must be at least 6 characters",
      });
    }

    const user = await User.findById(req.user._id).select("_id username uid email role avatarUrl passwordHash termsAcceptedVersion");
    if (!user) {
      throw new AppError({
        code: CODES.UNAUTHORIZED,
        status: 401,
        message: "User not found",
      });
    }

    if (user.passwordHash) {
      throw new AppError({
        code: CODES.PASSWORD_ALREADY_SET,
        status: 400,
        message: "Password login is already enabled for this account",
      });
    }

    user.passwordHash = await bcrypt.hash(String(newPassword), 10);
    user.tokenVersion = Number(user.tokenVersion || 0) + 1;
    await user.save();

    const token = signToken(user);
    res.json({ ok: true, token, user: serializeAuthUser(user) });
  } catch (err) {
    next(err);
  }
}

async function changePassword(req, res, next) {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword) {
      throw new AppError({
        code: CODES.VALIDATION_ERROR,
        status: 400,
        message: "Current password and new password are required",
      });
    }

    if (String(newPassword).length < 6) {
      throw new AppError({
        code: CODES.VALIDATION_ERROR,
        status: 400,
        message: "Password must be at least 6 characters",
      });
    }

    const user = await User.findById(req.user._id).select("_id username uid email role avatarUrl passwordHash termsAcceptedVersion");
    if (!user) {
      throw new AppError({
        code: CODES.UNAUTHORIZED,
        status: 401,
        message: "User not found",
      });
    }

    if (!user.passwordHash) {
      throw new AppError({
        code: CODES.PASSWORD_NOT_SET,
        status: 400,
        message: "Password login is not enabled for this account",
      });
    }

    const ok = await bcrypt.compare(String(currentPassword), user.passwordHash);
    if (!ok) {
      throw new AppError({
        code: CODES.INVALID_CURRENT_PASSWORD,
        status: 400,
        message: "Current password is incorrect",
      });
    }

    user.passwordHash = await bcrypt.hash(String(newPassword), 10);
    user.tokenVersion = Number(user.tokenVersion || 0) + 1;
    await user.save();

    const token = signToken(user);
    res.json({ ok: true, token, user: serializeAuthUser(user) });
  } catch (err) {
    next(err);
  }
}

async function logoutAllSessions(req, res, next) {
  try {
    const user = await User.findById(req.user._id).select("_id tokenVersion");
    if (!user) {
      throw new AppError({
        code: CODES.UNAUTHORIZED,
        status: 401,
        message: "User not found",
      });
    }

    user.tokenVersion = Number(user.tokenVersion || 0) + 1;
    await user.save();

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
}

function getAuthCapabilities(req, res) {
  const providers = getAvailableOauthProviders();
  const forceOauth = parseBooleanEnv(process.env.AUTH_FORCE_OAUTH);
  const forceOauthInCn = parseBooleanEnv(process.env.AUTH_FORCE_OAUTH_IN_CN);
  const { country, region } = detectRegion(req);

  let oauthEnabledByRegion = region !== "CN";
  if (region === "CN" && forceOauthInCn !== null) {
    oauthEnabledByRegion = forceOauthInCn;
  }

  const oauthEnabled =
    forceOauth !== null
      ? forceOauth
      : oauthEnabledByRegion;

  // 手机短信登录是否可用：仅当【真实短信通道已配置】(aliyun-pnvs + AK/SK + 签名/模板)。
  // 不依赖 NODE_ENV —— 生产若没设 NODE_ENV，也绝不会因 dev provider 而误显示一个发不出码的死按钮。
  // 本地联调想预览手机 UI 用前端 ?phone=1 覆盖，不走这里。
  const phoneEnabled = isRealSmsConfigured();

  res.json({
    ok: true,
    region,
    country,
    emailPasswordEnabled: true,
    // 注册第二层开关（2026-11-30，默认 false）：true 时 App 必须先走邮箱验证码 ——
    // POST /api/auth/email/register/start 发码，POST /api/auth/register 带 code。
    // ★ 老 App 不认这一位就继续走无码流程，所以**服务端打开之前**要确认已发版的 App
    //   读到 true 会切流程（打开顺序与回退见 docs/api-contract.md「注册加固」）。
    registerRequiresOtp: registerRequiresOtp(),
    oauthEnabled: oauthEnabled && providers.length > 0,
    phoneEnabled,
    providers,
    // 游客登录（2026-11-29）：App 先探这一位再决定摆不摆「以游客身份进入」。
    // guestUpgrade 是游客能绑定成正式账号的通道；开关关掉时一并给空数组。
    guestEnabled: guestAccountsEnabled(),
    guestUpgrade: guestAccountsEnabled() ? ["email", "phone"] : [],
    // ★ 游客能力位（2026-11-29 第二版，主人口径：**游客只能点击手机入口去浏览视频**）。
    //   App 读这里决定摆什么，不在客户端硬编码 —— 服务端改规则不用发版。
    //   browse=true 是游客唯一允许的一类：视频流 / 作品详情 / 分区 / 评论读 / 搜索；
    //   play=false：/api/game 全部（大厅 / 房间 / 观战 / 对局 / 券）403；
    //   aiGenerate=false：/api/ark /api/tts /api/minimax /api/runway /api/asr、数字人 / 客服聊天、
    //     老师里的生成类，全部 403（读端点与 health 照旧）；
    //   aiCredits / tickets = 0：游客身份期间恒为 0（不建钱包、不懒发券），升级成正式账号那一刻才发。
    guests: {
      browse: true,
      play: false,
      write: false,
      aiGenerate: false,
      aiCredits: 0,
      tickets: 0,
    },
    fallback: {
      forceOauth,
      forceOauthInCn,
    },
  });
}


module.exports = {
  register,
  login,
  me,
  setPassword,
  changePassword,
  logoutAllSessions,
  getAuthCapabilities,
  // ★ 给 controllers/guest.controller 用：游客与正式登录必须是**同一个**序列化器（同形），
  //   两边各写一份的话，加字段（如 guest / termsAcceptedVersion）迟早只加一边。
  serializeAuthUser,
};
