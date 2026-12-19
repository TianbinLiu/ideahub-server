# 注册第二层 OTP 生产开通记录（2026-12-02）

> **后续状态（2026-12-18）**：生产 `REGISTER_REQUIRE_OTP=on`，能力位为 true；App 2.90 / versionCode 102 已发布并消费该能力位。Resend webhook #170 已合并部署，但生产 `RESEND_WEBHOOK_SECRET` 尚未配置，退信回连与 App 提示暂不可用。本文件后续章节保留开通当日快照。

> 授权：主人批准在生产把 `REGISTER_REQUIRE_OTP` 打开为 `on`，并从服务端日志确认邮件通道能不能发信。
> 纪律：只动这一个 env 键；不打印任何密钥 / 密码 / SMTP 凭据；不改代码、不合并 PR、不重启应用以外的服务。
> 本文只记**键名**与**结论**，全文不含任何 env 值（唯一例外是本次要改的开关值 `on` 本身，它不是密钥）。

## 0. 生产现状（改动前）

- 主机：`8.217.8.225`（`deploy`，BatchMode）；应用目录 `/var/www/ideahub-server`；pm2 cluster 两实例（id 0 / 1）。
- 线上代码：`8283510 chore(oauth): 触发一次重新部署，验证回跳地址不带斜杠`（= 含 PR #169 注册加固那一版）。
- `.env`：`-rw------- deploy deploy`，91 行。
- **`REGISTER_REQUIRE_OTP` 改动前不存在**（`grep -c '^REGISTER_REQUIRE_OTP=' .env` = 0），
  即第二层按缺省 **关**；`REGISTER_*` 前缀的键一个都没有。
- 邮件相关键名（**只列名，不列值**）：`EMAIL_PROVIDER`、`EMAIL_FROM`、`RESEND_API_KEY`、`TAKEDOWN_NOTIFY_EMAIL`；
  验证码相关：`OTP_PEPPER`、`OTP_TTL_MINUTES`、`OTP_MAX_ATTEMPTS`、`OTP_RESEND_COOLDOWN_SECONDS`。
  （非密钥项事后核对：`EMAIL_PROVIDER=resend`、`EMAIL_FROM=no-reply@ideahubs.org`、`OTP_TTL_MINUTES=10`；`RESEND_API_KEY` 非空，只数了条数。）

## 1. 开前备份

- 备份文件：**`/var/www/ideahub-server/.env.bak-20261202`**（`cp -p`，权限 `-rw-------` 随原文件）。
- 校验：`.env` 与备份 `md5sum` 一致（`5c77683b…`），91 行 —— 备份即改动前的原文。

## 2. 改 env（只动一个键）

先落到 `/tmp` 再 `diff`，确认差异**恰好一行**才写回原 inode（`cat tmp > .env`，保住 600 权限与属主）：

```
91a92
> REGISTER_REQUIRE_OTP=on
```

- 写入后：`diff .env.bak-20261202 .env` 仍是上面那一行；`.env` 92 行，权限仍 `-rw-------`；
  新 md5 `6e0c8cf8…`。键名清单只多出 `REGISTER_REQUIRE_OTP=`，**其余一行未动**。

## 3. 重启

**没有**跑 `deploy.sh`（它第 26 行 `git reset --hard origin/main`，会把未合并的文档带上；还要 `npm install`）。
只执行 deploy.sh reload 段里那一条（`deploy` 用户、应用目录下）：

```
pm2 reload ecosystem.config.js --update-env
```

- 结果：`[PM2] Applying action reloadProcessId on app [ideahub-server](ids: [0,1])`，两个实例各自 ✓；零停机滚动替换。
- 重载后重启计数 0 号 205 → **206**、1 号 198 → **199**，两实例 `online`，无重启循环。
- 启动日志（out.log）干净：`injected env (60) from .env`（改前是 59 —— 就是新增的那一个键）、
  Redis / Cloudinary / MongoDB 连接正常、`Server listening on http://127.0.0.1:4000`、1 号实例照旧跳过 worker。
- `GET /api/health` → 200。`error.log` 0 行。

## 4. 能力位核对（三次）

`GET https://api.ideahubs.org/api/auth/capabilities`，每次带随机查询串绕 CDN（响应 `cache-control: DYNAMIC`，
本机出口 `region=GLOBAL, country=US`）：

| 次序 | HTTP | registerRequiresOtp |
|---|---|---|
| 改动前 基线 | 200 | **false** |
| 第 1 次 | 200 | **true** |
| 第 2 次 | 200 | **true** |
| 第 3 次 | 200 | **true** |

（探测邮件之后又读了一次，仍 `true`。）

## 5. 邮件通道探测（**只发一封**）

一次 `POST /api/auth/email/register/start`：

```json
{"email":"e2e-otp-probe@e2e.invalid","username":"e2e_otp_probe_20261202","password":"<一次性假值>"}
```

- 响应：**HTTP 200 `{"ok":true}`**。
- 服务端日志：`out.log` 探测后**无新增行**，`error.log` 仍 0 行；两个日志里 `RESEND` 命中数 **0/0**。
- 数据库旁证（只读，只取 target/purpose/时间，不取 `codeHash`）：`otptokens` 里恰好 **1 条**
  `{"target":"e2e-otp-probe@e2e.invalid","purpose":"email_register","usedAt":null,`
  `"createdAt":"2026-12-02T04:17:00Z","expiresAt":"2026-12-02T04:27:00Z"}` —— 请求确实打到了源站并走完发码那一步。
  （该行由 `expiresAt` 的 TTL 索引自动清理，无需人工删。）

