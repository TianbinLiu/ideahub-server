// tests/gameDuelSeatTable.spec.js
// 「创意对对碰」的**段内桌面快照**（`seatTable`，2026-11-29）—— 重连恢复摆到一半的牌桌用。
//
// 契约正本在 App 仓 `src/studio/game/duel/tableSnapshot.ts` 的 `DuelSeatSnapshot`
// （`{ round, roles:(string|null)[4], scene:string|null, items:[{roleCardId,itemCardId}] }`，
// 四个字段**都必有**、空位用 `null`；`hand` / `trash` 是 App 本机事实，服务端不存）。
// 服务端这一节只写「形状 + 段号 + 只给本人」三件事，规则见 config/gameDuel.parseSeatTable。
//
// 覆盖（每条都带反例，因为错了都**零症状**：重连只是摆出一张空桌 / 一张上一段的桌）：
//   · 写入 → 回包 / `rounds/current` / 房间快照三处读回一致，`null` 槽位落库后仍是 `null`；
//   · 交片体里的 `seatTable` 与交片同一次写入；不带的那一发不碰库里那一份；
//   · 段号不符：PUT 与交片两条路都 409 STALE_TABLE，**整发拒**（交片也不落库）；
//   · 翻段之后旧桌面读回 `null`（200，不是报错）；新段写入照常；
//   · 只给本人：其他成员 / 观众 / 路人读房间与回合快照都是 `null`，本人仍是自己那一份；
//   · 经典房**完全不出现这个键**：PUT 409 NOT_DUEL、交片里的 `seatTable` 整份忽略（坏形状也不 400）；
//   · `null` 合法清空（PUT 与交片两条路）；坏形状一律 400 BAD_SEAT_TABLE + `reason`，库里不动；
//   · 落库的卡组指纹与成员当前卡组对不上 → 读回 `null`（App 降级，不报错）。
//
// ★ 不联网、不花钱：只用 MongoMemoryServer + supertest。
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const request = require("supertest");
// 纯配置模块（不连库）：`describe` 那一批坏形状用例要在收集阶段就取到上限常数
const gameDuel = require("../src/config/gameDuel");

let mongod;
let app;
let GameRoom;

const ENV_KEYS = ["GAME_ROUNDS", "GAME_ROOMS", "GAME_DUEL"];
let savedEnv;

let seq = 0;
async function registerUser(tag) {
  seq += 1;
  const name = `st_${tag}_${seq}_${Date.now().toString(36)}`.slice(0, 32);
  const res = await request(app)
    .post("/api/auth/register")
    .send({ username: name, email: `${name}@test.local`, password: "secret123" })
    .expect(201);
  return { id: res.body.user._id, username: name, auth: { Authorization: `Bearer ${res.body.token}` } };
}

// ── HTTP 小工具（与 tests/gameDuel.spec.js 同一套写法）────────────────────────────
const create = (u, body) => request(app).post("/api/game/rooms").set(u.auth).send(body);
const join = (u, code, deck) => request(app).post("/api/game/rooms/join").set(u.auth).send({ code, deck });
const ready = (u, code) => request(app).post(`/api/game/rooms/${code}/ready`).set(u.auth).send({ ready: true });
const startRoom = (u, code) => request(app).post(`/api/game/rooms/${code}/start`).set(u.auth).send({});
const snapshot = (u, code) => request(app).get(`/api/game/rooms/${code}`).set(u.auth);
const spectate = (u, code) => request(app).post(`/api/game/rooms/${code}/spectate`).set(u.auth).send({});
const roundsStart = (u, code) => request(app).post(`/api/game/rooms/${code}/rounds/start`).set(u.auth).send({});
const submit = (u, code, body) => request(app).post(`/api/game/rooms/${code}/rounds/entries`).set(u.auth).send(body);
const current = (u, code) => request(app).get(`/api/game/rooms/${code}/rounds/current`).set(u.auth);
const putSeat = (u, code, seatTable) =>
  request(app).put(`/api/game/rooms/${code}/rounds/seat-table`).set(u.auth).send({ seatTable });
const phase = (u, code, value) => request(app).post(`/api/game/rooms/${code}/rounds/phase`).set(u.auth).send({ phase: value });
const like = (u, code, targetUserId) =>
  request(app).post(`/api/game/rooms/${code}/rounds/like`).set(u.auth).send({ targetUserId });
const vote = (u, code, targetUserId) =>
  request(app).post(`/api/game/rooms/${code}/rounds/vote`).set(u.auth).send({ targetUserId });
