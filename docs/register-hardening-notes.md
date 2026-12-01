# 注册加固进度笔记（2026-11-30）

> 每次完成一小步就追加一节，防再崩丢进度。下一位接手的人从这里看起。
> 主检出的 `src/knowledge/support-kb.md` 是别人的 WIP，本轮**不碰**。

## 0. 起点与现状（21:40 核对）

- 仓库：`ideahub-server`；工作目录：worktree `server-register-hardening`，分支 `feat/register-hardening`，
  基线 = `origin/main` = `834cbe3`（已 `git fetch`；分支尚未推到远端，远端无同名分支、无对应 PR）。
- ★ **上一轮崩溃并非"什么都没留下"**：这个 worktree 里有未提交的改动（agent-109 于 21:23–21:24 写出）——
  `src/controllers/auth.controller.js`、`src/middleware/rateLimit.js`、`src/routes/auth.routes.js`、
  `src/utils/errorCodes.js`、`src/config/preflight.js`，以及两个未跟踪新文件
  `src/middleware/registerRateLimit.js`、`src/utils/registerPolicy.js`。没有 commit、没有测试、没有文档。
- 处置：**保留并逐行核对**这些草稿（方向与需求一致），按本轮需求修正，另补测试 / 文档 / 提交 / PR。
  不推倒重来，是为了不再花一遍时间；但每一处都重新验证过（见下面各节）。

## 1. 需求对照与关键决定

- 第一层限流**复用既有** `middleware/rateLimit.js`（Redis Lua 桶 + 进程内回退 + Retry-After），
  只新增 `middleware/registerRateLimit.js` 定义两道窗口；不另造一套。
- env 名字按本轮要求统一为 **`REGISTER_RATE_IP_HOUR`（默认 5）/ `REGISTER_RATE_IP_DAY`（默认 10）**；
  草稿里的 `REGISTER_RATE_HOURLY_MAX` / `REGISTER_RATE_DAILY_MAX` 与更早文档里的 `REGISTER_RATE_MAX`
  都不再读取（旧名 30/小时正是这次要收紧的对象，留着别名会让生产"配了旧名就回到 30"）。
- 计数口径：**两道都按"注册请求次数"计**（不是成功建号数）。User 表没有注册 IP 字段，事后无法
  区分"这个 IP 今天建了几个号"；按请求计更严、顺带挡住拿无效请求试探。代价：同一出口 IP 的
  失败尝试也占额度 → 用 `REGISTER_RATE_IP_HOUR/DAY` 往大调（已写进 .env.example 与契约）。
- 超限：HTTP 429，`code: "REGISTER_RATE_LIMITED"`，`Retry-After` 头 + `details.retryAfter`（秒）两者都给，
  `message` 用注册专用的人话；与登录/通用接口的 `RATE_LIMIT_EXCEEDED` 分开。
- 同邮箱/用户名重复仍 **409**（沿用状态码语义），只把裸 `Error` 换成 `AppError{code:"DUPLICATE"}`，
  免得客户端拿到「409 + SERVER_ERROR」这种对不上的组合。
- 第二层 OTP：`REGISTER_REQUIRE_OTP`（默认 off，on/off 解析一处：`utils/registerPolicy.parseSwitch`），
  开启后 `POST /api/auth/register` 必须带 `code`；缺码 403 `OTP_REQUIRED`，验码复用
  `services/otp.service.verifyOtp` + `/api/auth/email/register/start` 同一个 `email_register` purpose。
  能力位 `GET /api/auth/capabilities` 加 `registerRequiresOtp`。
- 默认关、打开是运维决策；`config/preflight.js` 对"写了但认不出的开关值"报配置错误（不能静默当关）。

## 2. 待办

- [x] 对齐 env 名、补 .env.example / SECURITY_HARDENING / api-contract / PROJECT_STRUCTURE
- [x] 新 spec：限流命中（小时 + 天）、409、OTP 关/开、能力位
- [x] 目标 spec 绿（17 条：7 + 10）
- [ ] 既有相关 spec 回归（usernameUnique / guest / preflight / security / points）
- [ ] 全量 `npm test` 绿（本机 Windows 全量可能中途崩，见 CI 文件头；以 CI 为准）
- [ ] commit → push → PR（不 merge）→ CI 绿

## 3. 实现落点（2026-11-30 21:58）

- `utils/registerPolicy.js`：`REGISTER_RATE_IP_HOUR`（默认 5）/ `REGISTER_RATE_IP_DAY`（默认 10）/
  `parseSwitch` / `registerRequiresOtp`（默认 false）/ `REGISTER_OTP_PURPOSE = "email_register"`。
  `REGISTER_RATE_MAX`（旧文档 30/时）与草稿里的 `REGISTER_RATE_HOURLY_MAX/_DAILY_MAX` **不再读取**。
- `middleware/registerRateLimit.js`：复用 `rateLimit`，两道窗口（scope `register:hour` / `register:day`），
  超限 429 `REGISTER_RATE_LIMITED`，`Retry-After` + `details.retryAfter` 都给。
- `middleware/rateLimit.js`：只加 `code` / `message` 两个可选项（默认值与原字面量逐字相同）与
  `RATE_LIMIT_IN_TEST` 测试口子（默认不设；只在 `tests/registerRateLimit.spec.js` 里出现）。
- `controllers/auth.controller.js`：OTP 缺码 403 `OTP_REQUIRED` / 有效码走 `verifyOtp` / 建号写
  `emailVerified:true`；重复注册 409 改带 `code:DUPLICATE`；`getAuthCapabilities` 加 `registerRequiresOtp`。
- `routes/auth.routes.js`：`...registerRateLimit()` 叠在 controller 前。
- `utils/errorCodes.js`：加 `RATE_LIMIT_EXCEEDED`（值不变，收进枚举）/ `REGISTER_RATE_LIMITED` / `OTP_REQUIRED`。
- `config/preflight.js`：`REGISTER_REQUIRE_OTP` 写了认不出的值 → 配置错误。
- 文档：`docs/api-contract.md` 新增「注册加固（2026-11-30）」+ 两行表格；`.env.example` 新增该块；
  `SECURITY_HARDENING.md` 限流阈值换成新 env 名；`PROJECT_STRUCTURE.md` 加 `registerRateLimit.js` 与更新记录。
- 测试：`tests/registerRateLimit.spec.js` 7 条 + `tests/registerHardening.spec.js` 10 条，单独跑均绿
  （Windows 上两文件同进程跑过一次 mongod 退出崩 0xC0000409 的瞬时故障，重跑即绿；CI 在 Linux 上）。

## 4. 提交与 PR（22:00）

- 分支 `feat/register-hardening` 已推 origin；PR **#169**（base `main`，**未 merge**）：
  https://github.com/TianbinLiu/ideahub-server/pull/169
- 本地回归（`--testTimeout=120000`，Windows mongod 启动慢）：registerRateLimit + registerHardening +
  usernameUnique + preflight + security + guest + points = **7 套件 / 117 条全绿**。
- CI 的 `test` workflow 会跑全量 jest；结论以 PR 页为准（本文件不再随 CI 结果改动，免得为记一行再触发一轮）。
- 纪律复查：主检出的 `src/knowledge/support-kb.md` 未动；本 worktree 提交后干净；没有密钥进仓、没有改生产 env。

