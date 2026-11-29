// tests/gameScoring.spec.js
// 对局**计分链**的服务端那一半（2026-11-28）：交片时的两个计分输入（人物卡数 / 道具卡数）、
// 结算榜上的 `roles` / `items`、以及每段一条的 `phaseScores` 账本。
//
// 设计正本在 app 仓：`docs/game-scoring.md`、`src/studio/game/scoring.ts`
// （段分 = 100 + 20×人物 + 6×道具 + 4×赞 + 12×票；一局 = 6 段 × 10 秒相加）。
// 服务端只复制**系数**（`config/gameScoring.js`，一处 + 同步注释），数据组装在 `gameRound.service`。
//
// 覆盖（都带反例，因为错了都不报错，只有"分数怪怪的"）：
//   · 公式：五项分项 / 合计、坏值按 0（负数 / 小数 / NaN / 字符串不撑爆段分）；
//   · 交片：字段缺失（老客户端）/ 显式 0 / 正常三种都落库，缺字段不报错；
//   · 覆盖提交：重交换掉卡数（不是两条、也不是旧值）；坏值 400 一条都不落库；
//   · 结算榜：roles / items 一起冻在榜上；**不进排序键**，平手仍按 userId 定序（顺序稳定）；
//   · phaseScores：一段一条（长度 = 已结算段数）、每项含段分与分项、多段累加、幂等回同一本账；
//   · 老数据：2026-11-28 之前落的结算行没有 roles / items → 读回按 0，不报错。
//
// ★ 不联网、不花钱：只用 MongoMemoryServer + supertest。
jest.setTimeout(60000);

const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const request = require("supertest");

let mongod;
let app;
let GameRoom;
let scoring;

const ENV_KEYS = ["GAME_ROUNDS", "GAME_ROOMS"];
let savedEnv;

let seq = 0;
async function registerUser(tag) {
  seq += 1;
  const name = `sc_${tag}_${seq}_${Date.now().toString(36)}`;
  const res = await request(app)
    .post("/api/auth/register")
    .send({ username: name, email: `${name}@test.local`, password: "secret123" })
    .expect(201);
  return { id: res.body.user._id, username: name, auth: { Authorization: `Bearer ${res.body.token}` } };
}

const create = (u, body) => request(app).post("/api/game/rooms").set(u.auth).send(body);
const join = (u, code) => request(app).post("/api/game/rooms/join").set(u.auth).send({ code });
const ready = (u, code, value) => request(app).post(`/api/game/rooms/${code}/ready`).set(u.auth).send({ ready: value });
const startRoom = (u, code) => request(app).post(`/api/game/rooms/${code}/start`).set(u.auth).send({});
const roundsStart = (u, code) => request(app).post(`/api/game/rooms/${code}/rounds/start`).set(u.auth).send({});
const submit = (u, code, body) => request(app).post(`/api/game/rooms/${code}/rounds/entries`).set(u.auth).send(body);
const current = (u, code) => request(app).get(`/api/game/rooms/${code}/rounds/current`).set(u.auth);
const phase = (u, code, value) => request(app).post(`/api/game/rooms/${code}/rounds/phase`).set(u.auth).send({ phase: value });
const settle = (u, code) => request(app).post(`/api/game/rooms/${code}/rounds/settle`).set(u.auth).send({});
const next = (u, code) => request(app).post(`/api/game/rooms/${code}/rounds/next`).set(u.auth).send({});
const history = (u, code) => request(app).get(`/api/game/rooms/${code}/rounds/history`).set(u.auth);