**判断通道可用的依据**（不是"没报错"这种空话）：

1. `services/email.service.js` 只有三种出口：`provider==="dev"` → 打 `[DEV EMAIL OTP]` 并把 **code 明文**写进 out.log；
   `provider==="resend"` → 调 `https://api.resend.com/emails`，**非 2xx 就打 `[RESEND] send failed` 并抛 400**；
   其它值 → 直接抛 `Unsupported email provider`。
2. 本次拿到的是 **200 `{"ok":true}`**，而 controller 是 `await sendEmailOtp(...)` 之后才 `res.json({ok:true})` ——
   只有 Resend 返回 **2xx**，这个 200 才出得来（失败会变 400）。
3. 同时 out.log 里 **没有** `[DEV EMAIL OTP]`（证明 `EMAIL_PROVIDER` 真是 `resend` 而不是 dev），
   也 **没有** `[RESEND] send failed`，`error.log` 全空。

⇒ 结论：**服务商（Resend）已受理**这件邮件，即 API key 有效、`EMAIL_FROM` 域名被账号允许、出网正常。
⇒ **但"受理"不等于"送达"**：收件域 `e2e.invalid` 是 RFC 2606 保留域、永远收不到信，Resend 侧稍后会判 bounce。
这条通道能证明的是"发得出去"，不能证明"进得了用户的收件箱"。

## 6. 一致性核对（`check:config`）

在 `/var/www/ideahub-server` 下：

- `NODE_ENV=production npm run check:config` → **✅ 配置自检通过（NODE_ENV=production）**（`on` 是合法值）。
- 反向用例（**不改文件**，用进程环境变量临时覆盖 .env 的值，dotenv 默认不覆盖已存在的环境变量）：
  `NODE_ENV=production REGISTER_REQUIRE_OTP=bogus npm run check:config` →
  **❌ 配置自检未通过**：`- REGISTER_REQUIRE_OTP 写了认不出的值（"bogus"）：只认 on/off（也接受 true/false、1/0、yes/no）`。
  ⇒ 写错值确实会被 `config/preflight.js` 拦住、拒绝启动；且 `utils/registerPolicy.parseSwitch` 对认不出的值一律当 false（安全方向）。

## 7. 影响面核对：谁在用被这道闸拦住的 `POST /api/auth/register`？

这一点决定了开闸会不会把线上注册打挂，所以单独核了一遍：

- 服务端闸门：`REGISTER_REQUIRE_OTP=on` 时 `controllers/auth.controller.js` 的 `register()` 缺 `code` → **403 `OTP_REQUIRED`**，
  但 `POST /api/auth/email/register/verify`（两步式）**不受影响**。
- **当时的 App（`app` 仓 main，versionCode 98 / 2.86）**：注册只走 `emailRegisterStart` → `emailRegisterVerify` 两步式
  （`src/api/auth.ts`），全仓**没有** `/api/auth/register` 调用；密码直连注册 2026-10-15 已删（零调用方）。
- **官网（`client` / `client-companion`）**：同样只用 `/api/auth/email/register/start` 两步式，无 `/api/auth/register`。
- 当时 App 侧读 `registerRequiresOtp` 的那一版还在**未合并**的分支 `feat/app-otp-register`（worktree `app-otp`）；
  已发版 App 不读这一位 —— 但它本来就走两步式，**不依赖这一位也能注册**。

⇒ 开闸**不会打断现有客户端注册**；它关掉的是「绕开验证码直接打一步式注册接口」这条旁路。
⇒ 唯一理论风险：2026-10-15 之前的老包（当时还有密码直连注册）若还有人在用，用邮箱注册会拿 403 `OTP_REQUIRED`。
按强制更新与留存情况判断影响可忽略，但记在这里。

## 8. 结论与遗留

- 开关：**已开**（`REGISTER_REQUIRE_OTP=on`），能力位 `registerRequiresOtp` 三次均为 `true`，无需回滚。
- 回滚方法（万一要退）：`REGISTER_REQUIRE_OTP=off` 写入 `.env`（或直接 `cp .env.bak-20261202 .env` 回到今晚改前状态）
  → `pm2 reload ecosystem.config.js --update-env`；`off` 同样过 `check:config`。
- **"通道确认可用"还差的三步**（都不在本次授权范围内）：
  1. 用**真实能收信的邮箱**发一次，确认收件箱里真有那封验证码邮件（本次只证明服务商受理）；
  2. 到 Resend 控制台看该邮件事件是不是 `delivered`（顺带看 `e2e.invalid` 这封是否被判 `bounced`）；
  3. **当时 bounce / 投诉回调没有接（现已接代码）**：PR #170 后来加入并部署了 Resend webhook；截至 2026-12-18 因生产 signing secret 尚未配置，退信对服务端仍不可见。
- 另外记一笔：本次只发了一封探测信（`e2e.invalid`），未对任何真实用户邮箱发信。
