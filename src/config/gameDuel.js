// src/config/gameDuel.js
// 「创意对对碰」（duel，2026-11-29）的规则表 + **卡组合法性**（8 个原因码）。
//
// 设计正本在 app 仓 `docs/duel-mode.md`（§2.1 卡组与原因码、§9.5 计分、§9.8 服务端清单），
// 那边的实现是 `src/studio/game/duel/draft.ts` 的 `validateDuelDeck` / `duelReasons.ts` 的八个码。
//
// ══ 与 App **逐字一致**的几个数（改一处必须同一次改另一处，漂了不报错、只有"规则怪怪的"）══
//   · 6 段 × 每段 10 秒（段时长在 config/gameScoring.SEGMENT_SECONDS，与经典同一个数）；
//   · 每段发 5 张手牌（App 的 drawDuelDraft；服务端**不抽牌**，卡是本机事实）；
//   · 卡组 40~50 张、人物 ≥3、场景 ≥1、道具不限（0 张合法 —— 首段的两张道具由保底卡补）；
//   · 8 个 BAD_DECK 原因码与 `DuelDeckIssueCode` 同名同义。
//
// ══ ★★ 服务端凭什么校验卡组：**服务端没有卡目录** ════════════════════════════════════
//   卡是玩家本机的事实（见 models/GameRoom 与 api-contract「工坊对局」：卡名只是展示用）。
//   所以「人物至少 3 张」这种判据，服务端只能读客户端随卡组一起报上来的**卡种**。
//   规则是：**能判的就判，判不了的不装样子** ——
//     · 只给元数据（`{id,name,cardCount,hash}`）→ 判得了张数，判不了人物 / 场景（跳过那两条）；
//     · 给了卡清单（`cardIds` + `cards:[{id,type}]`）→ 八条全判（重复 / 认不出 / 不参与也判得了）。
//   这不是安全边界（契约里写着"展示元数据"），它挡的是**两端拼接错位**：卡组改了没重发、
//   hash 与卡清单对不上、把人家的卡 id 塞进来。真正的规则闸在 App（选卡组那一刻就灰掉）。
//
// ══ ★ hash 的算法在这里定（App 那边下一轮照它实现）═══════════════════════════════════
//   `deckHashOf(cardIds)` = FNV-1a 32 位，对**去重排序后**的 id 用 "\n" 连起来算，输出 8 位小写 hex。
//   排序是为了「同一套卡、换个顺序 = 同一个 hash」（卡组内容与顺序无关）。
//   ★ 为什么服务端要算一遍：`hash` 是卡组的身份指纹。客户端说"这是 42 张的 A 卡组"、
//     而 hash 与它给的卡 id 清单对不上 = 这一发送的卡组和它声称的不是同一套（改了一半、拼错了、
//     或者两台设备各说各的）。★ 这种失败按 **unknown-card** 报：App 那句话是「有 N 张卡已经不在
//     卡片库里：删掉它们，或重新加卡」，方向正确（重选一次卡组），而 8 个码是 App 已经认得的全集，
//     不另编第九个（编了 App 的 switch 没有分支，界面上是一句空话）。
//
// ★ 数额都是**代码常量**（与 config/gameRoom / gameRound / gameTicket 同一条纪律：产品规则表，
//   改数要过代码评审）。只有急停开关走环境变量。

/** 一局几段（App `DUEL_SEGMENTS` / `scoring.MATCH_PHASES` / 主人定的"6 段"同一个数） */
const SEGMENTS = 6;
/** 每段发几张手牌（App `DUEL_SEGMENT_SIZE`；服务端只记规则，不抽牌） */
const SEGMENT_SIZE = 5;
/** 卡组张数上下限（App `DUEL_DECK_MIN_CARDS` / `DUEL_DECK_MAX_CARDS`） */
const DECK_MIN_CARDS = 40;
const DECK_MAX_CARDS = 50;
/** 卡组里人物卡 / 场景卡的下限（App `DUEL_MIN_CHARACTERS` / `DUEL_MIN_SCENES`；道具不限） */
const MIN_CHARACTERS = 3;
const MIN_SCENES = 1;

