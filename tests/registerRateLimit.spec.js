// tests/registerRateLimit.spec.js
// 注册加固第一层：同 IP 每小时 / 每天的注册限流（2026-11-30）。
//
// ★ 这份 spec 是**唯一**在 test 环境下打开限流器的文件（RATE_LIMIT_IN_TEST=1，见
//   middleware/rateLimit.js 里那段说明）。其余 spec 的限流仍然整体关闭 —— 不这样的话
//   后面每一个会注册账号的套件都要开始撞 429，失败信息还会长得像业务错。
// ★ 断言的是**回包码、Retry-After、库里真的没多出来账号**，不是某句提示文案：
//   这里防的是「限流看着挂上了、其实一路放行」这种不报错的失效。
process.env.NODE_ENV = "test";
process.env.RATE_LIMIT_IN_TEST = "1"; // 必须在 require app 之前
process.env.REGISTER_RATE_IP_HOUR = "2";
process.env.REGISTER_RATE_IP_DAY = "100";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";

const express = require("express");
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
  // ★ 一定要删：RATE_LIMIT_IN_TEST 留着会让同进程里后面的套件也走进限流器
  delete process.env.RATE_LIMIT_IN_TEST;
  delete process.env.REGISTER_RATE_IP_HOUR;
  delete process.env.REGISTER_RATE_IP_DAY;
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

/** 每次给一套不重名的账号，避免撞上邮箱/用户名查重 */
function payload() {
  seq += 1;
  return { username: `rl_user_${seq}`, email: `rl_${seq}@example.com`, password: "Passw0rd!123" };
}

function reg(ip, body = payload()) {
  return request(app).post("/api/auth/register").set("X-Real-IP", ip).send(body);
}

describe("注册第一层 · 同 IP 每小时限流", () => {
  test("前 2 次放行，第 3 次 429 REGISTER_RATE_LIMITED（默认 5/小时；这里用 env 调成 2）", async () => {
    const ip = "203.0.113.10";
    await reg(ip).expect(201);
    await reg(ip).expect(201);

    const third = payload();
    const res = await reg(ip, third);
    expect(res.status).toBe(429);
    expect(res.body.ok).toBe(false);
    expect(res.body.code).toBe("REGISTER_RATE_LIMITED");
    expect(res.body.details.retryAfter).toBeGreaterThan(0);
    expect(res.body.details.retryAfter).toBeLessThanOrEqual(3600);
    // 头与 body 两个都给：老客户端只认 Retry-After
    expect(res.headers["retry-after"]).toBe(String(res.body.details.retryAfter));

    // 被限的那一次连用户都不该建（不是"回 429 但还是建了号"）
    expect(await mongoose.model("User").countDocuments({ email: third.email })).toBe(0);
  });

  test("换一个 IP 不受影响（按 IP 分桶，不是全站共用一个）", async () => {
    const res = await reg("203.0.113.11");
    expect(res.status).toBe(201);
  });

  test("失败请求也计入 —— 拿无效请求试探同样会撞墙", async () => {
    const ip = "203.0.113.12";
    // 缺 password：400，但已经消耗了两次额度
    await reg(ip, { username: "rl_bad_1", email: "rl_bad_1@example.com" }).expect(400);
    await reg(ip, { username: "rl_bad_2", email: "rl_bad_2@example.com" }).expect(400);
    const res = await reg(ip);
    expect(res.status).toBe(429);
    expect(res.body.code).toBe("REGISTER_RATE_LIMITED");
  });
});

describe("注册第一层 · 同 IP 每天限流", () => {
  test("小时额度很宽时，第 3 次仍会被「天」这一道按天拦住（retryAfter > 1 小时）", async () => {
    // 单独拿一份限流器实例：路由里那两道的窗口是 require 时定死的，
    // 这里用 isolateModules 造一份新实例把「天」调到 2，并挂到一个最小 express 上真跑请求。
    process.env.REGISTER_RATE_IP_HOUR = "100";
    process.env.REGISTER_RATE_IP_DAY = "2";

    let miniApp;
    jest.isolateModules(() => {
      const { registerRateLimit } = require("../src/middleware/registerRateLimit");
      miniApp = express();
      miniApp.use(express.json());
      miniApp.post("/probe", ...registerRateLimit(), (req, res) => res.json({ ok: true }));
    });

    const hit = () => request(miniApp).post("/probe").set("X-Real-IP", "198.51.100.7").send({});
    await hit().expect(200);
    await hit().expect(200);

    const res = await hit();
    expect(res.status).toBe(429);
    expect(res.body.code).toBe("REGISTER_RATE_LIMITED");
    // 按天算的余量：一定大于一小时的 3600 秒（这就是「天」这一道真的在计数的证据）
    expect(res.body.details.retryAfter).toBeGreaterThan(3600);
    expect(res.body.details.retryAfter).toBeLessThanOrEqual(24 * 3600);

    // 还原，避免影响同文件后续用例
    process.env.REGISTER_RATE_IP_HOUR = "2";
    process.env.REGISTER_RATE_IP_DAY = "100";
  });
});

describe("注册参数 · 默认值与 env 覆盖只有一处实现", () => {
  const policy = require("../src/utils/registerPolicy");
  const KEY = ["REGISTER_RATE_IP_HOUR", "REGISTER_RATE_IP_DAY"];

  afterEach(() => {
    for (const k of KEY) delete process.env[k];
    delete process.env.REGISTER_REQUIRE_OTP;
  });

  test("不写 env：默认 5/小时、10/天", () => {
    for (const k of KEY) delete process.env[k];
    expect(policy.registerHourlyMax()).toBe(5);
    expect(policy.registerDailyMax()).toBe(10);
  });

  test("写了 env：按 env 走；写坏 / 写 0 回退到更严的默认值（不把保护关掉）", () => {
    process.env.REGISTER_RATE_IP_HOUR = "7";
    process.env.REGISTER_RATE_IP_DAY = "20";
    expect(policy.registerHourlyMax()).toBe(7);
    expect(policy.registerDailyMax()).toBe(20);

    process.env.REGISTER_RATE_IP_HOUR = "abc";
    process.env.REGISTER_RATE_IP_DAY = "0";
    expect(policy.registerHourlyMax()).toBe(5);
    expect(policy.registerDailyMax()).toBe(10);
  });

  test("第二层开关：没写 / 写错 / off 都是关，只有明确的 on 类值才开", () => {
    delete process.env.REGISTER_REQUIRE_OTP;
    expect(policy.registerRequiresOtp()).toBe(false);
    process.env.REGISTER_REQUIRE_OTP = "maybe";
    expect(policy.parseSwitch("maybe")).toBeNull();
    expect(policy.registerRequiresOtp()).toBe(false);
    process.env.REGISTER_REQUIRE_OTP = "off";
    expect(policy.registerRequiresOtp()).toBe(false);
    process.env.REGISTER_REQUIRE_OTP = "on";
    expect(policy.registerRequiresOtp()).toBe(true);
  });
});
