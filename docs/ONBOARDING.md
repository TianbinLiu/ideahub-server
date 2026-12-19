# 新成员上手 — ideahub-server

目标：**装好工具 → 克隆 → 能跑起来 → 能提交**。

⛔ 动手前先读 [`../AGENTS.md`](../AGENTS.md)，特别是第一条：
**push 到 `main` 会自动部署到生产**，没有人工审批。不要直接往 main 推。

---

## 1. 装什么

| 工具 | 版本 |
|---|---|
| Node.js | 20 LTS 或更高 |
| MongoDB | 本地实例，或问团队要开发库连接串 |
| Redis | 可选。不装会降级到进程内限流计数、工坊对局推送也退回单实例；本地开发够用 |
| Claude Code | `npm i -g @anthropic-ai/claude-code`，或用桌面版 |

Claude Code 会自动读取仓库里的 `CLAUDE.md` 与 `AGENTS.md`，
**克隆完直接在仓库里开 `claude` 就带着项目规则**。
Cursor / Copilot 用户同理，`.cursor/rules/` 与 `.github/copilot-instructions.md` 已在仓库里。

## 2. 克隆并安装

```bash
git clone https://github.com/TianbinLiu/ideahub-server.git
cd ideahub-server
npm install
cp .env.example .env
```

## 3. 填 `.env`

按 `.env.example` 的注释填。**最少需要**：

- `MONGO_URI` —— 本地 `mongodb://127.0.0.1:27017/ideahub`，或问团队要开发库
- `JWT_SECRET` —— 本地随便填够长即可；**生产值绝不要放本地**
- `OTP_PEPPER` —— 同上

`REDIS_URL`（可选）：例如 `redis://127.0.0.1:6379`。配了它，限流计数走 Redis（跨 pm2 实例共享），
工坊对局的 SSE 推送也经 Redis pub/sub **跨实例**；不配则两样都退回进程内（限流变松、推送只覆盖
本实例），服务照常起来。生产（pm2 cluster 2 实例）**必须配**，否则跨实例推送能力位
`/api/ark/health` 的 `gameRoomStreamShared` 恒为 false。

其余（OAuth、邮件、AI、Cloudinary、短信）不填时对应功能不可用，但服务能起来。

`RESEND_WEBHOOK_SECRET`（可选，2026-12-02）：Resend webhook 的**签名密钥**（面板 → Webhooks → 这条 webhook → Signing Secret，`whsec_…`；不是 `RESEND_API_KEY`）。不填 = `POST /api/webhooks/resend` 拒绝一切请求（503），**不会裸跑**；发信本身不受影响。填了之后退信 / 投诉会落 `emailEvents`、打 `[RESEND-EVENT]` 日志，并把 bounced 的验证码 token 标 `deliveryFailed`。生产注册步骤见 `docs/api-contract.md`「Resend 邮件事件回调」。

`FREE_VIDEO_GATE`（可选）：免费档出片限制的应急总开关，缺省开；写 `off` 退回改版前的口径（只有电影级挡免费版）。
规则本身见 `docs/api-contract.md`「视频档位与模型能力」。

`MINIMAX_INTL_API_KEY` / `MINIMAX_API_KEY` / `MINIMAX_REGION`（可选）：MiniMax 国际站 / 中国站的 key 与走哪个站（两把都配必须写 `MINIMAX_REGION`，否则生产拒绝启动）。
真人档两个站都能走；海外的「草稿 / 高清 / 电影级」（MiniMax H3，V2）**只在走国际站时开**（`/api/ark/health` 的 `minimaxV2`），没有单独的开关。
契约见 `docs/api-contract.md`「MiniMax H3（V2）出片」。

`MINIMAX_FAIL_REFUND`（可选）：MiniMax 出片（真人档、H3）受理之后报失败时退不退钱，缺省退；写 `off` 关掉。
方舟那边的失败退款没有开关（方舟只对成功的视频计费）。规则见 `docs/api-contract.md`「扣费」与「失败退款」。