const settle = (u, code) => request(app).post(`/api/game/rooms/${code}/rounds/settle`).set(u.auth).send({});
const next = (u, code) => request(app).post(`/api/game/rooms/${code}/rounds/next`).set(u.auth).send({});

/** 造一份合法卡组（形状与 tests/gameDuel.spec.js 的 deckOf 一致：42 张 = 3 人物 + 1 场景 + 38 道具） */
function deckOf({ id = "deck-a", name = "夜航四人组", count = 42, characters = 3, scenes = 1 } = {}) {
  const cards = [];
  let i = 0;
  for (let n = 0; n < characters; n += 1) cards.push({ id: `${id}-c${i++}`, type: "character" });
  for (let n = 0; n < scenes; n += 1) cards.push({ id: `${id}-c${i++}`, type: "scene" });
  while (cards.length < count) cards.push({ id: `${id}-c${i++}`, type: "prop" });
  const cardIds = cards.map((card) => card.id);
  return { id, name, cardCount: cardIds.length, hash: gameDuel.deckHashOf(cardIds), cardIds, cards };
}

/** 造一间 n 人的 duel 房并开局（duel4 固定 4 座，n 只能是 4）；房间还没开回合 */
async function duelRoom() {
  const users = [];
  for (let i = 0; i < 4; i += 1) users.push(await registerUser(`d${i}`));
  const created = await create(users[0], { mode: "duel4", deck: deckOf({ id: `deck-${users[0].id}` }) }).expect(201);
  const code = created.body.room.code;
  for (let i = 1; i < 4; i += 1) {
    await join(users[i], code, deckOf({ id: `deck-${users[i].id}` })).expect(200);
    await ready(users[i], code).expect(200);
  }
  await startRoom(users[0], code).expect(200);
  return { code, users, host: users[0] };
}

/** 造一间经典 custom 房并开局（对照组：老玩法一个字段都不许变） */
async function classicRoom(n = 2) {
  const users = [];
  for (let i = 0; i < n; i += 1) users.push(await registerUser(`c${i}`));
  const created = await create(users[0], { mode: "custom", seats: n }).expect(201);
  const code = created.body.room.code;
  for (let i = 1; i < n; i += 1) {
    await join(users[i], code).expect(200);
    await ready(users[i], code).expect(200);
  }
  await startRoom(users[0], code).expect(200);
  return { code, users, host: users[0] };
}

