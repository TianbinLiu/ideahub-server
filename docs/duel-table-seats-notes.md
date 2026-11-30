# duel 段内桌面快照（`seatTable`）—— 工作记录

> 2026-11-29，分支 `feat/duel-table-seats`。每次中断/接手先读这一页：做到哪、为什么这么做、
> 哪些验证跑过、还差什么。**本文件只记过程与结论，契约正本在 `docs/api-contract.md`
> 「工坊对局：创意对对碰」的「段内桌面快照」一节。**

## 1. 任务

给创意对对碰（`rules: "duel"`）加「当前段桌面快照」：

1. 成员/回合里存 `seatTable`；写入两条路：`PUT /rounds/seat-table` + 交片请求体里可选 `seatTable`；
2. 段号校验：`seatTable.round` 必须等于当前段，否则 `409 STALE_TABLE`（旧段不许覆盖新段）；
3. 只给本人读：重连（`roomCode + playerId + round`）返回里带**本人的** `seatTable`；观众/他人读不到；
   段号不符或卡认不出 → 返回 `null`（App 降级，不报错）；
4. duel 专属：`rules !== "duel"` 的经典房**完全不写不读**（反证测试）；
5. 契约与测试：`docs/api-contract.md` 贴 App 原文 JSON + 「与 App `duel/tableSnapshot.ts` 一致，
   改一处要同步」；jest 覆盖六类。

**字段形状以 App 唯一真相为准**：`app/src/studio/game/duel/tableSnapshot.ts` 的
`DuelSeatSnapshot`（`app-duel` worktree 的 main 上核对；主 App 仓当前分支还没有 duel 目录）：

```ts
interface DuelSeatSnapshot {
  round: number;
  roles: (string | null)[];   // 固定 4 格（TABLE_ROLE_SLOTS = 4），空位是 null（不是空串）
  scene: string | null;
  items: { roleCardId: string; itemCardId: string }[];
  hand: string[];             // ★ App 本机事实，服务端不存
  trash: string[];            // ★ 同上
}
```

结论：四个字段**都必有**（App 类型不是可选）；空位是 `null`；`roles` 固定 4 格；
`scene` 可空；`items` 元素 `{ roleCardId, itemCardId }`。服务端只存前四个 + 内部卡组指纹。

## 2. 过程（按时间）

1. **接手时先查工作区**：`server`（main）只有别人 WIP 的 `src/knowledge/support-kb.md`（没动）；
   真正动手的是独立 worktree **`server-seat-table`**（分支 `feat/duel-table-seats`，基于
   `origin/main` 9b805e9）。上个 agent 在这里留下了 5 个文件的**未提交**改动（424 行）——
   没提交、没测试、没文档、没 notes。本轮把它按任务逐条复核后**补齐**，不是从零重写。
2. **核对 App 契约**：读上表 `DuelSeatSnapshot`；确认 `TABLE_ROLE_SLOTS = 4`、
   `player.table.scene?.id ?? null`、`equipment[].item.id` 的翻译（`duelSeatSnapshotOf`）、
   `restoreDuelSeat` 的严格性（认不出整份不还原）。服务端字段名与四字段形状照它写。
3. **复核上个 agent 的实现**（config/model/routes/两个 service），逐条对任务；发现并修了两个真 bug：
   - `setSeatTable` 用位置操作符 `members.$.seatTable` 写库，但查询里同时有 `members` 与
     `rounds` 两个数组条件 —— 实测第二个成员写入时**写进了第一个成员的 `seatTable`**
     （回包 200，本人读回 null，零症状的数据串位）。改成**显式 `arrayFilters: [{"m.userId": userId}]`**
     的 `members.$[m].seatTable`（与 `submitEntry` 两条路同一写法）。
   - 成员 schema 里 `seatTable` 带 `default: null`：经典房**也被写上一格 null**，
     既有反证测试 `tests/gameRoom.spec.js`（成员只有 id / ready / hp / deck / joinedAt）当场红。
     去掉 `default`，经典房成员文档里连这一格都没有（读侧 `!stored` 照旧当空桌）。
   - 新增回归测试「两个成员各写各的 → 各读各的」钉住第一个；第二个由既有 `gameRoom.spec.js` 钉住。