/** 造一间 n 人的 custom 房并开局（第一个人是房主，其余人 join + ready） */
async function playingRoom(n) {
  const users = [];
  for (let i = 0; i < n; i += 1) users.push(await registerUser(`p${n}-${i}`));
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
 * 开第 1 回合 + 全员交片。
 * @param {Array<{roles?:number, items?:number}>|undefined} payloads 第 i 个人额外带的字段；
 *        不传 / 某一格不传 = 老客户端的行为（这两个字段完全不出现）
 */
async function submittedRound(n = 4, payloads) {
  const room = await playingRoom(n);
  await roundsStart(room.host, room.code).expect(200);
  for (let i = 0; i < n; i += 1) {
    await submit(room.users[i], room.code, {
      prompt: `第 ${i + 1} 个人的这一段`,
      cardNames: ["角色卡"],
      ...(payloads && payloads[i] ? payloads[i] : {}),
    }).expect(200);
  }
  return room;
}

/** 推进到 voting 并结算（房主在 voting 里可以不等票直接结） */
async function settleRound(room) {
  await phase(room.host, room.code, "screening").expect(200);
  await phase(room.host, room.code, "voting").expect(200);
  return settle(room.host, room.code).expect(200);
}

/** 账本里某个人的那一项（按 playerId 找，不按数组下标） */
function entryOfPlayer(phaseScore, userId) {
  return phaseScore.entries.find((entry) => entry.playerId === String(userId));
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongod.getUri();
  process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
  const { connectDB } = require("../src/config/db");
  await connectDB();
  app = require("../src/app");
  GameRoom = require("../src/models/GameRoom");
  scoring = require("../src/config/gameScoring");
  await GameRoom.createIndexes();
});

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
describe("段分公式：与 App src/studio/game/scoring.ts 同一份系数（纯函数）", () => {
  test("段分 = 100 + 20×人物 + 6×道具 + 4×赞 + 12×票（五项分项都单独给出）", () => {
    expect(scoring.segmentScoreOf({ roles: 2, items: 1, likes: 2, votes: 1 })).toEqual({
      base: 100,
      rolePoints: 40,
      itemPoints: 6,
      likePoints: 8,
      votePoints: 12,
      total: 166,
    });
    // 空镜：交了片就有一份底分
    expect(scoring.segmentScoreOf({})).toEqual({
      base: 100,
      rolePoints: 0,
      itemPoints: 0,
      likePoints: 0,
      votePoints: 0,
      total: 100,
    });
  });

  test("坏值按 0 / 向下取整：负数、小数、NaN、字符串都不会把段分撑爆", () => {
    // 人物 -3 → 0；道具 1.9 → 1；赞 NaN → 0；票 "2"（字符串）→ 0
    const score = scoring.segmentScoreOf({ roles: -3, items: 1.9, likes: Number.NaN, votes: "2" });
    expect(score).toEqual({
      base: 100,
      rolePoints: 0,
      itemPoints: 6,
      likePoints: 0,
      votePoints: 0,
      total: 106,
    });
    expect(scoring.segmentScoreOf({ base: Number.NaN }).base).toBe(100); // 基础分坏值回落 100，不是 0
  });

  test("段账本项 = App PhaseScoreEntry 同形：seconds 钉 10、playerId 字符串、合计 = 分项相加", () => {
    const entry = scoring.phaseScoreEntryOf({ playerId: "abc", roles: 1, items: 2, likes: 1, votes: 1 });
    expect(entry).toEqual({
      playerId: "abc",
      seconds: 10,
      roles: 1,
      items: 2,
      likes: 1,
      votes: 1,
      base: 100,
      rolePoints: 20,
      itemPoints: 12,
      likePoints: 4,
      votePoints: 12,
      total: 148,
    });
    expect(entry.total).toBe(
      entry.base + entry.rolePoints + entry.itemPoints + entry.likePoints + entry.votePoints,
    );
    // 同一段永远 10 秒（计分口径不跟着出片实测时长抖）
    expect(entry.seconds).toBe(scoring.SEGMENT_SECONDS);
  });

  test("一期账本 = { round, entries[] }，entries 顺序原样（客户端不自己排）", () => {
    const phaseScore = scoring.phaseScoreOf(2, [
      { playerId: "b", roles: 0, items: 0, likes: 1, votes: 0 },
      { playerId: "a", roles: 1, items: 0, likes: 0, votes: 0 },
    ]);
    expect(phaseScore.round).toBe(2);
    expect(phaseScore.entries.map((entry) => entry.playerId)).toEqual(["b", "a"]);
    expect(phaseScore.entries[0].total).toBe(104);
    expect(phaseScore.entries[1].total).toBe(120);
  });
});

