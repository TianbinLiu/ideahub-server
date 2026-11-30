// tests/gameDuel.spec.js
// 「创意对对碰」（duel，2026-11-29）—— 服务端的规则接入。
// 设计正本在 app 仓 `docs/duel-mode.md`（§2.1 卡组与 8 个原因码、§9.5 计分、§9.8 服务端清单）；
// 服务端只做四件事：**房间按模式分队**、**开局校验卡组**、**回合引擎按 `rules: "duel"` 走 6 段**、
// **能力位 / 重连字段**。卡本身是玩家本机的事实（服务端没有卡目录）。
//
// 覆盖：
//   · 卡组校验 8 个原因码 + hash 与卡 id 清单对不上（unknown-card）+ 合法卡组照常进队；
//   · 队列与房间：duel4 / duel8 两种模式、与 match4 / match8 **分池**（老客户端不能拿 match4 代跑）、
//     房间 `rules: "duel"` / `maxRounds: 6` / `segmentSeconds: 10` / `members[].deck` 回显 / `hp: null`；
//   · 开局：duel 房全员必须有合法卡组（坏一份 → 400 BAD_DECK + `playerId` + 原因码）；
//   · 回合引擎：6 段打满 → GAME_OVER（胜者 = 累计段分最高）、**不扣血 / 不淘汰**、
//     settlement / phaseScores 里**没有** damage / hp / eliminated、**跳过事件回合**；
//   · 经典局完全不受影响（扣血、淘汰、事件、hp 照旧）；
//   · 断线重连：房间快照 + 回合快照能把「第几段 / 哪个阶段 / 我这一局的卡组」原样重发，卡组冻住不许换；
//   · 券与经典**同一套**（duel 局里带券出片扣 1 张券、不扣 token；没有"对对碰券"这种东西）；
//   · 能力位 `gameDuel` + 急停 `GAME_DUEL=off`（只停新开一局，存量局照旧可读）。
//
// ★ 这些判据错了都**零症状**，所以每条都要有反例：
//   · 拿 match4 代跑 duel → 老客户端进错规则（有金币 / 扣血），一句报错都没有；
//   · duel 不跳过事件 → 事件要"花钱换效果"，而 duel 没有金币，整桌卡在事件屏；
//   · duel 照经典扣血 → 第 3 段就有人血见底被淘汰，6 段累计榜少几行人；
//   · 卡组不冻 → 同一个人重连两次抽到两副牌；
//   · 6 段不结束 → 一直打下去（客户端 HUD 只画 6 格）。
//
// ★ 不联网、不花钱：MongoMemoryServer + supertest；券那一发把 fetch 换成间谍（与 tests/gameTicket.spec.js 同一套）。
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const request = require("supertest");

let mongod;
let app;
let gameDuel;
let roomConfig;
let GameRoom;
let GameQueue;
let gameTicket;
let wallet;
let GameTicket;
let GameTicketGrant;
let GenTaskCharge;
let TokenLedger;
let cloudinary;
let savedCloud;
let fetchSpy;
let calls;

const ENV_KEYS = ["GAME_ROOMS", "GAME_ROUNDS", "GAME_DUEL"];
let savedEnv;

const ARK = "https://ark.cn-beijing.volces.com/api/v3";
const CLOUD = "testcloud";
const MINI = "doubao-seedance-2-0-mini-260615"; // 草稿 480p（免费档能出的一条片）
const resp = (status, obj) => ({ status, text: async () => (typeof obj === "string" ? obj : JSON.stringify(obj)) });

let seq = 0;
async function registerUser(tag) {
  seq += 1;
  // 用户名上限 32 字符（src/utils/username.js）：tag 里那些 "count-too-many" 拼进去会超长，
  // 而注册被 400 掉会让一整组用例变成"卡在注册"（同一份判据在 gameRoom.spec 也踩过）。
  const slug = String(tag).replace(/[^a-z0-9]/gi, "").slice(0, 10);
  const name = `gd${seq}_${slug}_${Date.now().toString(36)}`;
  const res = await request(app)
    .post("/api/auth/register")
    .send({ username: name, email: `${name}@test.local`, password: "secret123" })
    .expect(201);
  return { id: res.body.user._id, username: name, auth: { Authorization: `Bearer ${res.body.token}` } };
}

// ── HTTP 小工具（与 tests/gameRoom.spec.js / gameRound.spec.js 同一套写法）────────
const create = (u, body) => request(app).post("/api/game/rooms").set(u.auth).send(body);
const join = (u, code, deck) => request(app).post("/api/game/rooms/join").set(u.auth).send({ code, ...(deck ? { deck } : {}) });
const ready = (u, code, value, deck) =>
  request(app)
    .post(`/api/game/rooms/${code}/ready`)
    .set(u.auth)
    .send({ ready: value, ...(deck ? { deck } : {}) });
