// src/config/gameScoring.js
// 对局**计分链**的段分公式（2026-11-28）—— 服务端算 `phaseScores` 用的**唯一一份**系数表。
//
// ★★ 与 app 仓 `src/studio/game/scoring.ts` **逐字一致**（同一批常量、同一个式子）：
//
//     段分 = BASE_SEGMENT_SCORE 100
//          + ROLE_CARD_SCORE 20 × 人物卡数
//          + ITEM_CARD_SCORE  6 × 道具卡数
//          + LIKE_SCORE       4 × 这一段收到的点赞
//          + VOTE_SCORE      12 × 这一段收到的投票
//
//     一局总分 = 6 段段分相加（服务端**不存总分**，只按段下发账本）；每段固定 10 秒。
//
//   ⚠ 改系数 = 改全游戏的分数（单机界面预览、联机实时榜都跟着变）。**两个仓各有一份是故意的**：
//     那边是单机计分 + 界面预览，这边是联机结算回包；但没有第三处 —— 改一处必须同一次改另一处，
//     否则两边的榜会各说各话，而且**不报错**，只有"分数怪怪的"。
//
// ★ 为什么联机由服务端算、而不是只下发 roles/items 让 App 自己算：
//   `RemoteSettlement` 是联机局的唯一事实来源；直接把整本 App 形状的账本（`PhaseScore`）下发，
//   App 的 `matchLeaderboardOf` 原样吃，少一层"两边各算一遍"的漂移面。
//   服务端不复制 App 的其它计分规则（利息 / 收入都在 App 本机，与联机结算无关）。
//
// ★ 时长**不进段分**（与 App 同一条）：账本里的 seconds 一律记 SEGMENT_SECONDS（10），
//   真出片实测 10.04 秒也不改口径 —— 否则 6 段合计就不是 60 秒。
//
// ★ 数学部分（段分 / 一段的账本项）在这里；数据组装（从落库的 settlement.ranking 折账本）
//   在 `services/gameRound.service` 的 `phaseScoresOf`：判据与存储的取舍只在那边一处。

/** 每阶段一段视频的固定时长（秒）。与 App `scoring.SEGMENT_SECONDS` 同一个数。 */
const SEGMENT_SECONDS = 10;

/** 段分的五个系数（与 App `scoring.ts` 的 BASE_SEGMENT_SCORE / ROLE_CARD_SCORE / ITEM_CARD_SCORE / LIKE_SCORE / VOTE_SCORE 逐个相等） */
const BASE_SEGMENT_SCORE = 100;
const ROLE_CARD_SCORE = 20;
const ITEM_CARD_SCORE = 6;
const LIKE_SCORE = 4;
const VOTE_SCORE = 12;

/**
 * 计数规范化：非数字 / 非有限数 / 负数按 0，小数向下取整。
 * 与 App `scoring.whole` 同一条（卡数 / 赞数没有半个）；**不让 NaN / 负数进段分**。
 */
function whole(value, fallback = 0) {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.floor(value));
}

/**
 * 一段的分数明细（与 App `SegmentScore` 同形：五项分 + 合计）。
 * ★ 纯函数、无副作用：结算落库与检查脚本试算走同一份。
 */
function segmentScoreOf(input = {}) {
  const base = whole(input.base, BASE_SEGMENT_SCORE);
  const rolePoints = whole(input.roles) * ROLE_CARD_SCORE;
  const itemPoints = whole(input.items) * ITEM_CARD_SCORE;
  const likePoints = whole(input.likes) * LIKE_SCORE;
  const votePoints = whole(input.votes) * VOTE_SCORE;
  return {
    base,
    rolePoints,
    itemPoints,
    likePoints,
    votePoints,
    total: base + rolePoints + itemPoints + likePoints + votePoints,
  };
}

/**
 * 一段的账本项 = **与 App `PhaseScoreEntry` 逐字一致**的形状（App 拿到直接进 `matchLeaderboardOf`）。
 * ★ `playerId` 而不是 `userId`：这一项就是 App 那一层的字段名（不是服务端自创的第二种叫法）——
 *   值仍是服务端的 userId（联机局里就是账号 `_id`），App 按自己的映射显示名字 / 座位。
 * ★ `roles` / `items` 是这一段的**两个计分输入**（卡片数），不是卡片列表：服务端没有卡目录。
 */
function phaseScoreEntryOf(input = {}) {
  const roles = whole(input.roles);
  const items = whole(input.items);
  const likes = whole(input.likes);
  const votes = whole(input.votes);
  return {
    playerId: String(input.playerId ?? ""),
    seconds: SEGMENT_SECONDS,
    roles,
    items,
    likes,
    votes,
    ...segmentScoreOf({ roles, items, likes, votes }),
  };
}

/**
 * 一期（一段）的账本：`{ round, entries[] }`，与 App `PhaseScore` 同形。
 * @param {number} round 回合号（1 起）
 * @param {Array<{playerId:string, roles:number, items:number, likes:number, votes:number}>} rows
 *        **顺序 = 传进来的顺序**（服务端传落库结算榜的顺序；客户端不自己排）
 */
function phaseScoreOf(round, rows = []) {
  return {
    round: whole(round, 1) || 1,
    entries: (rows || []).map((row) => phaseScoreEntryOf(row)),
  };
}

module.exports = {
  SEGMENT_SECONDS,
  BASE_SEGMENT_SCORE,
  ROLE_CARD_SCORE,
  ITEM_CARD_SCORE,
  LIKE_SCORE,
  VOTE_SCORE,
  whole,
  segmentScoreOf,
  phaseScoreEntryOf,
  phaseScoreOf,
};
