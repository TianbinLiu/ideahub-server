// tests/resendWebhook.spec.js
// Resend 邮件事件回调（2026-12-02）的回归。
//
// 覆盖：
//   ① 验签：缺 secret → 503（拒绝一切，不能裸跑）；缺签名 / 签名错 / 时间戳过期 → 401；
//   ② 幂等：同一 email id + 同一事件重复投递只落一条，重复那次回 200 duplicate；
//   ③ 事件：delivered / bounced / complained / delivery_delayed 落 emailEvents；
//   ④ 告警：bounced / complained 打 `[RESEND-EVENT]` error 日志，收件人脱敏（l***@gmail.com）；
//   ⑤ OTP 回连：bounced 把对应 token 标 deliveryFailed；delivered 不标；status 端点读得到；
//   ⑥ 不落正文：payload 里塞的 html / text / 验证码不进入库文档；
//   ⑦ 发信那一拍把 Resend 的 email id 写进 OtpToken（webhook 回连的钥匙）。
//
// ★ 不打开限流（没设 RATE_LIMIT_IN_TEST）：这里测的是回调语义，不是限流器。
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
process.env.EMAIL_PROVIDER = "dev";

const request = require("supertest");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const { Webhook } = require("svix");

jest.setTimeout(60000);

// 32 字节的测试密钥；真实密钥只在生产 .env 里，绝不入仓（本文件里的值是本地假值）。
const SECRET = `whsec_${Buffer.alloc(32, 7).toString("base64")}`;

let mongod;
let app;
let msgSeq = 0;
let originalFetch;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongod.getUri();
  process.env.RESEND_WEBHOOK_SECRET = SECRET;
  const { connectDB } = require("../src/config/db");
  await connectDB();
  app = require("../src/app");
  // 幂等靠 (emailId, event) 唯一索引；测试里显式建一遍，不依赖 autoIndex 的时序。
  await mongoose.model("EmailEvent").syncIndexes();
  await mongoose.model("OtpToken").syncIndexes();
});