`VIDEO_REGION_GATE`（可选）：出片地区门禁（海外不给 Seedance、MiniMax 只准国际站；受全面制裁的四国都不给），`off` / `observe` / `on`，缺省 `observe`（只记日志不拦，`/api/video/zone` 也照常全报）；写了认不出的值生产拒绝启动。**切 `on` 之前有五件要做完，完整清单在 `docs/api-contract.md`「出片地区」→「切 on 之前」**（`.env.example` 那一节是同一张单子），这里只列名目、别只照这几行做：① 用 App 发版脚本的 `--min-version-code` 把旁加载包的强制更新门槛抬到认得地区拒绝的那一版；② 确认 `/api/minimax/health` 的 `region` 是 `intl`；③ 核地区判得对 —— 当面核 `cf-ipcountry` 伪造不了，并做完源站那一道加固（细节在运维的私有笔记），这一步决定门禁能不能被绕开；④ 主人定已经付过钱的片子上的后续出片（样片第二步、片段重拍、往后延长）豁不豁免；⑤ 海外免费用户留的是 MiniMax H3-Lite · 480P（2026-10-26 已定）：V2（H3）出片要在国际站上开着、带 H3 三档的 App 要铺开，缺一样切下去之后他们一档视频都没有。
`VIDEO_ZONE_FORCE`（只给本机开发）：把每个请求的出片地区钉成 `cn` / `intl` / `blocked`，在美国测境内、在国内测海外；**生产配了它拒绝启动**。
规则见 `src/config/videoRegion.js` 文件头；端点形状、被拦时的回包、等主人拍板的几件见 `docs/api-contract.md`「出片地区」。

⚠️ `.env` 已被 gitignore，**永远不要提交**，也不要把值贴进聊天或文档。
生产密钥一律在服务器上用 `openssl rand -base64 48` 生成。

**工坊对局 · 游戏券（可选，缺省开）**：只有 `GAME_TICKETS` 一个开关（写 `off` 关掉，不用发版）。
数额与规则是**代码常量**（`src/config/gameTicket.js`：每月 6 张、每发出一张、任务加券每天最多 5 张），
不在环境变量里 —— 那是价目表，改数要过评审。带券出片走请求头 `X-Game-Ticket: 1`（或请求体
`payWithTicket: true`），扣一张券、不扣 token，并越过「免费版在 H3 上只能纯文字」那一条；
端点、错误码、能力位（`/api/ark/health` 的 `gameTickets`）见 `docs/api-contract.md`「工坊游戏券」。
⚠ 还没做的：分享 / 邀请的事件源（发券端点今天**只给管理员**）与全站熔断。

**工坊对局 · 房间与匹配（可选，缺省开）**：建房 / 进房 / 准备 / 开局 / 踢人 + 4 人 / 8 人匹配队列。
玩法规则是**代码常量**（`src/config/gameRoom.js`：4 人匹配 = 4 座、8 人匹配 = 8 座、
自定义房 2~8 座且 2 人即可开局、房号 6 位），不在环境变量里；
环境变量只有寿命这一类旋钮，全都有缺省值：`GAME_ROOM_TTL_MINUTES`（等待房 30）、
`GAME_ROOM_PLAYING_TTL_MINUTES`（playing 120）、`GAME_QUEUE_HEARTBEAT_SEC`（排队心跳 90）、
`GAME_QUEUE_MATCH_TTL_MINUTES`（撮合行 10）。总开关 `GAME_ROOMS=off`。
端点、状态机、错误码、能力位（`/api/ark/health` 的 `gameRooms`）见 `docs/api-contract.md`
「工坊对局：房间与匹配」。⚠ 还没做的：跨服、房间里的人的断线重连。

**工坊对局 · 公开房列表 + 观战（可选，缺省开，2026-11-24）**：建房带
`visibility: "public" | "private"`（**缺省 private**），`GET /api/game/rooms` 只列 public、
`createdAt` 倒序、分页；过期 / 0 人 / 满员（缺省 `state=waiting` 时）**不列**。
观战走 `POST /api/game/rooms/:code/spectate`（**不占座**、只写 `spectators[]`、上限 20 =
代码常量 `MAX_SPECTATORS`）与 `.../spectate/leave`（只拉观众行，**与玩家 leave 分开**）；
观众可读房间快照 / `rounds/current` / `rounds/history` / SSE，写操作统一 403
`SPECTATOR_NOT_ALLOWED`（判据 `gameRoom.service.spectatorWriteDenial` 一处）。
两个急停：`GAME_PUBLIC_ROOMS=off`（只关列表 → 503 `GAME_PUBLIC_ROOMS_OFF`）、
`GAME_SPECTATORS=off`（只关进 / 出观众席 → 503 `GAME_SPECTATORS_OFF`，已在席上的人读取照旧）；
能力位是 `/api/ark/health` 的 `gamePublicRooms` / `gameSpectators`。契约见
`docs/api-contract.md`「工坊对局：公开房列表与观战」。⚠ 还没做的：观众聊天 / 礼物 / 打赏、
公开房筛选进阶（人数 / 档位 / 好友 / 游标分页）、观战回放（依赖历史持久化）。