const startRoom = (u, code) => request(app).post(`/api/game/rooms/${code}/start`).set(u.auth).send({});
const snapshot = (u, code) => request(app).get(`/api/game/rooms/${code}`).set(u.auth);
const enqueue = (u, mode, deck) => request(app).post("/api/game/queue").set(u.auth).send({ mode, ...(deck ? { deck } : {}) });
const queueState = (u) => request(app).get("/api/game/queue").set(u.auth);

const roundsStart = (u, code) => request(app).post(`/api/game/rooms/${code}/rounds/start`).set(u.auth).send({});
const submit = (u, code, body) => request(app).post(`/api/game/rooms/${code}/rounds/entries`).set(u.auth).send(body);
const current = (u, code) => request(app).get(`/api/game/rooms/${code}/rounds/current`).set(u.auth);
const phase = (u, code, value) => request(app).post(`/api/game/rooms/${code}/rounds/phase`).set(u.auth).send({ phase: value });
const like = (u, code, targetUserId) =>
  request(app).post(`/api/game/rooms/${code}/rounds/like`).set(u.auth).send({ targetUserId });
const vote = (u, code, targetUserId) =>
  request(app).post(`/api/game/rooms/${code}/rounds/vote`).set(u.auth).send({ targetUserId });
const settle = (u, code) => request(app).post(`/api/game/rooms/${code}/rounds/settle`).set(u.auth).send({});
const next = (u, code) => request(app).post(`/api/game/rooms/${code}/rounds/next`).set(u.auth).send({});
const events = (u, code) => request(app).get(`/api/game/rooms/${code}/rounds/events`).set(u.auth);
const history = (u, code) => request(app).get(`/api/game/rooms/${code}/rounds/history`).set(u.auth);

// ── 卡组构造（与服务端 config/gameDuel 的判据同形：40~50 张 / 人物 ≥3 / 场景 ≥1）──
/**
 * 造一份卡组（请求体形状：`{id,name,cardCount,hash,cardIds,cards}`）。
 * 默认 42 张 = 3 人物 + 1 场景 + 38 道具，hash 按服务端同一个算法算好（合法）。
 */
function deckOf({ id = "deck-a", name = "夜航四人组", count = 42, characters = 3, scenes = 1 } = {}) {
  const cards = [];
  let i = 0;
  for (let n = 0; n < characters; n += 1) cards.push({ id: `${id}-c${i++}`, type: "character" });
  for (let n = 0; n < scenes; n += 1) cards.push({ id: `${id}-c${i++}`, type: "scene" });
  while (cards.length < count) cards.push({ id: `${id}-c${i++}`, type: "prop" });
  const cardIds = cards.map((card) => card.id);
  return { id, name, cardCount: cardIds.length, hash: gameDuel.deckHashOf(cardIds), cardIds, cards };
}

/** 造一间 n 人的 duel 房：走**真队列**（duel4）撮合出来（第一个人是房主）。 */
async function matchedDuelRoom(n = 4, mode = "duel4") {
  const users = [];
  for (let i = 0; i < n; i += 1) users.push(await registerUser(`q${n}-${i}`));
  let code = null;
  for (const u of users) {
    const res = await enqueue(u, mode, deckOf({ id: `deck-${u.id}` })).expect(200);
    if (res.body.status === "matched") code = res.body.code;
  }
  expect(code).toBeTruthy();
  return { code, users, host: users[0] };
}

/** 造一间 n 人的经典 custom 房并开局（对照组：老玩法一个字段都不许变） */
async function playingClassicRoom(n = 2) {
  const users = [];
  for (let i = 0; i < n; i += 1) users.push(await registerUser(`cls${n}-${i}`));
  const created = await create(users[0], { mode: "custom", seats: n }).expect(201);
  const code = created.body.room.code;
  for (let i = 1; i < n; i += 1) {
    await join(users[i], code).expect(200);
    await ready(users[i], code, true).expect(200);
  }
  await startRoom(users[0], code).expect(200);
  return { code, users, host: users[0] };
}

/**
 * 打完一回合（4 人 / 2 人都行）：全员交片 → 展映 → 每人点一个赞 → 投票 → 房主结算。
 * ★ 点赞 / 投票都是"点下一个人"（不能赞 / 投自己），所以每人各得 1 赞 1 票 —— 段分只由卡数决定，
 *   胜负是确定的：rolesOf(0) 更高的人累计第一。
 */