/** 打完当前这一回合（1..N 段都行：全员交片 → 展映 → 互赞 → 投票 → 结算）；回合必须已经开好 */
async function finishRound(room) {
  const { code, users, host } = room;
  for (let i = 0; i < users.length; i += 1) {
    await submit(users[i], code, {
      prompt: `第 ${i + 1} 个人的片子`,
      cardNames: ["人物卡", "道具卡"],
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

/**
 * 契约里那段原文（App `DuelSeatSnapshot` 的四个字段）——
 * 用 lead 给的那一份：角色 4 位（首尾两位有卡、中间空着）、场景 1、道具挂在一号位。
 */
const TABLE = Object.freeze({
  roles: ["ch-2", "ch-0", null, null],
  scene: "sc-0",
  items: [{ roleCardId: "ch-2", itemCardId: "pr-25" }],
});
const tableOf = (round) => ({ round, roles: TABLE.roles.slice(), scene: TABLE.scene, items: TABLE.items.map((e) => ({ ...e })) });

/** 只看**对外**的四个字段（快照里不该出现卡组指纹这类内部字段） */
const viewOf = (seatTable) => ({
  round: seatTable.round,
  roles: seatTable.roles,
  scene: seatTable.scene,
  items: seatTable.items,
});

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongod.getUri();
  process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
  const { connectDB } = require("../src/config/db");
  await connectDB();
  app = require("../src/app");
  GameRoom = require("../src/models/GameRoom");
  await GameRoom.createIndexes();
}, 120000);

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(async () => {
  await GameRoom.deleteMany({});
  savedEnv = {};
  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

// ─────────────────────────────────────────────────────────────────────
describe("写入 → 读回：回包 / 回合快照 / 房间快照三处同一份", () => {
  test("PUT 写入 round 1 → 三处都是约定的四字段；null 槽位保持 null、不下发卡组指纹", async () => {
    const { code, host } = await duelRoom();
    await roundsStart(host, code).expect(200);
    const table = tableOf(1);

    const put = await putSeat(host, code, table).expect(200);
    expect(put.body.ok).toBe(true);
    expect(put.body.round).toBe(1);
    expect(put.body.seatTable).toEqual(table);
    // 对外形状**只有** App 那四个字段（deckId / deckHash 是服务端内部指纹）
    expect(Object.keys(put.body.seatTable).sort()).toEqual(["items", "roles", "round", "scene"]);

    const roundSnap = await current(host, code).expect(200);
    expect(roundSnap.body.round).toBe(1);
    expect(roundSnap.body.seatTable).toEqual(table);

    const roomSnap = await snapshot(host, code).expect(200);
    expect(roomSnap.body.room.seatTable).toEqual(table);

    // 落库形状：`roles` 的 null 槽位不能被 Mongoose 吞成空串 / 字符串 "null"
    const stored = await GameRoom.findOne({ code }).lean();
    const member = stored.members.find((m) => String(m.userId) === host.id);
    expect(member.seatTable.round).toBe(1);
    expect(member.seatTable.roles).toEqual(table.roles);
    expect(member.seatTable.scene).toBe(table.scene);
    expect(member.seatTable.items).toEqual(table.items);
    expect(member.seatTable.deckId).toBeTruthy();
    expect(member.seatTable.deckHash).toBeTruthy();
  });

  test("交片体里的 seatTable 与交片同一次写入；不带 seatTable 的重交不碰库里那一份", async () => {
    const { code, host } = await duelRoom();
    await roundsStart(host, code).expect(200);
    const table = tableOf(1);

    const first = await submit(host, code, { prompt: "第一版", cardNames: ["人物卡"], seatTable: table }).expect(200);
    expect(first.body.seatTable).toEqual(table);
    expect(first.body.entries).toHaveLength(1);

    // 重交（不带 seatTable）= 只换交片，桌面原样留着（`undefined` 与 `null` 是两件事）
    const second = await submit(host, code, { prompt: "第二版", cardNames: ["人物卡"] }).expect(200);
    expect(second.body.seatTable).toEqual(table);
    expect(second.body.entries).toHaveLength(1);
    expect(second.body.entries[0].prompt).toBe("第二版");
  });
});

// ─────────────────────────────────────────────────────────────────────
describe("段号校验：旧段的桌面盖不到新段头上", () => {
  test("当前 round 1，写 round 2 → 409 STALE_TABLE，库里那一份不动", async () => {
    const { code, host } = await duelRoom();
    await roundsStart(host, code).expect(200);
    const table = tableOf(1);
    await putSeat(host, code, table).expect(200);

    const stale = await putSeat(host, code, tableOf(2)).expect(409);
    expect(stale.body.code).toBe("STALE_TABLE");
    expect(stale.body.round).toBe(1);
    expect(stale.body.received).toBe(2);

    const after = await current(host, code).expect(200);
    expect(after.body.seatTable).toEqual(table);
  });

  test("交片体带旧段号 → 409 STALE_TABLE，整发拒（这一条交片也不落库）", async () => {
    const { code, host } = await duelRoom();
    await roundsStart(host, code).expect(200);

    const stale = await submit(host, code, { prompt: "第 2 段才该交的", seatTable: tableOf(2) }).expect(409);
    expect(stale.body.code).toBe("STALE_TABLE");
    expect(stale.body.round).toBe(1);
    expect(stale.body.received).toBe(2);

    const after = await current(host, code).expect(200);
    expect(after.body.entries).toHaveLength(0);
  });

  test("翻段之后旧桌面读回 null（200，不报错）；新段写入照常，旧段再也写不进去", async () => {
    const { code, users, host } = await duelRoom();
    await roundsStart(host, code).expect(200);
    const round1 = tableOf(1);
    await putSeat(users[1], code, round1).expect(200);

    await finishRound({ code, users, host });
    await next(host, code).expect(200);

    const round2View = await current(host, code).expect(200);
    expect(round2View.body.round).toBe(2);
    // 第 1 段那张桌还在库里（round = 1），但读的时候按当前段作废 —— 回 null 让 App 降级
    expect(round2View.body.seatTable).toBeNull();
    const roomSnap = await snapshot(host, code).expect(200);
    expect(roomSnap.body.room.seatTable).toBeNull();

    const round2 = tableOf(2);
    const put = await putSeat(host, code, round2).expect(200);
    expect(put.body.seatTable).toEqual(round2);
    expect((await current(host, code).expect(200)).body.seatTable).toEqual(round2);

    const stale = await putSeat(host, code, round1).expect(409);
    expect(stale.body.code).toBe("STALE_TABLE");
    expect((await current(host, code).expect(200)).body.seatTable).toEqual(round2);
  });
});

// ─────────────────────────────────────────────────────────────────────
describe("只给本人读：其他成员 / 观众 / 路人都读不到", () => {
  test("房主写入 → 本人读得到；其他成员、观众、路人的快照都是 null", async () => {
    const { code, users, host } = await duelRoom();
    await roundsStart(host, code).expect(200);
    const table = tableOf(1);
    await putSeat(host, code, table).expect(200);

    // 同屋其他成员
    const asOther = await current(users[1], code).expect(200);
    expect(asOther.body.seatTable).toBeNull();
    const otherRoom = await snapshot(users[1], code).expect(200);
    expect(otherRoom.body.room.seatTable).toBeNull();

    // 观众（不进 members）
    const watcher = await registerUser("watch");
    await spectate(watcher, code).expect(200);
    const asWatcher = await current(watcher, code).expect(200);
    expect(asWatcher.body.seatTable).toBeNull();
    const watcherRoom = await snapshot(watcher, code).expect(200);
    expect(watcherRoom.body.room.seatTable).toBeNull();
    // 观众连写都写不进来（观众闸在「经典房 / 段号」之前）
    const denied = await putSeat(watcher, code, tableOf(1)).expect(403);
    expect(denied.body.code).toBe("SPECTATOR_NOT_ALLOWED");

    // 路人（不在房里、也不是观众）读房间快照照样拿不到
    const outsider = await registerUser("out");
    const outsiderRoom = await snapshot(outsider, code).expect(200);
    expect(outsiderRoom.body.room.seatTable).toBeNull();

    // 本人那一份没被别人读丢
    expect((await current(host, code).expect(200)).body.seatTable).toEqual(table);
  });

  test("两个成员各写各的 → 各读各的（不是同一格被覆盖）", async () => {
    const { code, users, host } = await duelRoom();
    await roundsStart(host, code).expect(200);
    const a = tableOf(1);
    const b = { round: 1, roles: [null, "ch-9", null, null], scene: null, items: [] };
    await putSeat(users[0], code, a).expect(200);
    await putSeat(users[2], code, b).expect(200);

    expect((await current(users[0], code).expect(200)).body.seatTable).toEqual(a);
    expect((await current(users[2], code).expect(200)).body.seatTable).toEqual(b);
    expect((await current(users[1], code).expect(200)).body.seatTable).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────
describe("经典房：完全不写不读（新字段不该让老玩法多一个键）", () => {
  test("房间 / 回合快照都没有 seatTable 这个键；PUT → 409 NOT_DUEL", async () => {
    const { code, host } = await classicRoom(2);
    await roundsStart(host, code).expect(200);

    const room = await snapshot(host, code).expect(200);
    expect("seatTable" in room.body.room).toBe(false);
    const round = await current(host, code).expect(200);
    expect("seatTable" in round.body).toBe(false);

    const denied = await putSeat(host, code, tableOf(1)).expect(409);
    expect(denied.body.code).toBe("NOT_DUEL");
    expect(denied.body.rules).toBe("classic");

    const stored = await GameRoom.findOne({ code }).lean();
    expect(stored.members.every((m) => m.seatTable === null || m.seatTable === undefined)).toBe(true);
  });

  test("经典房交片体里带 seatTable（哪怕形状是坏的）→ 整份忽略，照常交片", async () => {
    const { code, users, host } = await classicRoom(2);
    await roundsStart(host, code).expect(200);

    // 合法的一份：不落库、回包也没有这个键
    const ok = await submit(host, code, { prompt: "经典片", seatTable: tableOf(1) }).expect(200);
    expect("seatTable" in ok.body).toBe(false);
    expect(ok.body.entries).toHaveLength(1);
    // 坏的一份：经典房不认这个字段，不该把老玩法挡成 400
    const bad = await submit(users[1], code, { prompt: "也交", seatTable: { garbage: true } }).expect(200);
    expect("seatTable" in bad.body).toBe(false);

    const stored = await GameRoom.findOne({ code }).lean();
    expect(stored.members.every((m) => m.seatTable === null || m.seatTable === undefined)).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────
describe("null = 清空（段末清台之后重连应当看到一张空桌）", () => {
  test("先写一张桌，再 PUT null → 回包与读回都是 null；交片体里的 null 同样清空", async () => {
    const { code, host } = await duelRoom();
    await roundsStart(host, code).expect(200);
    await putSeat(host, code, tableOf(1)).expect(200);

    const cleared = await putSeat(host, code, null).expect(200);
    expect(cleared.body.seatTable).toBeNull();
    expect((await current(host, code).expect(200)).body.seatTable).toBeNull();

    // 交片那一发也能清空（App 段末清台与交片的时序就是这样）
    await putSeat(host, code, tableOf(1)).expect(200);
    const submitted = await submit(host, code, { prompt: "交片顺便清台", seatTable: null }).expect(200);
    expect(submitted.body.seatTable).toBeNull();
    expect((await current(host, code).expect(200)).body.seatTable).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────
describe("坏形状：400 BAD_SEAT_TABLE + reason，库里那一份不动", () => {
  const base = tableOf(1);
  const cases = [
    ["不是对象", "table"],
    ["是数组", []],
    ["缺 round", { roles: base.roles, scene: base.scene, items: base.items }],
    ["round 是 0", { ...base, round: 0 }],
    ["round 是小数", { ...base, round: 1.5 }],
    ["round 是字符串", { ...base, round: "1" }],
    ["roles 少一格", { ...base, roles: ["ch-2", "ch-0", null] }],
    ["roles 多一格", { ...base, roles: ["ch-2", "ch-0", null, null, null] }],
    ["roles 不是数组", { ...base, roles: "ch-2" }],
    ["roles 里是数字", { ...base, roles: [1, null, null, null] }],
    ["roles 里的卡 id 太长", { ...base, roles: ["x".repeat(65), null, null, null] }],
    ["scene 是数字", { ...base, scene: 5 }],
    ["items 不是数组", { ...base, items: "pr-1" }],
    ["items 缺 itemCardId", { ...base, items: [{ roleCardId: "ch-2" }] }],
    [
      "items 超过上限",
      {
        ...base,
        items: Array.from({ length: gameDuel.TABLE_ITEMS_MAX + 1 }, (_, i) => ({ roleCardId: "ch-2", itemCardId: `pr-${i}` })),
      },
    ],
  ];

  test.each(cases)("%s → 400，带 reason，不动库里那一份", async (_label, bad) => {
    const { code, host } = await duelRoom();
    await roundsStart(host, code).expect(200);
    await putSeat(host, code, base).expect(200);

    const res = await putSeat(host, code, bad).expect(400);
    expect(res.body.code).toBe("BAD_SEAT_TABLE");
    expect(typeof res.body.reason).toBe("string");
    expect(res.body.reason.length).toBeGreaterThan(0);
    expect((await current(host, code).expect(200)).body.seatTable).toEqual(base);
  });

  test("交片体里的坏桌面也是 400，整发拒（交片不落库）", async () => {
    const { code, host } = await duelRoom();
    await roundsStart(host, code).expect(200);
    const res = await submit(host, code, { prompt: "带坏桌面", seatTable: { round: 1, roles: [] } }).expect(400);
    expect(res.body.code).toBe("BAD_SEAT_TABLE");
    expect(res.body.reason).toBe("bad-roles");
    expect((await current(host, code).expect(200)).body.entries).toHaveLength(0);
  });
});

// ─────────────────────────────────────────────────────────────────────
describe("卡认不出 / 存量脏数据 → 读回 null（App 降级，不报错）", () => {
  test("落库的卡组指纹与成员当前卡组对不上 → 回合 / 房间快照都回 null，但房间照常可读", async () => {
    const { code, host } = await duelRoom();
    await roundsStart(host, code).expect(200);
    await putSeat(host, code, tableOf(1)).expect(200);

    // 模拟「这一桌是另一副卡组摆的」：卡组指纹漂了（真实路径下卡组冻住不会发生，脏数据 / 老文档可能）
    await GameRoom.updateOne(
      { code, "members.userId": host.id },
      { $set: { "members.$.seatTable.deckHash": "deadbeef" } },
    );

    const round = await current(host, code).expect(200);
    expect(round.body.seatTable).toBeNull();
    const room = await snapshot(host, code).expect(200);
    expect(room.body.room.seatTable).toBeNull();
    // 不是"这间房坏了"：段与阶段照常可读，重连能继续走
    expect(room.body.room.code).toBe(code);
    expect(room.body.room.currentRound).toEqual({ round: 1, phase: "creating" });
  });

  test("存量脏数据（roles 不是 4 格）→ 读回 null，不抛 500", async () => {
    const { code, host } = await duelRoom();
    await roundsStart(host, code).expect(200);
    await putSeat(host, code, tableOf(1)).expect(200);
    await GameRoom.updateOne({ code, "members.userId": host.id }, { $set: { "members.$.seatTable.roles": ["ch-2"] } });

    expect((await current(host, code).expect(200)).body.seatTable).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────
describe("开局前 / 没有回合的时候", () => {
  test("duel 房还没开第 1 段 → PUT 404 ROUND_NOT_FOUND（顺序：成员 → duel → 有没有回合 → 形状）", async () => {
    const { code, host } = await duelRoom();
    const res = await putSeat(host, code, tableOf(1)).expect(404);
    expect(res.body.code).toBe("ROUND_NOT_FOUND");
  });
});