afterAll(async () => {
  delete process.env.RESEND_WEBHOOK_SECRET;
  delete process.env.EMAIL_PROVIDER;
  delete process.env.EMAIL_FROM;
  delete process.env.RESEND_API_KEY;
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(async () => {
  process.env.RESEND_WEBHOOK_SECRET = SECRET;
  process.env.EMAIL_PROVIDER = "dev";
  delete process.env.EMAIL_FROM;
  await mongoose.model("EmailEvent").deleteMany({});
  await mongoose.model("OtpToken").deleteMany({});
  msgSeq += 1;
});

afterEach(() => {
  jest.restoreAllMocks();
  delete process.env.RESEND_API_KEY;
  if (originalFetch) {
    global.fetch = originalFetch;
    originalFetch = undefined;
  }
});

function payload(type, data = {}) {
  return {
    type,
    created_at: "2026-12-02T00:00:00.000Z",
    data: {
      email_id: "re_default",
      to: ["user@gmail.com"],
      subject: "Your IdeaHub verification code",
      ...data,
    },
  };
}

/** 用 svix 官方库签一条请求（与生产验签同一套实现；测试里不手写 HMAC）。 */
function signed(bodyObj, { secret = SECRET, timestamp = new Date(), msgId } = {}) {
  const body = JSON.stringify(bodyObj);
  const ts = Math.floor(timestamp.getTime() / 1000);
  const id = msgId || `msg_${Date.now()}_${msgSeq}`;
  const signature = new Webhook(secret).sign(id, timestamp, body);
  return {
    body,
    headers: {
      "svix-id": id,
      "svix-timestamp": String(ts),
      "svix-signature": signature,
    },
  };
}

function postRaw(sig) {
  let req = request(app).post("/api/webhooks/resend");
  for (const [k, v] of Object.entries(sig.headers)) req = req.set(k, v);
  return req.set("Content-Type", "application/json").send(sig.body);
}

describe("验签：缺 secret / 缺签名 / 签名错 / 时间戳过期", () => {
  test("缺 RESEND_WEBHOOK_SECRET → 503，且一条事件都不落库", async () => {
    delete process.env.RESEND_WEBHOOK_SECRET;
    const sig = signed(payload("email.delivered"));
    const res = await postRaw(sig);
    expect(res.status).toBe(503);
    expect(res.body.code).toBe("WEBHOOK_NOT_CONFIGURED");
    expect(await mongoose.model("EmailEvent").countDocuments({})).toBe(0);
  });

  test("没有 svix 三个头 → 401", async () => {
    const res = await request(app)
      .post("/api/webhooks/resend")
      .set("Content-Type", "application/json")
      .send(JSON.stringify(payload("email.delivered")));
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("INVALID_SIGNATURE");
  });

  test("签名不对（body 被改过）→ 401", async () => {
    const sig = signed(payload("email.delivered", { email_id: "re_tamper" }));
    sig.body = sig.body.replace("re_tamper", "re_tamper_evil");
    const res = await postRaw(sig);
    expect(res.status).toBe(401);
    expect(await mongoose.model("EmailEvent").countDocuments({})).toBe(0);
  });

  test("时间戳超过 5 分钟 → 401（防重放）", async () => {
    const old = new Date(Date.now() - 6 * 60 * 1000);
    const sig = signed(payload("email.delivered"), { timestamp: old });
    const res = await postRaw(sig);
    expect(res.status).toBe(401);
    expect(await mongoose.model("EmailEvent").countDocuments({})).toBe(0);
  });
});

describe("幂等：按 Resend email id + 事件类型去重", () => {
  test("同一事件投两次只落一条，第二次回 duplicate", async () => {
    const sig = signed(payload("email.delivered", { email_id: "re_dup" }));
    const first = await postRaw(sig);
    const second = await postRaw(sig);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body.duplicate).toBe(true);
    expect(await mongoose.model("EmailEvent").countDocuments({ emailId: "re_dup" })).toBe(1);
  });

  test("同一封邮件的不同事件各落一条（delivered 之后 bounced 也要留下）", async () => {
    await postRaw(signed(payload("email.delivered", { email_id: "re_two_events" })));
    await postRaw(signed(payload("email.bounced", { email_id: "re_two_events" })));
    expect(await mongoose.model("EmailEvent").countDocuments({ emailId: "re_two_events" })).toBe(2);
  });
});

describe("四类事件落库", () => {
  test("delivered → 一行，bounceType/reason 为空", async () => {
    const res = await postRaw(signed(payload("email.delivered", { email_id: "re_delivered" })));
    expect(res.status).toBe(200);

    const doc = await mongoose.model("EmailEvent").findOne({ emailId: "re_delivered" }).lean();
    expect(doc.event).toBe("email.delivered");
    expect(doc.to).toEqual(["user@gmail.com"]);
    expect(doc.subject).toBe("Your IdeaHub verification code");
    expect(doc.bounceType).toBe("");
    expect(doc.reason).toBe("");
    expect(doc.createdAt.toISOString()).toBe("2026-12-02T00:00:00.000Z");
  });

  test("delivery_delayed → 一行", async () => {
    await postRaw(signed(payload("email.delivery_delayed", { email_id: "re_delayed" })));
    expect(await mongoose.model("EmailEvent").countDocuments({ emailId: "re_delayed", event: "email.delivery_delayed" })).toBe(1);
  });

  test("bounced → 存 bounceType（带 subType）与 reason", async () => {
    await postRaw(
      signed(
        payload("email.bounced", {
          email_id: "re_bounced_meta",
          bounce: {
            type: "Permanent",
            subType: "Suppressed",
            message: "The recipient's email address is on the suppression list.",
          },
        }),
      ),
    );

    const doc = await mongoose.model("EmailEvent").findOne({ emailId: "re_bounced_meta" }).lean();
    expect(doc.event).toBe("email.bounced");
    expect(doc.bounceType).toBe("Permanent/Suppressed");
    expect(doc.reason).toContain("suppression list");
  });

  test("不认识的事件（opened / clicked）回 200 但不落库，避免 Resend 无限重试", async () => {
    const res = await postRaw(signed(payload("email.opened", { email_id: "re_opened" })));
    expect(res.status).toBe(200);
    expect(await mongoose.model("EmailEvent").countDocuments({ emailId: "re_opened" })).toBe(0);
  });
});

describe("告警日志：前缀 + 脱敏", () => {
  test("bounced 打 [RESEND-EVENT] error，收件人脱敏，绝不出现完整地址", async () => {
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    await postRaw(signed(payload("email.bounced", { email_id: "re_log_bounce", to: ["lena@gmail.com"] })));

    const line = spy.mock.calls.map((c) => c.join(" ")).find((s) => s.includes("[RESEND-EVENT]"));
    expect(line).toBeTruthy();
    expect(line).toContain("event=email.bounced");
    expect(line).toContain("emailId=re_log_bounce");
    expect(line).toContain("l***@gmail.com");
    expect(line).not.toContain("lena@gmail.com");
  });

  test("complained 同样是 error 级", async () => {
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    await postRaw(signed(payload("email.complained", { email_id: "re_log_complaint", to: ["bob@qq.com"] })));

    const line = spy.mock.calls.map((c) => c.join(" ")).find((s) => s.includes("[RESEND-EVENT]"));
    expect(line).toBeTruthy();
    expect(line).toContain("event=email.complained");
    expect(line).toContain("b***@qq.com");
  });

  test("delivered 不是 error 级（不打扰告警通道）", async () => {
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    await postRaw(signed(payload("email.delivered", { email_id: "re_log_delivered" })));
    expect(spy.mock.calls.map((c) => c.join(" ")).some((s) => s.includes("[RESEND-EVENT]"))).toBe(false);
  });
});

describe("OTP 回连：bounced 标 deliveryFailed", () => {
  async function seedToken(emailId) {
    return mongoose.model("OtpToken").create({
      target: "otp@example.com",
      purpose: "email_register",
      codeHash: "hash",
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      lastSentAt: new Date(),
      emailId,
    });
  }

  test("bounced 把同一 emailId 的 token 标成 deliveryFailed=true", async () => {
    const token = await seedToken("re_otp_bounce");
    await postRaw(signed(payload("email.bounced", { email_id: "re_otp_bounce" })));

    const after = await mongoose.model("OtpToken").findById(token._id).lean();
    expect(after.deliveryFailed).toBe(true);
  });

  test("delivered 不标 deliveryFailed", async () => {
    const token = await seedToken("re_otp_delivered");
    await postRaw(signed(payload("email.delivered", { email_id: "re_otp_delivered" })));

    const after = await mongoose.model("OtpToken").findById(token._id).lean();
    expect(Boolean(after.deliveryFailed)).toBe(false);
  });

  test("complained 也不标（已送达，只是被标垃圾；不能让用户以为没收到）", async () => {
    const token = await seedToken("re_otp_complained");
    await postRaw(signed(payload("email.complained", { email_id: "re_otp_complained" })));

    const after = await mongoose.model("OtpToken").findById(token._id).lean();
    expect(Boolean(after.deliveryFailed)).toBe(false);
  });

  test("GET /api/auth/email/otp/status 按 requestId 读到 true；过期 / 已用 / 乱码都 false", async () => {
    const token = await seedToken("re_otp_status");
    await postRaw(signed(payload("email.bounced", { email_id: "re_otp_status" })));

    const hit = await request(app).get(`/api/auth/email/otp/status?requestId=${token._id}`);
    expect(hit.status).toBe(200);
    expect(hit.body).toEqual({ ok: true, deliveryFailed: true });

    const bad = await request(app).get("/api/auth/email/otp/status?requestId=not-an-id");
    expect(bad.body.deliveryFailed).toBe(false);

    const used = await seedToken("re_otp_used");
    await mongoose.model("OtpToken").updateOne({ _id: used._id }, { $set: { deliveryFailed: true, usedAt: new Date() } });
    const usedRes = await request(app).get(`/api/auth/email/otp/status?requestId=${used._id}`);
    expect(usedRes.body.deliveryFailed).toBe(false);
  });
});

describe("不落正文 / 验证码", () => {
  test("payload 里的 html / text / 验证码都不进入库文档", async () => {
    const code = "483920";
    await postRaw(
      signed(
        payload("email.bounced", {
          email_id: "re_no_body",
          html: `<p>Your verification code is <b>${code}</b></p>`,
          text: `Your verification code is ${code}`,
          code,
          otp: code,
        }),
      ),
    );

    const doc = await mongoose.model("EmailEvent").findOne({ emailId: "re_no_body" }).lean();
    expect(doc).toBeTruthy();
    // 模型只收这七位元数据，mongoose strict 也兜一层；这里连同值一起核一遍
    expect(Object.keys(doc).sort()).toEqual(
      ["_id", "bounceType", "createdAt", "emailId", "event", "reason", "subject", "to"].sort(),
    );
    expect(JSON.stringify(doc)).not.toContain(code);
    expect(JSON.stringify(doc)).not.toContain("verification code is");
  });
});

describe("发信时把 Resend email id 写进 OtpToken", () => {
  test("POST /api/auth/email/register/start → token.emailId = Resend 回包 id，且回 requestId", async () => {
    process.env.EMAIL_PROVIDER = "resend";
    process.env.EMAIL_FROM = "no-reply@ideahub.test";
    process.env.RESEND_API_KEY = "re_test_key_not_a_real_secret";
    originalFetch = global.fetch;
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ id: "re_from_resend_1" }),
    }));

    const res = await request(app).post("/api/auth/email/register/start").send({
      email: "mailid@example.com",
      username: "mail_id_user",
      password: "Passw0rd!123",
    });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(typeof res.body.requestId).toBe("string");

    const token = await mongoose.model("OtpToken").findOne({ target: "mailid@example.com", purpose: "email_register" }).lean();
    expect(token.emailId).toBe("re_from_resend_1");

    // 回连全链：webhook 退信 → status 端点读到 true
    await postRaw(signed(payload("email.bounced", { email_id: "re_from_resend_1" })));
    const status = await request(app).get(`/api/auth/email/otp/status?requestId=${token._id}`);
    expect(status.body.deliveryFailed).toBe(true);
  });
});
