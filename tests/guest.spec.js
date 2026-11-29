// tests/guest.spec.js
// 游客账号（2026-11-29）：
//   POST /api/auth/guest                  幂等、缺设备键 400、能力位开关
//   POST /api/auth/guest/upgrade/{start,verify}  同一 userId 升级、占用冲突、非游客拒绝
//   游客能力位                            能玩（/api/game）、不能发布/评论/关注/私信/购买
//   正式用户不受影响                       登录、关注、写接口、schema 必填校验照旧
const crypto = require("crypto");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const request = require("supertest");

let mongod;
let app;

const SAVED_ENV = {};

beforeAll(async () => {
  for (const k of [
    "GUEST_ACCOUNTS",
    "GUEST_KEY_PEPPER",
    "GUEST_TTL_DAYS",
    "OTP_RESEND_COOLDOWN_SECONDS",
    "EMAIL_PROVIDER",
    "SMS_PROVIDER",
    "MONGO_URI",
    "JWT_SECRET",
  ]) {
    SAVED_ENV[k] = process.env[k];
  }

  mongod = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongod.getUri();
  process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
  // 设备键 pepper 与 OTP pepper 分开配：测试里不依赖 JWT_SECRET 兜底
  process.env.GUEST_KEY_PEPPER = "test-guest-pepper";
  process.env.OTP_RESEND_COOLDOWN_SECONDS = "0"; // 测试里要能连发两枚码
  process.env.EMAIL_PROVIDER = "dev";
  process.env.SMS_PROVIDER = "dev";
  delete process.env.GUEST_ACCOUNTS;

  const { connectDB } = require("../src/config/db");
  await connectDB();
  app = require("../src/app");
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
  for (const [k, v] of Object.entries(SAVED_ENV)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

beforeEach(async () => {
  await mongoose.connection.db.dropDatabase();
});

function authHeader(token) {
  return { Authorization: `Bearer ${token}` };
}

function randomKey(prefix = "guest-key") {
  return `${prefix}-${crypto.randomUUID()}`;
}

/** 返回 supertest 的 Test（不是 Response），调用点才能链 .expect(status) */
function loginGuest(key = randomKey(), body = {}) {
  return request(app).post("/api/auth/guest").send({ guestKey: key, ...body });
}

async function createFormalUser(attrs = {}) {
  const User = require("../src/models/User");
  const { signToken } = require("../src/utils/jwt");
  const random = crypto.randomUUID().slice(0, 8);
  const user = await User.create({
    username: attrs.username || `formal_${random}`,
    email: attrs.email || `formal_${random}@test.local`,
    role: attrs.role || "user",
    passwordHash: "hashed",
  });
  return { user, token: signToken(user) };
}

/** 直接种一枚验证码（绕开发信，测试只关心校验后的升级语义） */
async function seedEmailOtp(email) {
  const { createOtp } = require("../src/services/otp.service");
  const { code } = await createOtp({ target: email, purpose: "guest_upgrade_email" });
  return code;
}

async function seedPhoneOtp(phone) {
  const { createOtp } = require("../src/services/otp.service");
  const { code } = await createOtp({ target: phone, purpose: "guest_upgrade_phone" });
  return code;
}

describe("POST /api/auth/guest", () => {
  test("新设备：建游客账号，token 可用，回包与正式登录同形 + guest 标记", async () => {
    const key = randomKey();
    const res = await loginGuest(key).expect(201);

    expect(res.body.ok).toBe(true);
    expect(res.body.created).toBe(true);
    expect(typeof res.body.token).toBe("string");
    expect(res.body.user.guest).toBe(true);
    expect(res.body.user.email).toBe(""); // 合成邮箱不外露
    expect(Date.parse(res.body.user.guestExpiresAt)).toBeGreaterThan(Date.now());

    const me = await request(app).get("/api/auth/me").set(authHeader(res.body.token)).expect(200);
    expect(me.body.user._id).toBe(res.body.user._id);
    expect(me.body.user.guest).toBe(true);

    const User = require("../src/models/User");
    const doc = await User.findById(res.body.user._id).lean();
    // 库里仍是合成身份（满足 username/email 的 required+unique），且不存明文设备键
    expect(doc.username).toMatch(/^guest_/);
    expect(doc.email).toMatch(/@guest\.ideahub\.local$/);
    expect(doc.guestKeyHash).toBeTruthy();
    expect(doc.guestKeyHash).not.toContain(key);
    // 游客不领注册点数（升级那一拍才补）
    expect(doc.points).toBe(0);
  });

  test("幂等：同一设备键反复调用返回同一个 userId，不新建", async () => {
    const key = randomKey();
    const first = await loginGuest(key).expect(201);
    const second = await loginGuest(key).expect(200);

    expect(second.body.created).toBe(false);
    expect(second.body.user._id).toBe(first.body.user._id);

    // 新 token 也有效
    await request(app).get("/api/auth/me").set(authHeader(second.body.token)).expect(200);

    const User = require("../src/models/User");
    expect(await User.countDocuments({ guest: true })).toBe(1);
  });

  test("同义字段 deviceId 也认（不同设备不同账号）", async () => {
    const a = await request(app).post("/api/auth/guest").send({ deviceId: randomKey("dev") }).expect(201);
    const b = await request(app).post("/api/auth/guest").send({ deviceId: randomKey("dev") }).expect(201);
    expect(a.body.user._id).not.toBe(b.body.user._id);
  });

  test("缺设备键 / 过短 → 400", async () => {
    const missing = await request(app).post("/api/auth/guest").send({}).expect(400);
    expect(missing.body.code).toBe("VALIDATION_ERROR");

    const tooShort = await request(app).post("/api/auth/guest").send({ guestKey: "abc" }).expect(400);
    expect(tooShort.body.code).toBe("VALIDATION_ERROR");
  });

  test("昵称过长 → 400；正常昵称写进 displayName", async () => {
    const key = randomKey();
    await request(app).post("/api/auth/guest").send({ guestKey: key, nickname: "x".repeat(33) }).expect(400);

    const res = await loginGuest(key, { nickname: "小明" }).expect(201);
    const profile = await request(app).get("/api/me/profile").set(authHeader(res.body.token)).expect(200);
    expect(profile.body.user.displayName).toBe("小明");
  });

  test("GUEST_ACCOUNTS=off：503 GUEST_ACCOUNTS_OFF，能力位 guestEnabled=false", async () => {
    process.env.GUEST_ACCOUNTS = "off";
    try {
      const res = await loginGuest().expect(503);
      expect(res.body.code).toBe("GUEST_ACCOUNTS_OFF");

      const caps = await request(app).get("/api/auth/capabilities").expect(200);
      expect(caps.body.guestEnabled).toBe(false);
      expect(caps.body.guestUpgrade).toEqual([]);
    } finally {
      delete process.env.GUEST_ACCOUNTS;
    }
  });

  test("能力位默认开：guestEnabled=true、guestUpgrade=[email,phone]", async () => {
    const caps = await request(app).get("/api/auth/capabilities").expect(200);
    expect(caps.body.guestEnabled).toBe(true);
    expect(caps.body.guestUpgrade).toEqual(["email", "phone"]);
  });

  test("过期游客：同一设备键建新账号，旧账号只摘设备键、数据保留", async () => {
    const key = randomKey();
    const first = await loginGuest(key).expect(201);

    const User = require("../src/models/User");
    await User.updateOne({ _id: first.body.user._id }, { $set: { guestExpiresAt: new Date(Date.now() - 1000) } });

    const second = await loginGuest(key).expect(201);
    expect(second.body.user._id).not.toBe(first.body.user._id);

    const oldDoc = await User.findById(first.body.user._id).lean();
    expect(oldDoc).toBeTruthy(); // 不删数据
    expect(oldDoc.guestKeyHash).toBeUndefined();
    expect(oldDoc.guestExpiredAt).toBeInstanceOf(Date);
  });
});

describe("游客能力位（只能浏览视频）", () => {
  let guestToken;
  let guestId;
  beforeEach(async () => {
    const res = await loginGuest();
    guestToken = res.body.token;
    guestId = res.body.user._id;
  });

  test("不能玩：/api/game 全部（大厅 / 房间列表 / 排队 / 对局 / 券）连读都 403，feature=game", async () => {
    const cases = [
      ["券余额", request(app).get("/api/game/tickets").set(authHeader(guestToken))],
      ["公开房列表", request(app).get("/api/game/rooms").set(authHeader(guestToken))],
      ["排队状态", request(app).get("/api/game/queue").set(authHeader(guestToken))],
      ["建房", request(app).post("/api/game/rooms").set(authHeader(guestToken)).send({ mode: 4 })],
      ["进房", request(app).post("/api/game/rooms/join").set(authHeader(guestToken)).send({ code: "ABC123" })],
    ];
    for (const [label, pending] of cases) {
      const res = await pending;
      expect({ label, status: res.status, code: res.body.code }).toEqual({ label, status: 403, code: "GUEST_FORBIDDEN" });
      expect(res.body.details?.feature).toBe("game");
      expect(res.body.details?.bind).toBe("/api/auth/guest/upgrade/start");
    }
  });

  test("不能 AI 生成：ark / tts / asr / 数字人 / 客服 / 老师类都 403，feature=ai", async () => {
    const fakeId = new mongoose.Types.ObjectId().toString();
    const cases = [
      ["方舟生成", request(app).post("/api/ark/chat/completions").set(authHeader(guestToken)).send({})],
      ["语音合成", request(app).post("/api/tts").set(authHeader(guestToken)).send({ text: "hi" })],
      ["语音识别", request(app).post("/api/asr").set(authHeader(guestToken)).send({})],
      ["数字人聊天", request(app).post("/api/companion/chat").set(authHeader(guestToken)).send({ message: "hi" })],
      ["客服 AI 聊天", request(app).post("/api/support/chat").set(authHeader(guestToken)).send({ message: "hi" })],
      ["会话整理", request(app).post(`/api/chat/threads/${fakeId}/compact`).set(authHeader(guestToken)).send({})],
      ["灵感建议", request(app).post("/api/arena/suggest").set(authHeader(guestToken)).send({})],
    ];
    for (const [label, pending] of cases) {
      const res = await pending;
      expect({ label, status: res.status, code: res.body.code }).toEqual({ label, status: 403, code: "GUEST_FORBIDDEN" });
      expect(res.body.details?.feature).toBe("ai");
      expect(res.body.message).toMatch(/AI 生成/);
    }
  });

  test("能浏览：视频流 / 详情 / 评论读 / 搜索 / 能力位 / health / 语音货架都放行", async () => {
    const fakeId = new mongoose.Types.ObjectId().toString();
    const feed = await request(app).get("/api/branch/videos").set(authHeader(guestToken)).expect(200);
    expect(feed.body.ok).toBe(true);

    // 视频不存在 → 404 是 controller 的事；闸不该把它变成 403
    const detail = await request(app).get(`/api/branch/videos/${fakeId}`).set(authHeader(guestToken));
    expect(detail.status).not.toBe(403);
    const comments = await request(app).get(`/api/branch/videos/${fakeId}/comments`).set(authHeader(guestToken));
    expect(comments.status).not.toBe(403);

    await request(app).get("/api/search/suggest?q=abc").set(authHeader(guestToken)).expect(200);
    // /api/ark/health 是 App 开机探能力位的读端点，游客也要能问（拦了整个 App 的档位探测会掉）
    const health = await request(app).get("/api/ark/health").expect(200);
    expect(health.body.ok).toBe(true);
    await request(app).get("/api/tts/voices").expect(200);

    // 新能力位：App 读它，不硬编码
    const caps = await request(app).get("/api/auth/capabilities").expect(200);
    expect(caps.body.guestEnabled).toBe(true);
    expect(caps.body.guests).toEqual({
      browse: true,
      play: false,
      write: false,
      aiGenerate: false,
      aiCredits: 0,
      tickets: 0,
    });
  });

  test("不能发布作品 / 评论 / 关注 / 私信 / 购买 / 上传：统一 403 GUEST_FORBIDDEN", async () => {
    const fakeId = new mongoose.Types.ObjectId().toString();
    const cases = [
      ["发布作品", request(app).post("/api/branch/videos").set(authHeader(guestToken)).send({})],
      ["发评论", request(app).post(`/api/branch/videos/${fakeId}/comments`).set(authHeader(guestToken)).send({ text: "hi" })],
      ["关注", request(app).post(`/api/users/${fakeId}/follow`).set(authHeader(guestToken)).send({})],
      ["私信", request(app).post("/api/messages/send").set(authHeader(guestToken)).send({ toUserId: fakeId, text: "hi" })],
      ["购买", request(app).post(`/api/personas/${fakeId}/purchase`).set(authHeader(guestToken)).send({})],
      ["发点子", request(app).post("/api/ideas").set(authHeader(guestToken)).send({ title: "x" })],
      ["上传", request(app).post("/api/uploads/image").set(authHeader(guestToken)).send({})],
    ];
    for (const [label, pending] of cases) {
      const res = await pending;
      expect({ label, status: res.status, code: res.body.code }).toEqual({ label, status: 403, code: "GUEST_FORBIDDEN" });
      expect(res.body.details?.bind).toBe("/api/auth/guest/upgrade/start");
      expect(res.body.details?.feature).toBe("write");
    }
  });

  test("播放计数 / 浏览计数 / 举报这类公开写不拦（闸只拦需要身份的写）", async () => {
    const fakeId = new mongoose.Types.ObjectId().toString();
    const play = await request(app).post(`/api/branch/videos/${fakeId}/play`).set(authHeader(guestToken)).send({});
    expect(play.status).not.toBe(403); // 视频不存在 → 404，但闸没拦

    const report = await request(app)
      .post("/api/branch/reports")
      .set(authHeader(guestToken))
      .send({ targetType: "video", targetId: fakeId, reason: "other" });
    expect(report.status).not.toBe(403);
  });

  test("游客身份期间 AI 额度 = 0：钱包回全 0，且不建钱包、不写账本", async () => {
    // 升级前读一次钱包：回 200 + 全 0（404 会被 App 当成「这台服务器没有钱包」）
    const res = await request(app).get("/api/me/wallet").set(authHeader(guestToken)).expect(200);
    expect(res.body.wallet).toMatchObject({ plan: 0, addon: 0, frozen: false });
    expect(res.body.paid).toBe(false);

    const User = require("../src/models/User");
    const TokenLedger = require("../src/models/TokenLedger");
    const doc = await User.findById(guestId).lean();
    expect(doc.points).toBe(0);
    // 不建钱包 = 不发新人额度（建钱包那一发就是 welcomeTokens 的印钱口）
    expect(doc.tokenWallet).toBeUndefined();
    expect(await TokenLedger.countDocuments({ user: doc._id })).toBe(0);
  });

  test("游客身份期间游戏券 = 0：绕过闸直接问服务层也拿不到月度券", async () => {
    const gameTicket = require("../src/services/gameTicket.service");
    const GameTicketGrant = require("../src/models/GameTicketGrant");
    const t = await gameTicket.balance(guestId);
    expect(t).toMatchObject({ granted: 0, left: 0, limit: 6 });
    expect(await GameTicketGrant.countDocuments({ userId: guestId, source: "monthly" })).toBe(0);
  });
});

describe("正式用户不受影响", () => {
  test("正式用户：guest=false、能关注、写接口不被误拦", async () => {
    const { user, token } = await createFormalUser();
    const target = await createFormalUser();

    const me = await request(app).get("/api/auth/me").set(authHeader(token)).expect(200);
    expect(me.body.user.guest).toBe(false);
    expect(me.body.user.guestExpiresAt).toBeNull();
    expect(me.body.user.email).toBe(user.email);

    const follow = await request(app).post(`/api/users/${target.user._id}/follow`).set(authHeader(token)).send({}).expect(200);
    expect(follow.body.following).toBe(true);

    // 写接口走到 controller 的参数校验（400），而不是被游客闸 403
    const publish = await request(app).post("/api/branch/videos").set(authHeader(token)).send({});
    expect(publish.status).toBe(400);
    expect(publish.body.code).not.toBe("GUEST_FORBIDDEN");

    // 游客闸不误伤正式账号：游戏大厅与能力位 health 都照常
    const tickets = await request(app).get("/api/game/tickets").set(authHeader(token)).expect(200);
    expect(tickets.body.left).toBe(6);
    const health = await request(app).get("/api/ark/health").expect(200);
    expect(health.body.ok).toBe(true);
  });

  test("schema 必填校验对正式账号照旧（username/email 仍 required）", async () => {
    const User = require("../src/models/User");
    await expect(User.create({ passwordHash: "hashed" })).rejects.toThrow(/username/);
  });

  test("正式用户登录返回 guest=false，登录流程没有变化", async () => {
    const { user } = await createFormalUser();
    const User = require("../src/models/User");
    user.passwordHash = await require("bcryptjs").hash("secret123", 4);
    await user.save();

    const res = await request(app)
      .post("/api/auth/login")
      .send({ emailOrUsername: user.email, password: "secret123" })
      .expect(200);
    expect(res.body.user._id).toBe(String(user._id));
    expect(res.body.user.guest).toBe(false);
  });
});

describe("POST /api/auth/guest/upgrade", () => {
  async function setupGuest() {
    const res = await loginGuest().expect(201);
    return { guest: res.body.user, token: res.body.token };
  }

  test("邮箱升级：同一个 userId 变正式，密码能登录，游客 token 作废", async () => {
    const { guest, token } = await setupGuest();
    const email = `upgrade_${crypto.randomUUID().slice(0, 8)}@test.local`;

    const start = await request(app)
      .post("/api/auth/guest/upgrade/start")
      .set(authHeader(token))
      .send({ mode: "email", email })
      .expect(200);
    expect(start.body.mode).toBe("email");
    expect(typeof start.body.cooldown).toBe("number");

    // start 已经发过一枚码（这里没有真邮件可读），直接再种一枚最新的码给 verify 用
    const code = await seedEmailOtp(email);

    const res = await request(app)
      .post("/api/auth/guest/upgrade/verify")
      .set(authHeader(token))
      .send({ mode: "email", email, code, username: "upgraded_user", password: "secret123", displayName: "升级后" })
      .expect(200);

    expect(res.body.user._id).toBe(guest._id); // ★ 同一个 userId
    expect(res.body.user.guest).toBe(false);
    expect(res.body.user.email).toBe(email);
    expect(typeof res.body.token).toBe("string");

    // 旧游客 token 立即失效（tokenVersion++）
    await request(app).get("/api/auth/me").set(authHeader(token)).expect(401);
    // 新 token 有效，身份是正式账号
    const me = await request(app).get("/api/auth/me").set(authHeader(res.body.token)).expect(200);
    expect(me.body.user.guest).toBe(false);

    // 密码真的绑上了：可以用邮箱 + 密码登录，仍是同一个 userId
    const login = await request(app)
      .post("/api/auth/login")
      .send({ emailOrUsername: email, password: "secret123" })
      .expect(200);
    expect(login.body.user._id).toBe(guest._id);

    // 升级只发一次注册点数（1000）并记一条 signup 账本
    const User = require("../src/models/User");
    const PointsLedger = require("../src/models/PointsLedger");
    const doc = await User.findById(guest._id).lean();
    expect(doc.username).toBe("upgraded_user");
    expect(doc.displayName).toBe("升级后");
    expect(doc.points).toBe(1000);
    expect(await PointsLedger.countDocuments({ user: doc._id, reason: "signup" })).toBe(1);
    // ★ 券与 AI 额度也是升级后才发：游客期间不建钱包、不懒发券（见「只能浏览视频」那一组）；
    //   变正式账号后的第一次触达才真的发新人额度（170000 welcome + 当天 2000）与当月 6 张券。
    const walletRes = await request(app).get("/api/me/wallet").set(authHeader(res.body.token)).expect(200);
    expect(walletRes.body.wallet.plan + walletRes.body.wallet.addon).toBe(172_000);
    const ticketsRes = await request(app).get("/api/game/tickets").set(authHeader(res.body.token)).expect(200);
    expect(ticketsRes.body).toMatchObject({ granted: 6, left: 6 });
    // 用户还是一条，没有新建账号
    expect(await User.countDocuments({})).toBe(1);
  });

  test("升级后同一设备键 /guest 拿回同一个（已升级）账号，不多开游客", async () => {
    const key = randomKey();
    const first = await loginGuest(key).expect(201);
    const email = `keep_${crypto.randomUUID().slice(0, 8)}@test.local`;
    const code = await seedEmailOtp(email);
    await request(app)
      .post("/api/auth/guest/upgrade/verify")
      .set(authHeader(first.body.token))
      .send({ mode: "email", email, code, username: "keep_user", password: "secret123" })
      .expect(200);

    const again = await loginGuest(key).expect(200);
    expect(again.body.created).toBe(false);
    expect(again.body.user._id).toBe(first.body.user._id);
    expect(again.body.user.guest).toBe(false);
  });

  test("手机号升级：phone/phoneVerified 落库，email 仍是合成地址", async () => {
    const { guest, token } = await setupGuest();
    const phone = "13800138000";
    const start = await request(app)
      .post("/api/auth/guest/upgrade/start")
      .set(authHeader(token))
      .send({ mode: "phone", phone })
      .expect(200);
    expect(start.body.mode).toBe("phone");

    const code = await seedPhoneOtp(phone);
    const res = await request(app)
      .post("/api/auth/guest/upgrade/verify")
      .set(authHeader(token))
      .send({ mode: "phone", phone, code, username: "phone_user", password: "secret123" })
      .expect(200);

    expect(res.body.user._id).toBe(guest._id);
    expect(res.body.user.guest).toBe(false);
    const User = require("../src/models/User");
    const doc = await User.findById(guest._id).lean();
    expect(doc.phone).toBe(phone);
    expect(doc.phoneVerified).toBe(true);
    expect(doc.email).toMatch(/@guest\.ideahub\.local$/);
  });

  test("目标邮箱已被正式账号占用 → 409 ACCOUNT_TAKEN", async () => {
    const { token } = await setupGuest();
    const { user } = await createFormalUser();
    const res = await request(app)
      .post("/api/auth/guest/upgrade/start")
      .set(authHeader(token))
      .send({ mode: "email", email: user.email })
      .expect(409);
    expect(res.body.code).toBe("ACCOUNT_TAKEN");
  });

  test("用户名被占用 → 409 USERNAME_TAKEN", async () => {
    const { token } = await setupGuest();
    const { user } = await createFormalUser();
    const email = `dup_${crypto.randomUUID().slice(0, 8)}@test.local`;
    const code = await seedEmailOtp(email);

    const res = await request(app)
      .post("/api/auth/guest/upgrade/verify")
      .set(authHeader(token))
      .send({ mode: "email", email, code, username: user.username, password: "secret123" })
      .expect(409);
    expect(res.body.code).toBe("USERNAME_TAKEN");
  });

  test("非游客账号调用升级接口 → 400 NOT_GUEST", async () => {
    const { token } = await createFormalUser();
    const res = await request(app)
      .post("/api/auth/guest/upgrade/start")
      .set(authHeader(token))
      .send({ mode: "email", email: "x@test.local" })
      .expect(400);
    expect(res.body.code).toBe("NOT_GUEST");
  });

  test("缺验证码 / 密码过短 → 400", async () => {
    const { token } = await setupGuest();
    const email = `bad_${crypto.randomUUID().slice(0, 8)}@test.local`;
    await request(app)
      .post("/api/auth/guest/upgrade/verify")
      .set(authHeader(token))
      .send({ mode: "email", email, username: "bad_user", password: "secret123" })
      .expect(400);

    const code = await seedEmailOtp(email);
    await request(app)
      .post("/api/auth/guest/upgrade/verify")
      .set(authHeader(token))
      .send({ mode: "email", email, code, username: "bad_user", password: "123" })
      .expect(400);
  });

  test("错验证码 → 400，账号仍是游客", async () => {
    const { token } = await setupGuest();
    const email = `wrong_${crypto.randomUUID().slice(0, 8)}@test.local`;
    await seedEmailOtp(email);

    const res = await request(app)
      .post("/api/auth/guest/upgrade/verify")
      .set(authHeader(token))
      .send({ mode: "email", email, code: "000000", username: "wrong_user", password: "secret123" })
      .expect(400);
    expect(res.body.code).toBe("VALIDATION_ERROR");

    const me = await request(app).get("/api/auth/me").set(authHeader(token)).expect(200);
    expect(me.body.user.guest).toBe(true);
  });
});