async function playRound(room, { rolesOf = () => 1, itemsOf = () => 2 } = {}) {
  const { code, users, host } = room;
  for (let i = 0; i < users.length; i += 1) {
    await submit(users[i], code, {
      prompt: `第 ${i + 1} 个人的片子`,
      cardNames: ["人物卡", "道具卡"],
      roles: rolesOf(i),
      items: itemsOf(i),
      placeholder: true,
    }).expect(200);
  }
  await phase(host, code, "screening").expect(200);
  for (let i = 0; i < users.length; i += 1) {
    await like(users[i], code, users[(i + 1) % users.length].id).expect(200);
  }
  await phase(host, code, "voting").expect(200);
  for (let i = 0; i < users.length; i += 1) {
    await vote(users[i], code, users[(i + 1) % users.length].id).expect(200);
  }
  return settle(host, code).expect(200);
}

// ── 生命周期 ──────────────────────────────────────────────────────────
beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongod.getUri();
  process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
  const { connectDB } = require("../src/config/db");
  await connectDB();
  app = require("../src/app");
  gameDuel = require("../src/config/gameDuel");
  roomConfig = require("../src/config/gameRoom");
  GameRoom = require("../src/models/GameRoom");
  GameQueue = require("../src/models/GameQueue");
  gameTicket = require("../src/services/gameTicket.service");
  wallet = require("../src/services/tokenWallet.service");
  GameTicket = require("../src/models/GameTicket");
  GameTicketGrant = require("../src/models/GameTicketGrant");
  GenTaskCharge = require("../src/models/GenTaskCharge");
  TokenLedger = require("../src/models/TokenLedger");
  cloudinary = require("../src/config/cloudinary").cloudinary;
  savedCloud = cloudinary.config().cloud_name;
  cloudinary.config({ cloud_name: CLOUD });
  await Promise.all([
    GameRoom.createIndexes(),
    GameQueue.createIndexes(),
    GameTicket.createIndexes(),
    GenTaskCharge.createIndexes(),
  ]);
}, 120000);

afterAll(async () => {
  cloudinary.config({ cloud_name: savedCloud });
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(async () => {
  await GameRoom.deleteMany({});
  await GameQueue.deleteMany({});
  await GameTicket.deleteMany({});
  await GameTicketGrant.deleteMany({});
  await GenTaskCharge.deleteMany({});
  await TokenLedger.deleteMany({});
  savedEnv = {};
  for (const k of ENV_KEYS) {
    savedEnv[k] = process.env[k];
    delete process.env[k];
  }
  // 券那一发要走真的出片路由：方舟配着（假 key，fetch 被换成间谍）
  process.env.ARK_API_KEY = "ark-test-not-real";
  calls = [];
  fetchSpy = jest.spyOn(global, "fetch").mockImplementation(async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, method: init.method || "GET", body: init.body });
    if (u.startsWith(ARK)) return resp(200, { id: "cgt-duel-task-1" });
    throw new Error(`测试里没有为这个地址准备回应：${u}`);
  });
});

/** 券的发放入口在 gameTicketGrant 集合上（本套只关心"扣了几张"，清表就够） */

afterEach(() => {
  fetchSpy.mockRestore();
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});