4. **测试**：新增 `tests/gameDuelSeatTable.spec.js` 29 条（见 §4）。
5. **契约文档**：`docs/api-contract.md` 改六处：房间文档字段、观众写矩阵、回合端点表、
   交片请求体（可选 `seatTable`）、回合快照的 duel 字段说明、duel 一节新增
   「段内桌面快照（`seatTable`，2026-11-29 补）」+ 重连四样 + 测试清单。
   新的段内桌面快照子节里贴了任务给的 JSON 原文，并写明与 App `duel/tableSnapshot.ts` 逐字一致、
   改一处要同步。`PROJECT_STRUCTURE.md` 加了一条文件职责与一条更新记录。
6. **验证**：聚焦 spec 29/29 绿（`node node_modules/jest/bin/jest.js tests/gameDuelSeatTable.spec.js --runInBand`，
   exit 0）；全量 `npm test` 结果见 §5。
7. **交付**：commit → push `feat/duel-table-seats` → 开 PR（**不 merge**：main push 即部署）→ CI 绿。
   见 §6。

## 3. 实现要点（为什么这么做）

- **存哪**：`gamerooms.members[].seatTable`（房间文档里内嵌，与 `members[].deck` 同一层）。
  每人**当前段**一份；不做每回合数组（`round` 已在快照里，历史桌面没有读的需求；段末清台后
  旧的那份读的时候按段号作废，不写迁移、不删库）。
- **形状**：`{ round, roles:[string|null ×4], scene:string|null, items:[{roleCardId,itemCardId}] }`
  + 内部 `deckId` / `deckHash`（写入那一刻成员卡组的指纹；**不对外下发**）。
  `parseSeatTable` 是**唯一形状入口**（PUT 与交片体共用）：`null` = 清空；坏形状
  `400 BAD_SEAT_TABLE` + `reason`（bad-shape / bad-round / bad-roles / bad-scene / bad-items /
  too-many-items）；`TABLE_ROLES=4`、`TABLE_ITEMS_MAX=16` 防呆上限（写在房间文档里，不封顶就是
  一条能撑大文档的写路径。16 = 4 角色 × 每角色 3 张 + 4 格余量）。
- **写入**：整份覆盖（App 每摆/拆一张卡发一次整桌；增量在并发下会拼出没有对应状态的桌子）。
  两条路：
  - `PUT /api/game/rooms/:code/rounds/seat-table`：观众闸 → 成员 → 经典房 `NOT_DUEL` →
    `ROUND_NOT_FOUND` → 形状 → 段号 → 原子写（`rounds: {$size: 当前段}` 与 next 的 push 互斥）；
    不广播 SSE（桌面是私有状态，别人读到 null，推一轮整桌快照只是噪音），只刷 `lastSeenAt`；
  - `POST .../rounds/entries` 里可选 `seatTable`：与交片**同一次原子更新**（交的片与这一桌卡
    是同一刻的事实）；不带这个键 = 库里的不动（`undefined` 与 `null` 是两件事）；段号不符整发拒
    （交片也不落库）。
  - 经典房：交片体里的 `seatTable` **整份忽略**（形状坏了也不 400 —— 新玩法的字段不该把老玩法
    挡在门外，与 `deck` 同一条纪律）。
- **读**：房间快照（`GET /rooms/:code`）与回合快照（`GET .../rounds/current`、交片/点赞/投票/阶段
  的回包）里，duel 房多一格 `seatTable`，值只看**看的人自己**：`gameRoom.seatTableViewOf(member, round)`
  是**唯一判据**（两个快照共用）。四种情况回 `null`、不报错：
  ① 没存过/被清空；② 段号不是当前段；③ 成员卡组认不出（没有卡组 / `checkStoredDeck` 不过 /
  卡组指纹与写入那一刻不同）；④ 落库形状坏了（roles 不是 4 格 / items 缺字段）。
  「这张卡在不在卡组里」服务端判不了（没有卡目录），那一层在 App `restoreDuelSeat`。
- **经典隔离**：快照里 classic **不出现这个键**（不是 null）；写端点 `409 NOT_DUEL`；
  交片体整份忽略；DB 里经典成员**连 `seatTable` 这一格都没有**（schema 刻意不给 `default` ——
  给了 `default: null` 的话每个经典房成员都会被写上一个 null，`tests/gameRoom.spec.js` 的
  「成员只有 id / ready / hp / deck / joinedAt」反证会当场抓到）。
- **不改的东西**：经典规则、游客闸、账号模块一个字没动；没有打印 / 提交任何密钥。

