// src/models/gameDeckSchema.js
// 「创意对对碰」（duel）的**卡组元数据**子文档（2026-11-29）—— 两个模型共用这一份：
//   · `models/GameRoom.js` 的 `members[].deck`（这一局每个人用的卡组）；
//   · `models/GameQueue.js` 的 `deck`（排队时带上来的那一份，撮合时原样搬进成员）。
//
// ★ 为什么抽出来：两边是**同一个事实**（同一份校验结果 id / name / cardCount / hash / counts），
//   两处各写一遍 schema 迟早会漂（一边加了字段、另一边没加 —— 漂了不报错，只是队列行搬进成员时
//   悄悄少一格）。铁律六：一条规则只有一处实现。
//
// ★★ 只存元数据，**不存卡 id 清单**：卡是玩家本机的事实（服务端没有卡目录），而这份东西会随
//   房间快照回给同屋的其他玩家 —— 「谁有哪些卡」不该跟着外泄。卡 id 只在请求里用来判
//   重复 / 认不出 / 不参与 / hash 一致性，判完就丢（见 config/gameDuel.parseDeck）。
//
// ★ `cardCount` / `counts` 是**服务端校验时算出来的**（不是客户端原样报的数）：客户端说 42 张、
//   清单里只有 30 张有效的，落库的是 30。
// ★ `counts` 为 null = 只报了张数、没报卡种（人物 / 场景那两条下限判不了）。
// ★ `hash` 是卡组的身份指纹（config/gameDuel.deckHashOf）：进房那一刻冻住，
//   「匹配中改卡组不影响这一局」，断线重连靠它确认自己还在用同一套卡。
const mongoose = require("mongoose");

/** 三个卡种各自的张数（判「人物 ≥3 / 场景 ≥1」用的那个数） */
const deckCountsSchema = new mongoose.Schema(
  {
    character: { type: Number, default: 0, min: 0 },
    scene: { type: Number, default: 0, min: 0 },
    prop: { type: Number, default: 0, min: 0 },
  },
  { _id: false },
);

const gameDeckSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    name: { type: String, default: "" },
    cardCount: { type: Number, default: 0, min: 0 },
    hash: { type: String, default: "" },
    counts: { type: deckCountsSchema, default: null },
  },
  { _id: false },
);

module.exports = { gameDeckSchema, deckCountsSchema };