**工坊对局 · SSE 推送（可选，缺省开，2026-11-23）**：`GET /api/game/rooms/:code/stream` 一条长连接
收「房间 / 回合 / 事件 / 结束」的变化：建连即 `snapshot`，之后有变化推 `update`，每 20 秒
`ping` 心跳，错误走 `error`、30 分钟寿命到期走 `end`（都是推完就关）。鉴权支持
`Authorization: Bearer` 与 `?token=` 兜底；每用户同时最多 2 条（超出 429 `TOO_MANY_STREAMS`）。
★★ **有 Redis 时跨实例**：广播总线（`src/services/gameRoomBus.js`）配了 `REDIS_URL` 就走 Redis
pub/sub，pm2 cluster 的另一个实例上的写也能推过来；没有 Redis / 连不上 / 订阅重连中则自动退回
进程内广播（只有本实例能收到）。`/api/ark/health` 的 `gameRoomStream` 只表示「有这条流」，
`gameRoomStreamShared` 才表示「这一刻跨实例通不通」（false = App 别把轮询退路删掉）。
只有两个寿命旋钮：`GAME_STREAM_HEARTBEAT_SEC`（心跳 20）、`GAME_STREAM_MAX_SEC`（单连接寿命 1800）。
帧格式、事件与错误码见 `docs/api-contract.md`「工坊对局：推送（SSE）」。⚠ 还没做的：gzip、
断线重连的续帧 / Last-Event-ID、多机房（Redis 只覆盖同一个实例集群）。

**工坊对局 · 回合引擎（可选，缺省开）**：开局之后每一回合「开回合 → 各自交片 → 全员展映 → 点赞 →
投票 → 服务端算两个榜与扣血 → 下一回合」。规则是**代码常量**（`src/config/gameRound.js`：初始 100 血、
扣血 20/15/10/5 按人数缩放、4/8 人局剩 2 人结束 / 2 人局剩 1 人结束），不在环境变量里；回合数据存在
房间文档的 `rounds[]` 里，过期懒清理删房间时一起没。只有一个总开关 `GAME_ROUNDS=off`（急停回合端点，
不影响房间端点），能力位是 `/api/ark/health` 的 `gameRounds`。端点、错误码与结算公式见
`docs/api-contract.md`「工坊对局：回合引擎」。打完一局（`next` 遇 `GAME_OVER`）时房间会落成 `over`
并写 `winners` / `finishedAt`，任何人读房间快照的 `state` / `winners` 都能判结束与平局。

**工坊对局 · 联机计分（2026-11-28）**：每段交片可带两个可选计分输入 `roles` / `items`（这一段实际
点名的人物卡 / 道具卡数，缺省 0；老客户端不发也照常交片）；`rounds/settle` 的结算榜每行带这两个数，
并下发 `settlement.phaseScores` —— **到这一回合为止**每段一条的段分账本（App `PhaseScore` 同形：
`playerId` / `seconds` / `roles` / `items` / `likes` / `votes` + 五项分项 + `total`），段分由服务端算好，
App 的联机实时排行榜直接吃、不再自己重算。系数唯一出处是 `src/config/gameScoring.js`（与 App
`src/studio/game/scoring.ts` 逐字一致，文件头写着"改一处要同步"）；账本从落库的结算榜**现算**，
不另存段分。形状见 `docs/api-contract.md`「段分账本 `phaseScores`」。

**工坊对局 · 创意对对碰（duel，可选，缺省开，2026-11-29）**：新玩法 `duel4` / `duel8`（与
`match4` / `match8` **分池**）：玩家预选一套 40~50 张的卡组，一局 **6 段 × 10 秒**，每段发 5 张手牌；
**没有金币 / 利息 / 商店 / 事件回合 / 风格选择，也没有 HP / 扣血 / 淘汰**；段分公式与券与经典
**同一套**。规则是**代码常量**（`src/config/gameDuel.js`：6 段、每段 5 张、40~50 张、人物 ≥3、
场景 ≥1、8 个 `BAD_DECK` 原因码），不在环境变量里；服务端**没有卡目录**，卡组是客户端报上来的
元数据（只落元数据 + 三个卡种计数，不留卡 id 清单）。回合数据仍在房间文档的 `rounds[]` 里。
只有一个急停 `GAME_DUEL=off`（`/queue` 与 `/rooms` 收 duel 模式回 503 `GAME_DUEL_OFF`，
**已经在打的对对碰局照旧**），能力位是 `/api/ark/health` 的 `gameDuel`（老服务端没有 → App 藏入口）。
端点 / 卡组形状 / 8 个原因码 / 结算差异见 `docs/api-contract.md`「工坊对局：创意对对碰（duel）」。

**工坊对局 · 回合间事件（可选，缺省开，2026-11-23）**：第 2/4/6 回合结算之后的三选一**由服务端出题**
（同一房间同一回合所有人看到同一个事件；之前只在本机跑，跨端会对不上）。事件表 / 触发回合 /
确定性抽选 / 效果拆分是**代码常量**（`src/config/gameEvent.js`，与 App `rules.GAME_EVENTS` 同口径）：
`effects.server` 只有 `hp`（由服务端落库，App 不要再应用一次），金币 / 模型档位 / 道具上限 /
免费刷新在 `effects.client` 里原样交给 App 本地落。只有一个总开关 `GAME_EVENTS_API=off`（急停
`/rounds/events*`，不影响回合端点），能力位是 `/api/ark/health` 的 `gameEvents`。端点、响应形状、
错误码见 `docs/api-contract.md`「工坊对局：回合引擎」→「回合间事件」。