/**
 * 参与对局的三种卡种（与账号库 `Card.type` 的 character / scene / prop 一一对应）。
 * ★ 背景卡 / 风格卡不参与（它们不摆上桌，也不该进牌库）：`kindOf` 对它们回 null。
 */
const KINDS = Object.freeze(["character", "scene", "prop"]);

/**
 * 8 个原因码（**与 App `DuelDeckIssueCode` 逐个同名**）。
 * ★ 顺序 = 报出来的优先级（App `validateDuelDeck` 同一条）：空卡组只报一条，其余按
 *   「认不出 → 不参与 → 重复 → 张数 → 人物 → 场景」。
 */
const DECK_ISSUES = Object.freeze([
  "empty-deck",
  "unknown-card",
  "unsupported-kind",
  "duplicate-card",
  "count-too-few",
  "count-too-many",
  "characters-too-few",
  "scenes-too-few",
]);

/** 请求体里卡组字段的防呆上限（不是产品口径：50 张的卡组 + 名字，真实用量远小于这些数） */
const DECK_ID_MAX = 64;
const DECK_NAME_MAX = 64;
const CARD_ID_MAX = 64;
/** 一份卡清单最多几项（50 张的卡组 + 冗余；超过就是"不是这套卡组"） */
const CARD_IDS_MAX = 64;
const HASH_MAX = 64;

/**
 * 「这一段桌面」（`seatTable`，2026-11-29 补）的形状常数。
 *
 * ★ 字段名与 App `src/studio/game/duel/tableSnapshot.ts` 的 `DuelSeatSnapshot` **逐字一致**
 *   （`roles` / `scene` / `items` / `round`；道具项是 `{ roleCardId, itemCardId }` —— roleCardId =
 *   挂道具的角色卡 id，itemCardId = 道具卡 id）。**改一处要同步另一处**：两端名字漂了不会报错，
 *   只会让重连读出一张空桌。App 那边的快照还带 `hand` / `trash`：那两样是**本机事实**
 *   （服务端不抽牌、也不知道手牌），服务端只存「摆上桌的那几张」，重连时手牌由 App 用
 *   `roomCode + playerId + round` 当种子重发，桌面靠这份快照补回来。
 *
 * ★ 为什么服务端要存它：段末会清台，重连只能恢复段与手牌 —— 摆到一半的桌面会整片消失
 *   （App `docs/duel-mode.md` §10.6 的 ⚠）。桌面是「这一段已经做了什么」的一部分，得跟段号一起存在
 *   服务端，否则换设备 / 清数据之后这一桌卡就只能是空的。
 *
 * ★ `roles` 固定 4 格（App 的桌面就是 4 个角色位；null = 空位）：**用 4 格而不是"有几个算几个"**，
 *   因为位置本身就是信息（三位角色空两格时，自动落位会把第 3 位的卡摆到第 1 位）。
 *
 * ★ `TABLE_ITEMS_MAX` = 4 角色 × 每角色 3 张（`ITEMS_PER_ROLE`）+ 4 格余量：duel 没有事件，
 *   所以实际最多 12 张；留余量是给以后"事件加成一格"那种合法状态，超出的按坏请求拒 ——
 *   这个字段是写在房间文档里的，不封顶就是一条能撑大文档的写路径（房间文档本来只有几十 KB）。
 */
const TABLE_ROLES = 4;
const TABLE_ITEMS_MAX = 16;