// ─────────────────────────────────────────────────────────────────────
describe("卡组合法性：8 个 BAD_DECK 原因码（与 App duelReasons 对齐）", () => {
  /** 每个码一条：duel4 进队带坏卡组 → 400 BAD_DECK + 对应的 reason */
  const cases = [
    ["empty-deck", null, {}],
    ["count-too-few", () => deckOf({ count: 39 }), { need: 40, actual: 39 }],
    ["count-too-many", () => deckOf({ count: 51 }), { need: 50, actual: 51 }],
    [
      "duplicate-card",
      () => {
        const d = deckOf();
        d.cardIds.push(d.cardIds[0]);
        return d;
      },
      { actual: 1 },
    ],
    [
      "unknown-card",
      () => {
        const d = deckOf();
        d.cards = d.cards.filter((card) => card.id !== d.cardIds[5]);
        return d;
      },
      { actual: 1 },
    ],
    [
      "unsupported-kind",
      () => {
        const d = deckOf();
        const last = d.cards[d.cards.length - 1];
        d.cards[d.cards.length - 1] = { id: last.id, type: "background" };
        return d;
      },
      { actual: 1 },
    ],
    ["characters-too-few", () => deckOf({ characters: 2 }), { need: 3, actual: 2 }],
    ["scenes-too-few", () => deckOf({ scenes: 0 }), { need: 1, actual: 0 }],
  ];

  for (const [reason, makeDeck, extra] of cases) {
    test(`duel4 进队：${reason} → 400 BAD_DECK（不静默收下，也不留排队行）`, async () => {
      const u = await registerUser(`deck-${reason}`);
      const res = await enqueue(u, "duel4", makeDeck ? makeDeck() : undefined);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ ok: false, code: "BAD_DECK", reason, ...extra });
      // ★ 反例：坏卡组不能悄悄排上队（否则开局才炸，整桌人都被卡住）
      expect(await GameQueue.countDocuments({ userId: u.id })).toBe(0);
    });
  }

  test("hash 与卡 id 清单对不上 → unknown-card（这一发送的卡组与它声称的不是同一套）", async () => {
    const u = await registerUser("deck-hash");
    const deck = deckOf();
    deck.hash = "deadbeef";
    const res = await enqueue(u, "duel4", deck);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "BAD_DECK", reason: "unknown-card" });
  });

  test("只报元数据（{id,name,cardCount,hash}）也收：判得了张数、判不了人物/场景", async () => {
    const u = await registerUser("deck-meta");
    const res = await enqueue(u, "duel4", { id: "deck-meta", name: "只报总数", cardCount: 40 }).expect(200);
    expect(res.body.status).toBe("waiting");
    const row = await GameQueue.findOne({ userId: u.id }).lean();
    expect(row.deck).toMatchObject({ id: "deck-meta", cardCount: 40 });
    expect(row.deck.counts).toBeNull(); // 卡种未知 → 人物 / 场景那两条不判（不装样子）
  });

  test("合法卡组照常进队；**经典 match4 不带卡组**也照常进队（老客户端一个字段都不用改）", async () => {
    const duel = await registerUser("deck-ok");
    expect((await enqueue(duel, "duel4", deckOf()).expect(200)).body.status).toBe("waiting");
    const classic = await registerUser("deck-none");
    expect((await enqueue(classic, "match4").expect(200)).body.status).toBe("waiting");
    // 服务端把卡组按**自己算出来的**数落库：客户端说 42、清单里只有 3 人物 + 1 场景 + 38 道具
    const row = await GameQueue.findOne({ userId: duel.id }).lean();
    expect(row.deck).toMatchObject({ cardCount: 42, counts: { character: 3, scene: 1, prop: 38 } });
    expect(row.deck.cardIds).toBeUndefined(); // 卡 id 清单不落库、不外泄
  });

  test("★ 经典模式 / 经典房**忽略** `deck`：一份不合法的卡组不会把老玩法挡在门外", async () => {
    // 客户端很可能「手上选着一套卡组」就顺手塞进每一发请求（这套只有 3 张，duel 里是 count-too-few）
    const bad = { id: "tiny", name: "三张牌", cardCount: 3 };
    const q = await registerUser("classic-deck");
    expect((await enqueue(q, "match4", bad).expect(200)).body.status).toBe("waiting");
    const host = await registerUser("classic-deck-host");
    const guest = await registerUser("classic-deck-guest");
    const created = await create(host, { mode: "custom", seats: 2, deck: bad }).expect(201);
    const code = created.body.room.code;
    expect(created.body.room.rules).toBe("classic");
    expect(created.body.room.members[0].deck).toBeNull();
    await join(guest, code, bad).expect(200);
    await ready(guest, code, true, bad).expect(200);
    const snap = await snapshot(host, code).expect(200);
    expect(snap.body.room.members.every((m) => m.deck === null)).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────
describe("队列与房间：duel4 / duel8 复用同一套骨架、与经典分池", () => {
  test("duel4 撮合：4 个人进同一间房，rules=duel / maxRounds=6 / segmentSeconds=10 / 每人 deck 回显", async () => {
    const room = await matchedDuelRoom(4);
    const snap = await snapshot(room.host, room.code).expect(200);
    expect(snap.body.room).toMatchObject({
      mode: "duel4",
      rules: "duel",
      maxRounds: 6,
      segmentSeconds: 10,
      seats: 4,
      requiredPlayers: 4,
      memberCount: 4,
      currentRound: null,
      roundsPlayed: 0,
    });
    expect(snap.body.room.members).toHaveLength(4);
    for (const member of snap.body.room.members) {
      // 每个成员身上都是**自己进队时那一份**卡组（撮合时从队列行搬过来的）
      expect(member.deck).toMatchObject({ id: `deck-${member.userId}`, cardCount: 42 });
      expect(member.deck.counts).toEqual({ character: 3, scene: 1, prop: 38 });
      // ★ duel 没有 HP：快照报 null（报 100 的话 HUD 会画出一条永远不动的血条）
      expect(member.hp).toBeNull();
    }
  });

  test("duel8 也是 8 座 8 人；两种池子互不影响（duel4 的三个人撮不出 duel8 的房）", async () => {
    const four = [];
    for (let i = 0; i < 4; i += 1) four.push(await registerUser(`d4-${i}`));
    const eight = [];
    for (let i = 0; i < 8; i += 1) eight.push(await registerUser(`d8-${i}`));
    let code4 = null;
    for (const u of four) {
      const res = await enqueue(u, "duel4", deckOf({ id: `d4-${u.id}` })).expect(200);
      if (res.body.status === "matched") code4 = res.body.code;
    }
    expect(code4).toBeTruthy();
    // 8 人池在第 4 个人进队时还不该成局
    for (let i = 0; i < 7; i += 1) {
      const res = await enqueue(eight[i], "duel8", deckOf({ id: `d8-${eight[i].id}` })).expect(200);
      expect(res.body.status).toBe("waiting");
    }
    const last = await enqueue(eight[7], "duel8", deckOf({ id: `d8-${eight[7].id}` })).expect(200);
    expect(last.body.status).toBe("matched");
    expect(last.body.code).not.toBe(code4);
    const room = await GameRoom.findOne({ code: last.body.code }).lean();
    expect(room).toMatchObject({ mode: "duel8", rules: "duel", seats: 8 });
    expect(room.members).toHaveLength(8);
  });

  test("★ 老客户端不能拿 match4 代跑：duel4 与 match4 是**两个池子**，互不撮合", async () => {
    const duelUsers = [];
    for (let i = 0; i < 2; i += 1) duelUsers.push(await registerUser(`mix-duel-${i}`));
    const classicUsers = [];
    for (let i = 0; i < 2; i += 1) classicUsers.push(await registerUser(`mix-cls-${i}`));
    for (const u of duelUsers) expect((await enqueue(u, "duel4", deckOf({ id: `m-${u.id}` })).expect(200)).body.status).toBe("waiting");
    for (const u of classicUsers) expect((await enqueue(u, "match4").expect(200)).body.status).toBe("waiting");
    // 各 2 个人，两边都不该成局（4 人池要 4 个人）
    const st = await queueState(duelUsers[0]).expect(200);
    expect(st.body.pools).toMatchObject({
      match4: { queued: 2, need: 4 },
      duel4: { queued: 2, need: 4 },
      duel8: { queued: 0, need: 8 },
    });
    expect(await GameRoom.countDocuments({})).toBe(0);
  });

  test("POST /rooms 建 duel4 房：不带卡组 → 400 BAD_DECK；带了 → rules=duel 且房主 deck 回显", async () => {
    const u = await registerUser("create-duel");
    const bad = await create(u, { mode: "duel4" });
    expect(bad.status).toBe(400);
    expect(bad.body).toMatchObject({ code: "BAD_DECK", reason: "empty-deck" });
    const deck = deckOf({ id: "host-deck" });
    const ok = await create(u, { mode: "duel4", deck }).expect(201);
    expect(ok.body.room).toMatchObject({ mode: "duel4", rules: "duel", maxRounds: 6 });
    expect(ok.body.room.members[0].deck).toMatchObject({ id: "host-deck", cardCount: 42 });
  });

  test("duel 房进房必须带卡组；卡组进房后**冻住**（换一套 → 409 DECK_LOCKED）", async () => {
    const host = await registerUser("freeze-host");
    const guest = await registerUser("freeze-guest");
    const created = await create(host, { mode: "duel4", deck: deckOf({ id: "host-deck" }) }).expect(201);
    const code = created.body.room.code;
    const noDeck = await join(guest, code);
    expect(noDeck.status).toBe(400);
    expect(noDeck.body).toMatchObject({ code: "BAD_DECK", reason: "empty-deck" });
    const deck = deckOf({ id: "guest-deck" });
    await join(guest, code, deck).expect(200);
    // 同一套（同 id + 同 hash）准备好了照常
    await ready(guest, code, true, deck).expect(200);
    // 换一套 → 拒绝，并且带房间里那一份（客户端能说清"现在锁的是哪套"）
    const other = deckOf({ id: "guest-deck-2" });
    const locked = await ready(guest, code, true, other);
    expect(locked.status).toBe(409);
    expect(locked.body).toMatchObject({ code: "DECK_LOCKED", deck: { id: "guest-deck" } });
    const snap = await snapshot(host, code).expect(200);
    expect(snap.body.room.members.find((m) => m.userId === guest.id).deck).toMatchObject({ id: "guest-deck" });
  });
});

// ─────────────────────────────────────────────────────────────────────
describe("开局校验：duel 房全员必须有合法卡组", () => {
  test("落库里被人抹掉卡组 → 400 BAD_DECK + reason + playerId（开局前就拦，不让人带着坏卡组开打）", async () => {
    const room = await matchedDuelRoom(4);
    const guest = room.users[2];
    // 模拟"老数据 / 被改过的落库行"：把某一个成员的卡组抹掉
    await GameRoom.updateOne({ code: room.code, "members.userId": guest.id }, { $set: { "members.$.deck": null } });
    const res = await startRoom(room.host, room.code);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "BAD_DECK", reason: "empty-deck", playerId: guest.id });
    // 房间还停在 waiting（开局没成功）
    expect((await GameRoom.findOne({ code: room.code }).lean()).status).toBe("waiting");
  });

  test("全员合法 → 开局成功；经典 custom 房**不带卡组**照样能开（老玩法不受影响）", async () => {
    const duel = await matchedDuelRoom(4);
    const started = await startRoom(duel.host, duel.code).expect(200);
    expect(started.body.room).toMatchObject({ state: "playing", rules: "duel" });
    const classic = await playingClassicRoom(2);
    const snap = await snapshot(classic.host, classic.code).expect(200);
    expect(snap.body.room).toMatchObject({ rules: "classic", maxRounds: null, segmentSeconds: null, state: "playing" });
    expect(snap.body.room.members.every((m) => m.deck === null)).toBe(true);
    expect(snap.body.room.members.map((m) => m.hp)).toEqual([100, 100]);
  });
});

