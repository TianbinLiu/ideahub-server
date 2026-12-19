//authOtp.controller.js

const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const User = require("../models/User");
const { signToken } = require("../utils/jwt");
const { badRequest } = require("../utils/http");
const { normEmail, createOtp, sendOtpEmail, otpDeliveryFailed, verifyOtp } = require("../services/otp.service");
const { sendPhoneOtp, checkPhoneOtp } = require("../services/sms.service");
const { grantSignupBonus } = require("../services/points.service");
// 用户名长度上限：与 @提及的令牌上限同源（utils/username.js）。
// ★ 这条注册路径**也要**挡 —— 只挡 auth.controller 那条的话，超长用户名换个入口照样进得来，
//   而它带来的故障（那个账号永远 @ 不到）是静默的，谁也不会想到去查邮箱验证码注册这条路。
const { normalizeNewUsername } = require("../utils/username");

// 手机号归一 / 大陆号判定：唯一实现在 utils/phone.js（游客绑定手机号也要用同一套，别各写一份）
const { normPhone, isCnMobile } = require("../utils/phone");

// 手机注册用户的用户名：不从手机号派生（用户名是公开的，派生会泄露号码），随机生成并去重。
async function makeUniquePhoneUsername() {
  for (let i = 0; i < 20; i++) {
    const candidate = `user_${crypto.randomBytes(4).toString("hex")}`;
    const exists = await User.findOne({ username: candidate }).lean();
    if (!exists) return candidate;
  }
  return `user_${Date.now().toString(36)}${crypto.randomBytes(2).toString("hex")}`;
}

// POST /api/auth/email/register/start
async function emailRegisterStart(req, res, next) {
  try {
    const { email, username: rawUsername, password } = req.body;
    const e = normEmail(email);

    if (!e || !rawUsername || !password) badRequest("email, username, password are required");
    if (String(password).length < 6) badRequest("password must be at least 6 characters");

    // 在 start 这一步就拒掉，别等用户收完验证码、填完再说"名字太长"
    const username = normalizeNewUsername(rawUsername);

    const exists = await User.findOne({ $or: [{ email: e }, { username }] }).lean();
    if (exists) badRequest("username or email already in use");

    // 发 OTP
    const { code, tokenId } = await createOtp({ target: e, purpose: "email_register" });
    await sendOtpEmail({ tokenId, to: e, code });

    // requestId = 这条 OtpToken 的 id。客户端拿它轮询退信状态（GET /email/otp/status），
    // 读到 deliveryFailed=true 就提示「邮件可能没收到，点此重发」。老客户端忽略这个字段即可。
    res.json({ ok: true, requestId: String(tokenId) });
  } catch (err) {
    next(err);
  }
}

// POST /api/auth/email/register/verify
async function emailRegisterVerify(req, res, next) {
  try {
    const { email, username: rawUsername, password, code, role } = req.body;
    const e = normEmail(email);

    if (!e || !rawUsername || !password || !code) badRequest("email, username, password, code are required");

    // verify 这一步**也要**再挡一次：start 与 verify 是两个独立请求，
    // 中间那个 username 完全可以被换掉（start 传合法的、verify 传超长的）。
    const username = normalizeNewUsername(rawUsername);

    await verifyOtp({ target: e, purpose: "email_register", code });

    const exists = await User.findOne({ $or: [{ email: e }, { username }] }).lean();
    if (exists) badRequest("username or email already in use");

    const passwordHash = await bcrypt.hash(String(password), 10);

    const user = await User.create({
      username,
      email: e,
      passwordHash,
      emailVerified: true,
      role: role === "company" ? "company" : "user",
      bio: "",
    });

    // 注册赠送虚拟点数（唯一的印钱口）。只接在【新建用户】这一支上：
    // register/start 不建用户，reset/verify 是既有用户改密码，都不能赠送。
    await grantSignupBonus(user._id);

    const token = signToken(user);
    res.status(201).json({
      ok: true,
      token,
      user: { id: user._id, username: user.username, email: user.email, role: user.role },
    });
  } catch (err) {
    next(err);
  }
}

// POST /api/auth/email/reset/start
async function emailResetStart(req, res, next) {
  try {
    const { email } = req.body;
    const e = normEmail(email);

    if (!e) badRequest("email is required");

    // 不泄露用户是否存在：如果用户存在则发送 OTP；否则仍返回 ok
    const user = await User.findOne({ email: e }).lean();
    let requestId = null;
    if (user) {
      const { code, tokenId } = await createOtp({ target: e, purpose: "email_reset" });
      await sendOtpEmail({ tokenId, to: e, code });
      requestId = String(tokenId);
    } else {
      // ★ 不存在也回一个**形状合法但查不到**的 requestId：直接回 null / 不回这一位，
      //   客户端与抓包的人就能靠"有没有 requestId"判断这个邮箱是不是注册用户 ——
      //   reset/start 本来刻意不透露这件事（见上面那行注释）。
      requestId = crypto.randomBytes(12).toString("hex");
    }

    res.json({ ok: true, requestId });
  } catch (err) {
    next(err);
  }
}