/**
 * 急停开关（`GAME_DUEL=off`）。
 * ★ 关着的时候：`POST /api/game/queue` / `POST /api/game/rooms` 收 `duel4`/`duel8` 一律
 *   503 `GAME_DUEL_OFF`，`/api/ark/health` 的 `gameDuel` 报 false、`gameRoomModes` 里也不列那两种。
 *   **已经在打的 duel 局不受影响**（读 / 交片 / 结算照旧）：急停停的是"新开一局"。
 * ★ 每次现读环境变量（不在模块加载时定死）：测试要在同一个进程里开关它。
 */
function enabled() {
  return String(process.env.GAME_DUEL ?? "").trim().toLowerCase() !== "off";
}

/** 卡种规范化：只认那三个，其余（背景 / 风格 / 认不出）回 null */
function kindOf(type) {
  return type === "character" || type === "scene" || type === "prop" ? type : null;
}

/** 空的原因（`fail` 的小工具，保持与 service 的返回形状一致：`{ok:false, reason, ...}`） */
function issue(code, extra = {}) {
  return { ok: false, reason: code, ...extra };
}

/**
 * 卡组的身份指纹（见文件头的 ★）。
 * @param {string[]} cardIds 卡 id 清单（重复的不算两次、顺序无关）
 * @returns {string} 8 位小写 hex
 */