## 4. 测试（`tests/gameDuelSeatTable.spec.js`，29 条）

- 写入 → 回包 / `rounds/current` / 房间快照三处一致；`null` 槽位落库仍是 `null`；对外只有四个字段。
- 交片体里的 `seatTable` 与交片同一次写入；不带的重交不碰库里那一份。
- 旧段号：PUT 与交片两条路都 `409 STALE_TABLE`，PUT 不动库里那一份，交片整发拒。
- 翻段之后旧桌面读回 `null`（200 不报错）；新段写入照常；旧段再写 409。
- 只给本人：其他成员 / 观众 / 路人读不到；观众 PUT `403 SPECTATOR_NOT_ALLOWED`；
  两个成员各写各的互不覆盖（钉住位置操作符 bug）。
- 经典房：房间/回合快照**没有** `seatTable` 键；PUT `409 NOT_DUEL`；交片体带合法或坏形状都照常交片。
- `null` 合法清空（PUT 与交片两条路）。
- 14 种坏形状：`400 BAD_SEAT_TABLE` + `reason`，库里那一份不动；交片体坏桌面整发拒。
- 卡组指纹漂了 / 存量脏数据（roles 不是 4 格）→ 读回 `null`，不 500，房间照常可读。
- 没开回合时 PUT → `404 ROUND_NOT_FOUND`。

## 5. 验证记录

- 聚焦：`node node_modules/jest/bin/jest.js tests/gameDuelSeatTable.spec.js --runInBand`
  → **29 passed / 29 total**，exit 0（2026-11-29）。
- 相关既有套件（逐个跑、`--testTimeout=60000`；这台 Windows 机单进程跑全量会中途崩，
  见 `test.yml` 文件头）：
  - `gameRoom.spec.js` 45 passed（★ 两个 bug 修好后从 44/45 变全绿）
  - `gameDuel.spec.js` 26 passed
  - `gameRound.spec.js` 31 passed
  - `gameRoomStream.spec.js` 16 passed
  - `gameHistory.spec.js` 9 passed
  - `gameScoring.spec.js` 12 passed
- 本地全量 `jest --runInBand`：这台 Windows 机中途崩（与仓库既有记录一致）；崩之前跑到
  `support.spec.js` 的一条失败是**行尾伪差异**（`core.autocrlf=true` 检出 CRLF：
  `selectKnowledge` 13337 字 vs 限 13200；同一份文本去掉 `\r` 是 13198 字 —— Linux CI 上会是 LF，
  这条会绿，且本次改动没碰知识库）；`chatMemory.spec.js` 一条是 `beforeEach` 5 秒超时（机器负载）。
  全量结论以 PR 的 `test` workflow 为准。
- CI：PR 上 `test` workflow（`.github/workflows/test.yml`）跑全量 jest + Redis 分支正证；
  结果见 §6。**没有 merge**（合并即部署，任务明确不许）。

## 6. PR / CI

- 分支：`feat/duel-table-seats`（基于 `origin/main` 9b805e9）。
- PR：**#168** —— https://github.com/TianbinLiu/ideahub-server/pull/168
  （**不 merge**：合并到 main 即自动部署，任务要求开好 PR 就停）。
- CI：**绿**。`test` workflow run
  [46377353464](https://github.com/TianbinLiu/ideahub-server/actions/runs/46377353464)
  （head `ba13489`）→ `jest` **pass（6m4s）**，run `conclusion: success`（2026-11-30T08:01:03Z）。
  **没有 merge**（合并到 main 即自动部署，任务要求开好 PR 就停）。

## 7. 风险 / 没做（有意）

- 服务端不存 `hand` / `trash`（本机事实）；重连的手牌仍由 App 用 `roomCode+playerId+round`
  种子重发，桌面靠 `seatTable` 补。
- 「卡 id 真不真 / 在不在卡组」服务端判不了（没有卡目录）；服务端只保证「这个人、这一副卡组、
  这一段摆的」，语义上的整桌校验在 App。
- 写端点不判 `phase`：在展映/投票阶段写桌面也收（只给本人读、不影响计分与别人；App 不会这么发）。
- App 侧接入（段内每次摆/拆卡调 PUT、重连读 `seatTable` 并 `restoreDuelSeat`）不在本仓/本 PR。
- 桌面不广播 SSE：本人下一次轮询 / 自己那一发回包即可看到；别的成员看不到（本来就读不到）。