// ─────────────────────────────────────────────────────────────────────
describe("交片两个计分输入：缺失（老客户端）/ 显式 0 / 正常都不报错", () => {
  test("★ 缺字段（老客户端）：照常交片；结算榜 roles/items 是 0，段分只有基础分", async () => {
    const room = await submittedRound(3); // 一个 payload 都没传
    const res = await settleRound(room);
    expect(res.body.settlement.ranking).toHaveLength(3);
    for (const row of res.body.settlement.ranking) {
      expect(row).toMatchObject({ roles: 0, items: 0, likes: 0, votes: 0 });
    }
    const ledger = res.body.settlement.phaseScores;
    expect(ledger).toHaveLength(1);
    expect(ledger[0].round).toBe(1);
    expect(ledger[0].entries).toHaveLength(3);
    for (const entry of ledger[0].entries) {
      expect(entry).toMatchObject({
        seconds: 10,
        roles: 0,
        items: 0,
        base: 100,
        rolePoints: 0,
        itemPoints: 0,
        likePoints: 0,
        votePoints: 0,
        total: 100,
      });
    }
  });

  test("显式 roles:0 / items:0：与缺字段同一结果（0 是合法值，不当作坏值）", async () => {
    const room = await submittedRound(2, [{ roles: 0, items: 0 }, { roles: 0, items: 0 }]);
    const res = await settleRound(room);
    for (const row of res.body.settlement.ranking) expect(row).toMatchObject({ roles: 0, items: 0 });
    for (const entry of res.body.settlement.phaseScores[0].entries) expect(entry.total).toBe(100);
  });

  test("正常：交片报的卡数进结算榜，并折成段分（100 + 20×人物 + 6×道具 + 赞 + 票）", async () => {
    const room = await submittedRound(3, [
      { roles: 2, items: 1 },
      { roles: 0, items: 3 },
      { roles: 1, items: 0 },
    ]);
    const res = await settleRound(room);
    const ranking = res.body.settlement.ranking;
    const byId = new Map(ranking.map((row) => [row.userId, row]));
    expect(byId.get(room.users[0].id)).toMatchObject({ roles: 2, items: 1 });
    expect(byId.get(room.users[1].id)).toMatchObject({ roles: 0, items: 3 });
    expect(byId.get(room.users[2].id)).toMatchObject({ roles: 1, items: 0 });

    const ledger = res.body.settlement.phaseScores[0];
    expect(entryOfPlayer(ledger, room.users[0].id)).toMatchObject({
      playerId: room.users[0].id,
      roles: 2,
      items: 1,
      base: 100,
      rolePoints: 40,
      itemPoints: 6,
      total: 146,
    });
    expect(entryOfPlayer(ledger, room.users[1].id)).toMatchObject({ rolePoints: 0, itemPoints: 18, total: 118 });
    expect(entryOfPlayer(ledger, room.users[2].id)).toMatchObject({ rolePoints: 20, itemPoints: 0, total: 120 });
  });

  test("覆盖提交：重交换掉卡数（不是多一条，也不是旧值）", async () => {
    const room = await playingRoom(2);
    await roundsStart(room.host, room.code).expect(200);
    await submit(room.users[0], room.code, { prompt: "先交", cardNames: [], roles: 3, items: 2 }).expect(200);
    await submit(room.users[0], room.code, { prompt: "重交", cardNames: [], roles: 1, items: 1 }).expect(200);
    await submit(room.users[1], room.code, { prompt: "另一个人", cardNames: [] }).expect(200);
    const snap = await current(room.users[0], room.code).expect(200);
    expect(snap.body.entries).toHaveLength(2);
    const res = await settleRound(room);
    expect(res.body.settlement.ranking.find((row) => row.userId === room.users[0].id)).toMatchObject({
      roles: 1,
      items: 1,
    });
    expect(entryOfPlayer(res.body.settlement.phaseScores[0], room.users[0].id)).toMatchObject({
      roles: 1,
      items: 1,
      total: 126,
    });
  });

  test("坏值 400 BAD_ENTRY_FIELD（负数 / 小数 / 字符串 / 爆表），一条都不落库", async () => {
    const room = await playingRoom(2);
    await roundsStart(room.host, room.code).expect(200);
    const cases = [
      { roles: -1 },
      { roles: 1.5 },
      { items: "2" },
      { items: 65 },
      { roles: true },
    ];
    for (const bad of cases) {
      const res = await submit(room.users[0], room.code, { prompt: "坏值", cardNames: [], ...bad });
      expect(res.status).toBe(400);
      const field = Object.keys(bad)[0];
      expect(res.body).toMatchObject({ code: "BAD_ENTRY_FIELD", field });
    }
    expect((await current(room.users[0], room.code).expect(200)).body.entries).toHaveLength(0);
    // null 当缺省（不是坏值）：老客户端偶尔会显式发 null
    const ok = await submit(room.users[0], room.code, { prompt: "null 当没发", cardNames: [], roles: null, items: null });
    expect(ok.status).toBe(200);
    expect(ok.body.entries[0]).toBeTruthy();
  });
});