function deckHashOf(cardIds = []) {
  const uniq = [...new Set((cardIds || []).filter((id) => typeof id === "string" && id))].sort();
  let h = 2166136261 >>> 0;
  const text = uniq.join("\n");
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/**
 * 三个卡种计数 + 去重后的总张数（**唯一实现**，与 App `duelDeckCounts` 同一条：
 * 同一张卡出现两次只算一次；不参与的卡种不计进 total）。
 * @param {string[]} cardIds 卡组里的 id
 * @param {Array<{id:string, type:string}>} cards 卡种表（客户端随卡组带上来的，服务端没有卡目录）
 */
function countsOf(cardIds, cards) {
  const kindById = new Map((cards || []).map((card) => [card.id, kindOf(card.type)]));
  const counts = { character: 0, scene: 0, prop: 0, total: 0 };
  const seen = new Set();
  for (const id of cardIds || []) {
    if (seen.has(id)) continue;
    seen.add(id);
    const kind = kindById.get(id) ?? null;
    if (!kind) continue;
    counts[kind] += 1;
    counts.total += 1;
  }
  return counts;
}

/**
 * 张数 / 人物 / 场景三条（**唯一实现**：请求体的卡清单与落库的卡组事实都问它）。
 * @param {{cardCount:number, counts?:?{character:number, scene:number, prop:number}}} facts
 *        `counts` 为 null / 缺 = **卡种未知**（客户端只报了张数）→ 人物 / 场景这两条跳过
 * @returns {Array<{ok:false, reason:string, need?:number, actual?:number}>}
 */
function countIssuesOf(facts = {}) {
  const counts = facts.counts || null;
  const total = Math.max(0, Math.floor(Number(facts.cardCount) || 0));
  const characters = Math.max(0, Math.floor(Number(counts?.character) || 0));
  const scenes = Math.max(0, Math.floor(Number(counts?.scene) || 0));
  const issues = [];
  if (total < DECK_MIN_CARDS) issues.push(issue("count-too-few", { need: DECK_MIN_CARDS, actual: total }));
  else if (total > DECK_MAX_CARDS) issues.push(issue("count-too-many", { need: DECK_MAX_CARDS, actual: total }));
  // ★ 与 App 同一条：0 张的卡组只报 empty-deck（上面已经挡掉），这里只在有卡时判下限
  if (counts && total > 0 && characters < MIN_CHARACTERS) {
    issues.push(issue("characters-too-few", { need: MIN_CHARACTERS, actual: characters }));
  }
  if (counts && total > 0 && scenes < MIN_SCENES) {
    issues.push(issue("scenes-too-few", { need: MIN_SCENES, actual: scenes }));
  }
  return issues;
}

/**
 * 从**卡清单**判 8 个码里的五条（重复 / 认不出 / 不参与 / 张数 / 人物 / 场景）。
 * ★ 顺序与 App `validateDuelDeck` 一致：认不出 → 不参与 → 重复 → 张数 → 人物 → 场景。
 *   调用方取 `issues[0]` 当 `reason`，全部放在 `issues` 里（App 那边也是全给出来）。
 * @param {{cardIds:string[], cards:Array<{id:string,type:string}>}} input
 */
function cardListIssuesOf({ cardIds = [], cards = [] } = {}) {
  const kindById = new Map((cards || []).map((card) => [card.id, kindOf(card.type)]));
  /**
   * 有没有卡种表（客户端把「这套卡组里每张卡是什么卡种」带上来才算有）。
   * ★ 没有卡种表时**只有重复与张数能判**：把"每张都不认得"报成 unknown-card 会冤枉一套好卡组
   *   （客户端只是没带那部分），所以那三条（认不出 / 不参与 / 人物 / 场景）在这一支里跳过。
   */
  const hasKinds = cards.length > 0;
  const unknown = [];
  const unsupported = [];
  const duplicates = [];
  const seen = new Set();
  for (const id of cardIds) {
    if (seen.has(id)) {
      if (!duplicates.includes(id)) duplicates.push(id);
      continue;
    }
    seen.add(id);
    if (!hasKinds) continue;
    const kind = kindById.get(id);
    // undefined = 客户端带了卡种表却漏了这一张 → 认不出；null = 背景 / 风格卡
    if (kind === undefined) unknown.push(id);
    else if (kind === null) unsupported.push(id);
  }
  const counts = hasKinds ? countsOf(cardIds, cards) : null;
  const issues = [];
  if (unknown.length) issues.push(issue("unknown-card", { actual: unknown.length, cardIds: unknown.slice(0, 8) }));
  if (unsupported.length) {
    issues.push(issue("unsupported-kind", { actual: unsupported.length, cardIds: unsupported.slice(0, 8) }));
  }
  if (duplicates.length) issues.push(issue("duplicate-card", { actual: duplicates.length, cardIds: duplicates.slice(0, 8) }));
  issues.push(...countIssuesOf({ cardCount: counts ? counts.total : seen.size, counts }));
  return issues;
}

/** 一个"没有卡组"的空原因（请求体整个没给 / 给了空对象） */
function missingDeck() {
  return issue("empty-deck", { need: DECK_MIN_CARDS, actual: 0 });
}

/**
 * 解析请求体里的 `deck`（**唯一入口**：排队 / 建房 / 进房 / 准备四处共用）。
 *
 * 认这两种形状（卡种与张数判据都在上面那几个函数里，这里只做形状）：
 *   · `{ id, name, cardCount, hash }`                     —— 只报元数据（判得了张数）
 *   · `{ id, name, cardCount, hash, cardIds, cards }`     —— 再带卡清单 + 卡种表（八条全判）
 *     `cards` 的元素是 `{ id, type }`（type ∈ character / scene / prop / background / style / …）。
 *
 * @returns {{ok:true, deck:{id:string,name:string,cardCount:number,hash:string,counts:object}}}
 *        ｜ `{ok:false, reason, need?, actual?, cardIds?}`（reason 是 8 个码之一）
 * ★ 返回的 `deck` 是**落库的形状**：只有元数据 + 三个卡种计数，**不留卡 id 清单**
 *   （卡是本机事实；快照会把这份元数据回给其他玩家，"谁有哪些卡"不该跟着外泄）。
 *   `cardCount` 一律用服务端算出来的数：客户端说 42 张、清单里只有 30 张有效的，按 30 判。
 */
function parseDeck(raw) {
  if (raw === undefined || raw === null) return missingDeck();
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return issue("empty-deck", { message: "deck must be an object" });
  }
  const id = typeof raw.id === "string" ? raw.id.trim() : "";
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  const hash = typeof raw.hash === "string" ? raw.hash.trim() : "";
  if (!id || Array.from(id).length > DECK_ID_MAX) {
    return issue("empty-deck", { message: `deck.id is required (1~${DECK_ID_MAX} characters)` });
  }
  if (Array.from(name).length > DECK_NAME_MAX) {
    return issue("empty-deck", { message: `deck.name must be at most ${DECK_NAME_MAX} characters` });
  }
  if (Array.from(hash).length > HASH_MAX) {
    return issue("empty-deck", { message: `deck.hash must be at most ${HASH_MAX} characters` });
  }

  const cardIdsRaw = raw.cardIds;
  const cardsRaw = raw.cards;
  const hasList = cardIdsRaw !== undefined || cardsRaw !== undefined;
  let cardCount = Math.max(0, Math.floor(Number(raw.cardCount) || 0));
  /** 三个卡种计数；null = **卡种未知**（没带卡种表也没报计数）→ 人物 / 场景两条跳过 */
  let counts = null;

  if (hasList) {
    if (cardIdsRaw !== undefined && !Array.isArray(cardIdsRaw)) {
      return issue("empty-deck", { message: "deck.cardIds must be an array of strings" });
    }
    const cardIds = (cardIdsRaw || []).filter((v) => typeof v === "string" && v && Array.from(v).length <= CARD_ID_MAX);
    if (cardIds.length > CARD_IDS_MAX) {
      return issue("count-too-many", { need: DECK_MAX_CARDS, actual: cardIds.length });
    }
    const cards = (Array.isArray(cardsRaw) ? cardsRaw : [])
      .filter((card) => card && typeof card === "object" && typeof card.id === "string" && card.id)
      .map((card) => ({ id: card.id, type: typeof card.type === "string" ? card.type : "" }));
    if (!cardIds.length) return missingDeck();
    const issues = cardListIssuesOf({ cardIds, cards });
    if (issues.length) return issues[0];
    counts = cards.length ? countsOf(cardIds, cards) : null;
    cardCount = counts ? counts.total : new Set(cardIds).size;
    // hash 与卡清单的一致性（见文件头 ★）：给了 hash 就必须对得上
    if (hash && hash.toLowerCase() !== deckHashOf(cardIds)) {
      return issue("unknown-card", { actual: 1, cardIds: [], message: "deck.hash does not match deck.cardIds" });
    }
  } else {
    // 只有元数据（契约里的 `{id,name,cardCount,hash}`）：判得了张数，判不了人物 / 场景
    if (cardCount === 0) return missingDeck();
    if (raw.counts && typeof raw.counts === "object") {
      // 客户端顺带报了三个卡种计数（App `duelDeckCounts` 的结果）→ 人物 / 场景也能判
      counts = {
        character: Math.max(0, Math.floor(Number(raw.counts.character) || 0)),
        scene: Math.max(0, Math.floor(Number(raw.counts.scene) || 0)),
        prop: Math.max(0, Math.floor(Number(raw.counts.prop) || 0)),
      };
    }
    // counts 为 null 时人物 / 场景那两条自动跳过（判不了的不装样子）
    const issues = countIssuesOf({ cardCount, counts });
    if (issues.length) return issues[0];
  }

  if (cardCount === 0) return missingDeck();
  return { ok: true, deck: { id, name, cardCount, hash: hash.toLowerCase(), counts } };
}