> **与 App 单机口径的差异（2026-12-18，产品待决）**：App 单机为 8 回合、第 1/2 回合走事件；server 联机经典仍在第 2/4/6 回合结算后触发事件，且没有 8 回合硬上限。主人确认现阶段保留联机行为；是否对齐需另行拍板。
⚠ 还没做的：断线重连 / 超时自动推进、总回合上限（今天打到只剩胜者名额为止）。

**工坊对局 · 历史回合 / 战绩（可选，缺省开，2026-11-24）**：`GET /api/game/rooms/:code/rounds/history`
把一局的**全部**回合（交片 / 两个计数 / 结算榜）与按人累加的战绩（`summary`）一次读全 —— App 的
「战绩 + 每回合影片回放」不用再拼房间快照。只读、没有新存储（数据仍在房间文档的 `rounds[]` 里，
房间过期被懒清理 = 历史一起没）。口径：`wins` = 综合名次第一的次数、`likesTotal` / `votesTotal` =
全回合累加、`bestRound` = 名次最好的一回合（详见契约）。只有 `GAME_HISTORY=off` 一个急停
（历史端点 503 `GAME_HISTORY_OFF`，其余回合端点照常；`GAME_ROUNDS=off` 时先回 `GAME_ROUNDS_OFF`），
能力位是 `/api/ark/health` 的 `gameHistory`。⚠ 还没做的：历史持久化到独立集合（跨房间战绩 /
公开回放）、观战。

**老师人格（tutor，可选，`TUTOR_ENABLED=true` 才挂）**：变量名见 `.env.example` 末尾那一组（`TUTOR_AI_MODEL_TEACH` / `TUTOR_AI_MODEL_CHEAP` / `TUTOR_MATERIAL_MAX_BYTES` / `TUTOR_TEXT_JSON_LIMIT` / `TUTOR_ALLOW_DEMO` / `TUTOR_WORKER_POLL_MS`）。开了要有 `AI_API_KEY` 与 Cloudinary 三项，`npm run check:config` 会拦「开了却没配齐」。契约在 `docs/api-contract.md`「老师人格（tutor）」，核心纯函数在 `src/tutor/core/`（从 tutor 仓同步的生成物，别手改）。

## 4. 跑起来

```bash
npm run dev          # 默认 http://127.0.0.1:4000
curl 127.0.0.1:4000/api/health
```

服务只监听 `127.0.0.1` 是刻意的（公网流量走 nginx）。本地调试够用；
需要局域网访问再临时改，**不要把 `0.0.0.0` 提交上去**。

## 5. 提交前

```bash
npm test              # jest --runInBand，必须全绿
npm run check:config  # 配置自检
```

⚠️ 不要写成 `npm test | grep xxx && git commit` —— 退出码会被 grep 吃掉，
测试失败也照样提交（真踩过）。要判成败就分开跑。

按铁律二：用 `git add <具体路径>`，不要 `git add -A`
（本仓工作区里有一个不该提交的未跟踪目录）。

## 6. 发布

**开分支 → 自测 → 合并到 `main`。合并那一刻 GitHub Actions 就会部署到生产。**

`deploy.sh` 会：拉最新代码 → `npm ci` → 配置自检（不过就中止，不重启任何东西）
→ pm2 cluster 零停机 reload → 健康检查探 10 次（探不通则以非零码退出）。

请在你能盯着的时段合并，不要下班前顺手合。

---

## 另外两个仓库

```bash
git clone https://github.com/TianbinLiu/ideahub-client.git   # 官网
git clone https://github.com/TianbinLiu/ideahub-app.git      # 安卓 App
```

三者独立部署、通过 HTTP 契约耦合。改接口形状前先看另外两仓怎么解析的。

## 第一天建议读的

1. [`../AGENTS.md`](../AGENTS.md) — 铁律，必读
2. [`../CLAUDE.md`](../CLAUDE.md) — 目录、命令、容易踩的坑
3. [`../PROJECT_STRUCTURE.md`](../PROJECT_STRUCTURE.md) — 文件职责与关联
4. [`../SECURITY_HARDENING.md`](../SECURITY_HARDENING.md) — 线上已做了哪些加固、还差什么

## 卡住了怎么办

先看 `CLAUDE.md` 的「容易踩的坑」表。不在表里而你解决了 ——
**把它补进那张表再提交**，这是铁律九。