// POST /api/auth/email/reset/verify
async function emailResetVerify(req, res, next) {
  try {
    const { email, code, newPassword } = req.body;
    const e = normEmail(email);

    if (!e || !code || !newPassword) badRequest("email, code and newPassword are required");
    if (String(newPassword).length < 6) badRequest("password must be at least 6 characters");

    await verifyOtp({ target: e, purpose: "email_reset", code });

    const user = await User.findOne({ email: e });
    if (!user) {
      // 不应出现：验证成功但用户不存在
      badRequest("User not found");
    }

    const passwordHash = await bcrypt.hash(String(newPassword), 10);
    user.passwordHash = passwordHash;
    // ★ 必须递增 tokenVersion —— 这是"忘记密码"的重置入口，用户走到这里
    //   十有八九正是因为账号已被盗。只改密码而不作废已发出的 token，
    //   攻击者手里的 JWT（默认有效 3650 天）会继续有效，重置形同虚设。
    //   （auth.controller 的改密/设密两条路径都递增了，唯独这里漏了。）
    user.tokenVersion = Number(user.tokenVersion || 0) + 1;
    await user.save();

    const token = signToken(user);
    res.json({ ok: true, token, user: { id: user._id, username: user.username, email: user.email, role: user.role } });
  } catch (err) {
    next(err);
  }
}

// GET /api/auth/email/otp/status?requestId=…（2026-12-02）
// 发码之后客户端轮询这一个：`deliveryFailed:true` = Resend 回了 email.bounced，这封信
// 基本到不了用户手里，界面该提示「邮件可能没收到，点此重发」。
// ★ 不按 email 查（那等于给了一个"这个邮箱最近有没有发过码"的探测器），只认 start 回包
//   里那张 requestId；查不到 / 过期 / 已用掉一律 false，不区分原因。
async function emailOtpStatus(req, res, next) {
  try {
    const deliveryFailed = await otpDeliveryFailed(req.query.requestId);
    res.json({ ok: true, deliveryFailed });
  } catch (err) {
    next(err);
  }
}

// ── 手机号 + 短信验证码登录（登录即注册，同一入口）──────────────────────

// POST /api/auth/phone/login/start —— 发验证码
async function phoneLoginStart(req, res, next) {
  try {
    const phone = normPhone(req.body.phone);
    if (!isCnMobile(phone)) badRequest("请输入有效的中国大陆手机号");

    // 未配短信通道时 sendPhoneOtp 会 badRequest("短信服务未配置")，前端据此提示/回退。
    await sendPhoneOtp({ phone, purpose: "phone_login" });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
}

// POST /api/auth/phone/login/verify —— 校验验证码；该号没注册过则【自动建号并登录】
async function phoneLoginVerify(req, res, next) {
  try {
    const phone = normPhone(req.body.phone);
    const code = String(req.body.code || "").trim();
    if (!isCnMobile(phone)) badRequest("请输入有效的中国大陆手机号");
    if (!code) badRequest("请输入验证码");

    await checkPhoneOtp({ phone, purpose: "phone_login", code }); // 失败会 throw badRequest

    let user = await User.findOne({ phone });
    let created = false;
    if (!user) {
      try {
        const username = await makeUniquePhoneUsername();
        user = await User.create({
          username,
          // 手机用户没有真实邮箱 —— 走合成邮箱（与 OAuth 无邮箱 provider 同一套），
          // 满足 email required+unique；用户日后可在设置里补真实邮箱。
          email: `phone_${phone}@no-email.ideahub.local`,
          passwordHash: "",
          phone,
          phoneVerified: true,
          role: "user",
          bio: "",
        });
        created = true;
      } catch (e) {
        // 并发：另一请求已用同一手机号建号（命中 phone 唯一索引）——改取那条，不重复赠点。
        if (e && e.code === 11000) {
          user = await User.findOne({ phone });
          if (!user) throw e;
        } else {
          throw e;
        }
      }
      // 印钱口（赠点）只接在【新建用户】这一支上，与邮箱注册一致。
      if (created) await grantSignupBonus(user._id);
    } else if (!user.phoneVerified) {
      user.phoneVerified = true;
      await user.save();
    }

    const token = signToken(user);
    res.status(created ? 201 : 200).json({
      ok: true,
      token,
      created,
      user: { id: user._id, username: user.username, email: user.email, role: user.role },
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  emailRegisterStart,
  emailRegisterVerify,
  emailResetStart,
  emailResetVerify,
  emailOtpStatus,
  phoneLoginStart,
  phoneLoginVerify,
};