/**
 * 校验**已落库**的卡组事实（开局那一闸：排队 / 进房时已经判过一次，这里再判一次）。
 * ★ 能判的只有「有没有卡组 / 张数 / 人物 / 场景」—— 重复 / 认不出 / 不参与在进房那一刻已经挡掉了，
 *   落库的形状里也没有卡 id 清单（见 parseDeck 的 ★）。
 */
function checkStoredDeck(deck) {
  if (!deck || !deck.id) return missingDeck();
  const cardCount = Math.max(0, Math.floor(Number(deck.cardCount) || 0));
  if (cardCount === 0) return missingDeck();
  const issues = countIssuesOf({ cardCount, counts: deck.counts || null });
  if (issues.length) return issues[0];
  return { ok: true };
}

/**
 * 解析「这一段桌面」的写入（**唯一入口**：`PUT /rounds/seat-table` 与交片体里的 `seatTable` 共用）。
 *
 * 形状（与 App `duel/tableSnapshot.ts` 的 `DuelSeatSnapshot` 逐字一致，见文件头）：
 *   `{ round, roles: [string|null ×4], scene: string|null, items: [{ roleCardId, itemCardId }] }`
 * `null` = **清空**（合法：段末清台之后重连应当看到一张空桌）。
 *
 * ★ 只做**形状与防呆上限**，不判"这张卡在不在我的卡组里"：服务端没有卡目录（见文件头），
 *   卡 id 真不真、有没有被别的玩家拿走，只有 App 本机知道。整桌校验在 App `restoreDuelSeat`
 *   （认不出的卡 → 整份不还原、保留重发的那一手牌）—— 服务端这边能判的是**段号**与**卡组指纹**，
 *   判不了的不装样子。
 * ★ 同一个 `{roleCardId, itemCardId}` 出现两次只留一条：接口是整份覆盖，重复项没有意义，
 *   留着只会让读取方多算一次。
 */