// ─────────────────────────────────────────────────────────────────────
describe("回合引擎：6 段 / 不扣血 / 不淘汰 / 跳过事件", () => {
  test("打满 6 段：每段 settlement 没有 damage/hp/eliminated、phaseScores 逐段累加、第 6 段后 GAME_OVER", async () => {
    const room = await matchedDuelRoom(4);
    await startRoom(room.host, room.code).expect(200);
    await roundsStart(room.host, room.code).expect(200);
    const perRoundTotals = [];
    for (let round = 1; round <= 6; round += 1) {
      const res = await playRound(room, { rolesOf: (i) => (i === 0 ? 3 : 1), itemsOf: () => 2 });
      const settlement = res.body.settlement;
      expect(settlement.phaseScores).toHaveLength(round);
      for (const row of settlement.ranking) {
        // ★ 反例：出现这三格就是"duel 里凭空多出一套经典规则"
        expect(row).not.toHaveProperty("damage");
        expect(row).not.toHaveProperty("hp");
        expect(row).not.toHaveProperty("eliminated");
        expect(row.roles).toBeGreaterThanOrEqual(1);
      }
      for (const entry of settlement.phaseScores[round - 1].entries) {
        expect(entry).not.toHaveProperty("damage");
        expect(entry.seconds).toBe(10); // 每段固定 10 秒（6 段 = 60 秒）
      }
      // 第 1 名（roles 3 的那个人）段分 = 100 + 20*3 + 6*2 + 4*1 + 12*1 = 188
      const top = settlement.phaseScores[round - 1].entries.find((entry) => entry.playerId === room.users[0].id);
      expect(top.total).toBe(188);
      perRoundTotals.push(top.total);
      // 库里血量一格都没被写过（不是"写了 0 但没显示"）
      const doc = await GameRoom.findOne({ code: room.code }).lean();
      expect(doc.members.every((member) => member.hp === 100)).toBe(true);
      // 每段都有人被打吗？没有淘汰这回事：snapshot 里 hp 全是 null
      const cur = await current(room.host, room.code).expect(200);
      expect(cur.body).toMatchObject({ rules: "duel", maxRounds: 6, segmentSeconds: 10 });
      if (round < 6) {
        const nxt = await next(room.host, room.code).expect(200);
        expect(nxt.body.round).toBe(round + 1);
        expect(nxt.body.rules).toBe("duel");
      }
    }
    // 第 6 段之后 next → GAME_OVER（胜者 = 6 段累计最高的人）
    const over = await next(room.host, room.code);
    expect(over.status).toBe(409);
    expect(over.body).toMatchObject({ code: "GAME_OVER", winners: [room.users[0].id] });
    const doc = await GameRoom.findOne({ code: room.code }).lean();
    expect(doc.status).toBe("over");
    expect(doc.rounds).toHaveLength(6); // ★ 不会多出第 7 段
    expect(doc.winners.map(String)).toEqual([room.users[0].id]);
    // 快照里看得见结束 + 胜者
    const snap = await snapshot(room.host, room.code).expect(200);
    expect(snap.body.room).toMatchObject({ state: "over", winners: [room.users[0].id], roundsPlayed: 6 });
    // 历史：6 段账本、每人 hp 报 null、每人带着自己那份卡组
    const hist = await history(room.host, room.code).expect(200);
    expect(hist.body.room).toMatchObject({ rules: "duel", maxRounds: 6 });
    expect(hist.body.rounds).toHaveLength(6);
    expect(hist.body.summary.perPlayer.map((p) => p.hp)).toEqual([null, null, null, null]);
    expect(hist.body.summary.perPlayer.map((p) => p.deck.cardCount)).toEqual([42, 42, 42, 42]);
    expect(perRoundTotals).toEqual([188, 188, 188, 188, 188, 188]);
  });

  test("★ 跳过事件回合：duel 房在第 2/4/6 段结算后 GET events → 404 NO_EVENT（经典房同一时刻有题）", async () => {
    const room = await matchedDuelRoom(4);
    await startRoom(room.host, room.code).expect(200);
    await roundsStart(room.host, room.code).expect(200);
    await playRound(room);
    await next(room.host, room.code).expect(200);
    // 第 2 段
    await playRound(room);
    const duelEvent = await events(room.host, room.code);
    expect(duelEvent.status).toBe(404);
    expect(duelEvent.body).toMatchObject({ code: "NO_EVENT", reason: "duel", eventRounds: [] });

    // 对照组：经典房打完第 2 段 → 有题（并且没有金币的 duel 房不能走到这里）
    const classic = await playingClassicRoom(2);
    await roundsStart(classic.host, classic.code).expect(200);
    await playRound(classic, { rolesOf: () => 1, itemsOf: () => 1 });
    await next(classic.host, classic.code).expect(200);
    await playRound(classic, { rolesOf: () => 1, itemsOf: () => 1 });
    const classicEvent = await events(classic.host, classic.code);
    expect(classicEvent.status).toBe(200);
    expect(classicEvent.body.round).toBe(2);
    expect(Array.isArray(classicEvent.body.options)).toBe(true);
  });

  test("★ 老经典局完全不受影响：照旧扣血 / 照旧回 damage-hp-eliminated / 照旧有事件字段", async () => {
    const classic = await playingClassicRoom(2);
    await roundsStart(classic.host, classic.code).expect(200);
    const res = await playRound(classic, { rolesOf: () => 1, itemsOf: () => 1 });
    const settlement = res.body.settlement;
    expect(settlement.phaseScores).toHaveLength(1);
    // 2 人局：第一名扣 5、最后一名扣 10（config/gameRound.damageForRank 的缩放，与 App 同式）
    const damages = settlement.ranking.map((row) => row.damage).sort((a, b) => a - b);
    expect(damages).toEqual([5, 10]);
    expect(settlement.ranking.every((row) => row.eliminated === false)).toBe(true);
    const doc = await GameRoom.findOne({ code: classic.code }).lean();
    expect(doc.rules).toBe("classic");
    expect(doc.members.map((member) => member.hp).sort((a, b) => a - b)).toEqual([90, 95]);
    // 经典房的快照照旧给 hp / 没有 duel 的那两格
    const snap = await snapshot(classic.host, classic.code).expect(200);
    expect(snap.body.room.members.map((m) => m.hp).sort((a, b) => a - b)).toEqual([90, 95]);
    expect(snap.body.room.members.every((m) => m.deck === null)).toBe(true);
    expect(snap.body.room.maxRounds).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────
describe("断线重连：roomCode + playerId + round 能把当前这一段原样重发", () => {
  test("房间快照给 currentRound / roundsPlayed，回合快照给 round / phase / 我的 deck（两次读完全一样）", async () => {
    const room = await matchedDuelRoom(4);
    await startRoom(room.host, room.code).expect(200);
    await roundsStart(room.host, room.code).expect(200);
    await playRound(room);
    await next(room.host, room.code).expect(200);

    // —— 模拟断线：客户端手里只剩 roomCode + playerId ——
    const snap = await snapshot(room.users[1], room.code).expect(200);
    expect(snap.body.room).toMatchObject({ currentRound: { round: 2, phase: "creating" }, roundsPlayed: 2, rules: "duel" });
    const mine = snap.body.room.members.find((m) => m.userId === room.users[1].id);
    expect(mine.deck).toMatchObject({ id: `deck-${room.users[1].id}`, cardCount: 42 });

    // 回合快照把「第几段 + 哪个阶段 + 我这一局用的卡组」一次给全（App 用 roomCode+playerId+round 重抽）
    const first = await current(room.users[1], room.code).expect(200);
    expect(first.body).toMatchObject({ round: 2, phase: "creating", rules: "duel", maxRounds: 6, segmentSeconds: 10 });
    expect(first.body.deck).toMatchObject({ id: `deck-${room.users[1].id}`, cardCount: 42 });
    // ★ 重连两次拿到的必须是同一份（卡组冻住 = 同一副牌）
    const again = await current(room.users[1], room.code).expect(200);
    expect(again.body).toMatchObject({ round: first.body.round, phase: first.body.phase, deck: first.body.deck });
    // 观众（非成员）读回合快照拿不到别人的卡组
    const watcher = await registerUser("duel-watch");
    await request(app).post(`/api/game/rooms/${room.code}/spectate`).set(watcher.auth).send({}).expect(200);
    const asSpectator = await current(watcher, room.code).expect(200);
    expect(asSpectator.body.deck).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────
describe("券：与经典**同一套**（不另开「对对碰券」）", () => {
  test("duel 局里带券出片：券 6→5、token 一分不动、账记 currency:ticket（与经典同一条路）", async () => {
    const room = await matchedDuelRoom(4);
    await startRoom(room.host, room.code).expect(200);
    const player = room.users[0];
    // 给钱包摆一点余额，用来证明"带券那一发一个 token 都没扣"
    await wallet.getWallet(player.id);
    const before = await wallet.getWallet(player.id);
    const res = await request(app)
      .post("/api/ark/contents/generations/tasks")
      .set(player.auth)
      .set("X-Game-Ticket", "1")
      .send({ model: MINI, resolution: "480p", duration: 5, ratio: "9:16", content: [{ type: "text", text: "海边，女孩回头一笑" }] })
      .expect(200);
    expect(res.body).toMatchObject({ id: "cgt-duel-task-1" });
    const after = await wallet.getWallet(player.id);
    expect(after.plan + after.addon).toBe(before.plan + before.addon);
    expect(await TokenLedger.countDocuments({ user: player.id, reason: "ark_spend" })).toBe(0);
    expect((await gameTicket.balance(player.id)).left).toBe(5);
    expect(await GenTaskCharge.findOne({ provider: "ark", taskId: "cgt-duel-task-1" }).lean()).toMatchObject({
      charged: 1,
      currency: "ticket",
    });
    // ★ 没有"对对碰券"这种东西：券的价目表与按月额度只有经典那一份
    expect(gameTicket.MONTHLY_TICKETS).toBe(6);
    expect(gameTicket.TICKETS_PER_GENERATION).toBe(1);
    const ticketConfig = require("../src/config/gameTicket");
    expect(Object.keys(ticketConfig).filter((key) => /duel/i.test(key))).toEqual([]);
  });
});

// ─────────────────────────────────────────────────────────────────────
describe("能力位与急停", () => {
  test("/api/ark/health：gameDuel true + gameRoomModes 带上 duel4/duel8", async () => {
    const h = await request(app).get("/api/ark/health").expect(200);
    expect(h.body).toMatchObject({
      gameDuel: true,
      gameRooms: true,
      gameRounds: true,
      gameRoomModes: ["match4", "match8", "duel4", "duel8", "custom"],
    });
  });

  test("GAME_DUEL=off：能力位 false、模式不列、新开一局 503 GAME_DUEL_OFF —— **存量 duel 局照旧能读**", async () => {
    const room = await matchedDuelRoom(4);
    const before = await snapshot(room.host, room.code).expect(200);
    expect(before.body.room.rules).toBe("duel");
    process.env.GAME_DUEL = "off";
    const h = await request(app).get("/api/ark/health").expect(200);
    expect(h.body).toMatchObject({ gameDuel: false, gameRoomModes: ["match4", "match8", "custom"] });
    // 新开一局：排队与建房都 503（不是 400 BAD_MODE —— 模式是有的，只是急停）
    const fresh = await registerUser("duel-off");
    const q = await enqueue(fresh, "duel4", deckOf({ id: "off" }));
    expect(q.status).toBe(503);
    expect(q.body).toMatchObject({ code: "GAME_DUEL_OFF" });
    const c = await create(fresh, { mode: "duel4", deck: deckOf({ id: "off2" }) });
    expect(c.status).toBe(503);
    expect(c.body).toMatchObject({ code: "GAME_DUEL_OFF" });
    // 存量局：读快照 / 开局 / 交片都还在
    expect((await snapshot(room.host, room.code).expect(200)).body.room.rules).toBe("duel");
    await startRoom(room.host, room.code).expect(200);
    await roundsStart(room.host, room.code).expect(200);
    await submit(room.users[0], room.code, { prompt: "急停也照常交片", placeholder: true }).expect(200);
    // 经典模式完全不受影响
    const classic = await registerUser("classic-off");
    expect((await enqueue(classic, "match4").expect(200)).body.status).toBe("waiting");
  });
});