// ─────────────────────────────────────────────────────────────────────
describe("结算榜顺序：两个计分输入不进排序键，平手顺序稳定", () => {
  test("★ 全员同赞同票（综合名次全平）时按 userId 定序，且两次结算 / 历史三处一致", async () => {
    // 卡数故意拉得很开：如果它们偷偷进了排序键，顺序就会跟着卡数变
    const room = await submittedRound(4, [
      { roles: 4, items: 4 },
      { roles: 0, items: 0 },
      { roles: 0, items: 0 },
      { roles: 4, items: 4 },
    ]);
    const first = await settleRound(room);
    const order = first.body.settlement.ranking.map((row) => row.userId);
    const expected = room.users.map((user) => String(user.id)).sort((a, b) => a.localeCompare(b));
    expect(order).toEqual(expected);
    // 卡数确实写进了榜（不是没生效），只是不参与排序
    expect(first.body.settlement.ranking.map((row) => row.roles).sort()).toEqual([0, 0, 4, 4]);

    // 幂等再调一次：同一份落库结果、同一个顺序
    const again = await settle(room.host, room.code).expect(200);
    expect(again.body.settlement.ranking.map((row) => row.userId)).toEqual(order);
    // 历史回合读回来也是同一个顺序（不依赖存储顺序）
    const hist = await history(room.users[0], room.code).expect(200);
    expect(hist.body.rounds[0].settlement.ranking.map((row) => row.userId)).toEqual(order);
  });
});