function parseSeatTable(raw) {
  if (raw === null) return { ok: true, seatTable: null };
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return issue("bad-shape", { message: "seatTable must be an object or null" });
  }
  // 段号是这次写入的**身份**：服务端拿它跟当前段比（不符 → 409 STALE_TABLE），
  // 所以它必须是正整数；缺了它是坏请求，不是"上一次的"。
  const round = raw.round;
  if (!Number.isInteger(round) || round < 1) {
    return issue("bad-round", { message: "seatTable.round must be a positive integer" });
  }
  const rolesRaw = raw.roles;
  if (!Array.isArray(rolesRaw) || rolesRaw.length !== TABLE_ROLES) {
    return issue("bad-roles", { message: `seatTable.roles must be an array of ${TABLE_ROLES} items (card id or null)` });
  }
  const roles = [];
  for (const value of rolesRaw) {
    // null / 缺 / 空串都算空位：整份覆盖时"这一格没有卡"有这三种写法，不该因此 400
    if (value === null || value === undefined || value === "") {
      roles.push(null);
      continue;
    }
    if (typeof value !== "string") {
      return issue("bad-roles", { message: "seatTable.roles items must be card ids or null" });
    }
    const cardId = value.trim();
    if (!cardId || Array.from(cardId).length > CARD_ID_MAX) {
      return issue("bad-roles", { message: `seatTable.roles card ids must be 1~${CARD_ID_MAX} characters` });
    }
    roles.push(cardId);
  }
  let scene = null;
  if (raw.scene !== null && raw.scene !== undefined && raw.scene !== "") {
    if (typeof raw.scene !== "string") {
      return issue("bad-scene", { message: "seatTable.scene must be a card id or null" });
    }
    const cardId = raw.scene.trim();
    if (!cardId || Array.from(cardId).length > CARD_ID_MAX) {
      return issue("bad-scene", { message: `seatTable.scene must be 1~${CARD_ID_MAX} characters` });
    }
    scene = cardId;
  }
  const itemsRaw = raw.items === undefined || raw.items === null ? [] : raw.items;
  if (!Array.isArray(itemsRaw)) return issue("bad-items", { message: "seatTable.items must be an array" });
  if (itemsRaw.length > TABLE_ITEMS_MAX) {
    return issue("too-many-items", { limit: TABLE_ITEMS_MAX, actual: itemsRaw.length });
  }
  const items = [];
  const seen = new Set();
  for (const entry of itemsRaw) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return issue("bad-items", { message: "seatTable.items entries must be { roleCardId, itemCardId }" });
    }
    const roleCardId = typeof entry.roleCardId === "string" ? entry.roleCardId.trim() : "";
    const itemCardId = typeof entry.itemCardId === "string" ? entry.itemCardId.trim() : "";
    if (
      !roleCardId ||
      !itemCardId ||
      Array.from(roleCardId).length > CARD_ID_MAX ||
      Array.from(itemCardId).length > CARD_ID_MAX
    ) {
      return issue("bad-items", { message: `seatTable.items ids must be 1~${CARD_ID_MAX} characters` });
    }
    const key = `${roleCardId}\n${itemCardId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ roleCardId, itemCardId });
  }
  return { ok: true, seatTable: { round, roles, scene, items } };
}

/**
 * 累计段分榜（一局的排名）：把每段的 `PhaseScoreEntry` 按 playerId 累加。
 * ★ 与 App `scoring.matchLeaderboardOf` **同一条**：总分 → 票数 → 赞数 → playerId 定序，
 *   名次是**竞赛排名**（同分同名次）。服务端只拿它算胜者，不把整份榜下发（App 自己有一份）。
 * @param {Array<{round:number, entries:Array}>} phaseScores `phaseScoresOf` 的结果
 * @param {string[]} playerIds 要补 0 分行的人（房里的成员；没交过片的人不能从榜上消失）
 */
function cumulativeRowsOf(phaseScores = [], playerIds = []) {
  const rows = new Map();
  const ensure = (playerId) => {
    const key = String(playerId);
    if (!rows.has(key)) rows.set(key, { playerId: key, total: 0, roles: 0, items: 0, likes: 0, votes: 0, phases: 0 });
    return rows.get(key);
  };
  for (const id of playerIds || []) ensure(id);
  for (const phase of phaseScores || []) {
    for (const entry of phase?.entries || []) {
      const row = ensure(entry.playerId);
      row.total += Number(entry.total) || 0;
      row.roles += Number(entry.roles) || 0;
      row.items += Number(entry.items) || 0;
      row.likes += Number(entry.likes) || 0;
      row.votes += Number(entry.votes) || 0;
      row.phases += 1;
    }
  }
  return [...rows.values()].sort(
    (a, b) =>
      b.total - a.total ||
      b.votes - a.votes ||
      b.likes - a.likes ||
      (a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0),
  );
}

/**
 * 一局的胜者 = 累计段分**最高**的那些人（同分并列，都算胜者）。
 * ★ 与经典的差别：经典按"剩到胜者名额"（HP 淘汰），duel **不看血**（没有 HP），只看 6 段累计。
 * ★ 没人有分（6 段都是空局？不可能发生：结算要求有作品）→ 空数组（= 平局），
 *   与经典 `winners: []` 的口径同一条。
 * @param {Array} phaseScores `phaseScoresOf` 的结果
 * @param {string[]} playerIds 房间成员（没交过片的人按 0 分参与排：全 0 分时全员并列冠军）
 */
function winnersOf(phaseScores = [], playerIds = []) {
  const rows = cumulativeRowsOf(phaseScores, playerIds);
  if (!rows.length) return [];
  const top = rows[0].total;
  return rows.filter((row) => row.total === top).map((row) => row.playerId);
}

module.exports = {
  SEGMENTS,
  SEGMENT_SIZE,
  DECK_MIN_CARDS,
  DECK_MAX_CARDS,
  MIN_CHARACTERS,
  MIN_SCENES,
  KINDS,
  DECK_ISSUES,
  DECK_ID_MAX,
  DECK_NAME_MAX,
  CARD_ID_MAX,
  CARD_IDS_MAX,
  HASH_MAX,
  TABLE_ROLES,
  TABLE_ITEMS_MAX,
  enabled,
  kindOf,
  deckHashOf,
  countsOf,
  countIssuesOf,
  cardListIssuesOf,
  parseDeck,
  checkStoredDeck,
  parseSeatTable,
  cumulativeRowsOf,
  winnersOf,
};
