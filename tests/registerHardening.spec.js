// tests/registerHardening.spec.js
// 注册加固（2026-11-30）第二层 + 第一层里「同邮箱 409」的回归。
//
// 覆盖：
//   ① 默认（REGISTER_REQUIRE_OTP 没写）老 App 的无码流程一个字都不变：201；
//   ② 同邮箱重复注册仍是 409，且回包 code=DUPLICATE（原来会填成 SERVER_ERROR，客户端对不上）；
//   ③ 打开第二层：缺码 403 OTP_REQUIRED、码不对 400、带有效码 201 且 emailVerified=true；
//   ④ 能力位 GET /api/auth/capabilities 的 registerRequiresOtp 跟着开关走；
//   ⑤ REGISTER_REQUIRE_OTP 写错时生产配置自检要报出来（不能静默当关）。
//
// ★ 本文件**不打开**限流器（没设 RATE_LIMIT_IN_TEST）：这里测的是注册语义，
//   不是限流；限流有 tests/registerRateLimit.spec.js 单独一份。
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";

const request = require("supertest");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

// 本机新 worktree 首跑 Mongod 启动会超过 jest 默认的 5 秒（仓库其它套件也有这个坑，
// 见 .github/workflows/test.yml 文件头）；只放宽本文件的默认超时，不改全局配置。
jest.setTimeout(60000);

let mongod;
let app;
let seq = 0;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongod.getUri();
  const { connectDB } = require("../src/config/db");
  await connectDB();
  app = require("../src/app");
  await mongoose.model("User").syncIndexes();
});

afterAll(async () => {
  delete process.env.REGISTER_REQUIRE_OTP;
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

afterEach(() => {
  delete process.env.REGISTER_REQUIRE_OTP;
});

function payload(overrides = {}) {
  seq += 1;
  return {
    username: `reg_user_${seq}`,
    email: `reg_${seq}@example.com`,
    password: "Passw0rd!123",
    ...overrides,
  };
}

function reg(body) {
  return request(app).post("/api/auth/register").send(body);
}

describe("第二层默认关：线上老 App 的注册体验不受影响", () => {
  test("不带 code 照常注册 201，回包形状不变", async () => {
    const body = payload();
    const res = await reg(body);
    expect(res.status).toBe(201);
    expect(res.body.ok).toBe(true);
    expect(typeof res.body.token).toBe("string");
    expect(res.body.user.username).toBe(body.username);
    expect(res.body.user.email).toBe(body.email);
  });

  test("能力位 registerRequiresOtp=false", async () => {
    const res = await request(app).get("/api/auth/capabilities");
    expect(res.status).toBe(200);
    expect(res.body.registerRequiresOtp).toBe(false);
  });
});

describe("第一层：同邮箱 / 同用户名重复仍 409", () => {
  test("同邮箱换个用户名 → 409，回包 code=DUPLICATE，库里只有一个账号", async () => {
    const first = payload({ email: "dup@example.com" });
    await reg(first).expect(201);

    const second = payload({ email: "DUP@example.com" });
    const res = await reg(second);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("DUPLICATE");
    expect(res.body.ok).toBe(false);

    const n = await mongoose.model("User").countDocuments({ email: { $regex: /^dup@example\.com$/i } });
    expect(n).toBe(1);
  });

  test("同用户名换个邮箱 → 409", async () => {
    const first = payload({ username: "dup_name" });
    await reg(first).expect(201);
    await reg(payload({ username: "dup_name" })).expect(409);
  });
});

describe("第二层打开（REGISTER_REQUIRE_OTP=on）", () => {
  test("缺码 → 403 OTP_REQUIRED，且不建号；能力位变 true", async () => {
    process.env.REGISTER_REQUIRE_OTP = "on";
    const body = payload();

    const res = await reg(body);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("OTP_REQUIRED");
    expect(res.body.details.startEndpoint).toBe("/api/auth/email/register/start");

    expect(await mongoose.model("User").countDocuments({ email: body.email })).toBe(0);

    const caps = await request(app).get("/api/auth/capabilities");
    expect(caps.body.registerRequiresOtp).toBe(true);
  });

  test("码不对 → 400 VALIDATION_ERROR（与 email/register/verify 同一套提示）", async () => {
    process.env.REGISTER_REQUIRE_OTP = "on";
    const body = payload();
    const res = await reg({ ...body, code: "xxxxxx" });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VALIDATION_ERROR");
  });

  test("带有效码 → 201，emailVerified=true（邮箱大小写不影响验码）", async () => {
    process.env.REGISTER_REQUIRE_OTP = "on";
    const { createOtp } = require("../src/services/otp.service");
    const email = "Otp.User@Example.com";
    const { code } = await createOtp({ target: "otp.user@example.com", purpose: "email_register" });

    const body = payload({ email, code });
    const res = await reg(body);
    expect(res.status).toBe(201);
    expect(typeof res.body.token).toBe("string");

    const user = await mongoose.model("User").findOne({ email });
    expect(user).toBeTruthy();
    expect(user.emailVerified).toBe(true);
  });

  test("验证码用过一次就作废（重放注册第二个号 → 400）", async () => {
    process.env.REGISTER_REQUIRE_OTP = "on";
    const { createOtp } = require("../src/services/otp.service");
    const email = "replay@example.com";
    const { code } = await createOtp({ target: email, purpose: "email_register" });

    await reg(payload({ email, code })).expect(201);
    const replay = await reg(payload({ email: "replay2@example.com", code }));
    expect(replay.status).toBe(400);
    expect(await mongoose.model("User").countDocuments({ email: "replay2@example.com" })).toBe(0);
  });
});

describe("配置自检：开关写错不能静默当关", () => {
  const base = {
    NODE_ENV: "production",
    JWT_SECRET: "x".repeat(40),
    OTP_PEPPER: "a-real-pepper",
    SMS_PROVIDER: "aliyun",
    CORS_ORIGINS: "https://qimeng.example",
  };
  const problemsOf = (extra) =>
    require("../src/config/preflight").collectConfigProblems({ ...base, ...extra }).problems;

  test("写了认不出的值 → 报一条配置错误", () => {
    const problems = problemsOf({ REGISTER_REQUIRE_OTP: "enabled" });
    expect(problems.some((p) => p.includes("REGISTER_REQUIRE_OTP"))).toBe(true);
  });

  test("on / off / 没写 → 不报这一条", () => {
    for (const value of ["on", "off", undefined]) {
      const problems = problemsOf(value === undefined ? {} : { REGISTER_REQUIRE_OTP: value });
      expect(problems.some((p) => p.includes("REGISTER_REQUIRE_OTP"))).toBe(false);
    }
  });
});