// ─────────────────────────────────────────────────────────────────────
describe("phaseScores：每段一条（长度 = 已结算段数），段分与分项由服务端算好", () => {
  test("★ 两段：长度 1 → 2，第 2 段把两段都带上；幂等回同一本账；历史按回合切账本", async () => {
    const room = await playingRoom(4);
    await roundsStart(room.host, room.code).expect(200);

    // 第 1 段：0 号 1 人物、1 号 2 人物 + 1 道具，其余空镜
    const payload1 = [{ roles: 1, items: 0 }, { roles: 2, items: 1 }, {}, {}];
    for (let i = 0; i < 4; i += 1) {
      await submit(room.users[i], room.code, {
        prompt: `第 1 段 ${i}`,
        cardNames: [],
        ...payload1[i],
      }).expect(200);
    }
    const s1 = await settleRound(room);
    const ledger1 = s1.body.settlement.phaseScores;
    expect(ledger1).toHaveLength(1);
    expect(ledger1[0].round).toBe(1);
    expect(ledger1[0].entries).toHaveLength(4);
    expect(entryOfPlayer(ledger1[0], room.users[0].id)).toMatchObject({ roles: 1, total: 120 });
    expect(entryOfPlayer(ledger1[0], room.users[1].id)).toMatchObject({ roles: 2, items: 1, total: 146 });

    // 第 2 段：卡数换一套
    await next(room.host, room.code).expect(200);
    const payload2 = [{ roles: 2, items: 1 }, { roles: 0, items: 0 }, { roles: 3, items: 0 }, { roles: 0, items: 2 }];
    for (let i = 0; i < 4; i += 1) {
      await submit(room.users[i], room.code, {
        prompt: `第 2 段 ${i}`,
        cardNames: [],
        ...payload2[i],
      }).expect(200);
    }
    const s2 = await settleRound(room);
    const ledger2 = s2.body.settlement.phaseScores;
    expect(ledger2).toHaveLength(2);
    expect(ledger2.map((phaseScore) => phaseScore.round)).toEqual([1, 2]);
    // 第 1 段的分没有被第 2 段改写
    expect(entryOfPlayer(ledger2[0], room.users[0].id)).toMatchObject({ roles: 1, items: 0, total: 120 });
    // 第 2 段用新的卡数
    expect(entryOfPlayer(ledger2[1], room.users[0].id)).toMatchObject({ roles: 2, items: 1, total: 146 });
    expect(entryOfPlayer(ledger2[1], room.users[2].id)).toMatchObject({ roles: 3, items: 0, total: 160 });
    expect(entryOfPlayer(ledger2[1], room.users[3].id)).toMatchObject({ roles: 0, items: 2, total: 112 });

    // 幂等：已结算的回合再调回同一本账
    const again = await settle(room.host, room.code).expect(200);
    expect(again.body.settlement.phaseScores).toEqual(ledger2);

    // 历史：第 1 回合的账本只有 1 条、第 2 回合的有 2 条（"到那一回合为止"）
    const hist = await history(room.users[0], room.code).expect(200);
    expect(hist.body.rounds.map((round) => round.settled)).toEqual([true, true]);
    expect(hist.body.rounds[0].settlement.phaseScores.map((phaseScore) => phaseScore.round)).toEqual([1]);
    expect(hist.body.rounds[1].settlement.phaseScores.map((phaseScore) => phaseScore.round)).toEqual([1, 2]);
    expect(hist.body.rounds[1].settlement.phaseScores).toEqual(ledger2);
  });
});

// ─────────────────────────────────────────────────────────────────────
describe("兼容：2026-11-28 之前落库的结算行没有 roles/items", () => {
  test("★ 老结算行读回按 0（不报错、段分不含卡项），再结算 / 读历史都正常", async () => {
    const room = await submittedRound(2, [{ roles: 2, items: 1 }, { roles: 1, items: 1 }]);
    await settleRound(room);

    // 模拟旧数据：把库里那份结算榜的两个计分输入抹掉（老服务端写出来的行就没有它们）
    const doc = await GameRoom.findOne({ code: room.code }).lean();
    const rounds = doc.rounds.map((round, index) => {
      if (index !== 0 || !round.settlement) return round;
      return {
        ...round,
        settlement: {
          ...round.settlement,
          ranking: round.settlement.ranking.map(({ roles, items, ...row }) => row),
        },
      };
    });
    await GameRoom.collection.updateOne({ code: room.code }, { $set: { rounds } });

    // 幂等结算：读的是落库那一份（没有卡数）→ 0，而不是 500
    const again = await settle(room.host, room.code).expect(200);
    for (const row of again.body.settlement.ranking) expect(row).toMatchObject({ roles: 0, items: 0 });
    const ledger = again.body.settlement.phaseScores;
    expect(ledger).toHaveLength(1);
    for (const entry of ledger[0].entries) {
      expect(entry).toMatchObject({ roles: 0, items: 0, rolePoints: 0, itemPoints: 0 });
      expect(entry.total).toBe(entry.base + entry.likePoints + entry.votePoints);
    }

    // 历史同样兜住（老房间的历史回合里那份 settlement 也没有这两格）
    const hist = await history(room.users[0], room.code).expect(200);
    expect(hist.body.rounds[0].settlement.ranking[0]).toMatchObject({ roles: 0, items: 0 });
    expect(hist.body.rounds[0].settlement.phaseScores).toHaveLength(1);
  });
});
