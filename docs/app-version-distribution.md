# App 版本分布与「注册强制 OTP」的影响面（2026-12-02，只读排查）

> 结论先行；**全程只读**：没改代码、没改配置、没重启服务、没写库、没发任何内容。
> 脚本：[`scripts/report-app-versions.js`](../scripts/report-app-versions.js)。

## 0. 结论（TL;DR）

1. **拿现有的日志量不出版本分布**：服务端把 `X-App-Version` 解析到 `req.appVersion` 之后**没有任何一行日志写它**；
   nginx 的 `log_format`（`upl`）里也没有 `$http_x_app_version`，而且 nginx 日志 `root:adm 640`，`deploy` 读不了。
   这是「数据不存在」，不是脚本算错——`node scripts/report-app-versions.js --probe` 在今天的生产日志上就是 0 条带版本的请求行。
2. **但「老包会 403」这个前提不成立**：把 `/var/www/ideahub-server/releases/` 里的 APK（2.33～2.62 全扫 29 个、
   2.63～2.89 抽样 6 个、2.90 全扫，共 36 个；缺 2.34）的 JS 资源包扫了一遍——**2.33～2.89 没有任何一版调用 `/api/auth/register`**，
   它们注册走 `POST /api/auth/email/register/start` + `POST /api/auth/email/register/verify`，**不受 `REGISTER_REQUIRE_OTP` 影响**。
   第一个调用 `/api/auth/register` 的包是 **2.90（versionCode 102，2026-12-01 发布）**，它同时带 `registerRequiresOtp`（2 处），
   服务端开闸后它会自动切两步式。
3. 所以：**开 OTP 对存量 App 的影响 ≈ 0**。要留意的只有两处：
   ① 2.90 用户如果在本轮开闸**之前**已经探过能力位（App 打开注册页时探一次），第一次提交会拿到 `403 OTP_REQUIRED`——
   2.90 的代码认这个码并自动切到两步式，用户再点一次即可，不是死路；
   ② 非 App 的调用方（测试脚本、运维 curl）打 `/api/auth/register` 不带 `code` 会 403。
4. **versionCode 门槛要修正**：`2.63 = 75`、`2.51 = 63`（`versionCode = minor + 12`，见 §2 复现）。
   brief 里「versionCode < 63（即 <2.63）」**错了 12 个 versionCode**——`<63` 是 `<2.51`。
   真要按版本拦，阈值是 `<75`；但按第 2 条，**没有拦的必要**，能力位已经能覆盖 2.90+。
5. **注册量参考**：近 7 天新账号 16 个（近 30 天 21 个），其中 14 个明显是自动化测试账号
   （`example.com` / `e2e.invalid` / 同一秒创建的 4 个 gmail），2 个 guest；**没有一个是 email 验证注册**。
   真实用户注册量太小，不足以支撑「受影响人群」的估算——能给的只是上限：即使整周注册全来自老包（不可能），也就 16 人/周。

---

## 1. 日志盘点（先摸清到底有什么）

SSH：`deploy@8.217.8.225`（BatchMode 可用）；应用 `/var/www/ideahub-server`，pm2 cluster ×2。

| 位置 | 内容 / 格式 | 轮转与保留 | 有 App 版本吗 |
|---|---|---|---|
| `~/.pm2/logs/ideahub-server-{out,error}*.log` | 应用自己的 `console` 输出，行首 `2026-12-02T01:02:00: <message>`（非 JSON） | pm2-logrotate：每天 0:00、`max_size 20M`、`retain 14`、`compress`；现存 11-11 起 | **没有**（7 天 1822 行，版本号 0 命中） |
| `/var/log/nginx/access.log` + `.1` + `.2.gz`…`.14.gz` | 自定义 `log_format upl`：`$remote_addr [$time_local] "$request" $status rt=$request_time len=$request_length urt=$upstream_response_time` | daily，7 天以上 `.gz` | **没有**（格式里就没有请求头）＋ **读不了**（`-rw-r----- root:adm`，deploy 不在 adm，`sudo -n` 要密码） |
| `/var/log/ideahub/deploy.log*` | 部署脚本的 `[deploy] deploy finished` 之类 | 月轮转、retain 12 | **没有** |

补充事实：

- `api.ideahubs.org` 解析到 **Cloudflare**（`104.21.48.122` / `172.67.151.59`），所以 nginx 的 `$remote_addr` 是 CF 边缘 IP；
  `upl` 格式里也没有 `X-Forwarded-For`——**就算读得到 nginx 日志，也按 IP 去重不出真实用户**。
- `/var/log/nginx/` 目录本身可列（`drwxr-xr-x root adm`），文件 640 → 只能拿到文件名和大小；本脚本会把它们记成 `EACCES` 并跳过。
- 服务端代码侧（`/var/www/ideahub-server` 与本地 `ideahub-server` 同 HEAD `8283510`）：
  - `src/middleware/appVersion.js` 只做 `req.appVersion = parseAppVersion(req.get("X-App-Version"))`，**不落盘**；
  - 全仓 `req.appVersion` 只有三处用到：`services/arkGateway.service.js` 的 `noteImageAlias`（只在老包发已下线的出图 id 时打一行）、
    `services/support.service.js` 的客服提示词、`routes/ark.routes.js` 透传——**都不是请求级日志**；
  - `src/middleware/error.js` 只对 `status >= 500` 打 `[http] …`，**4xx 不落盘**——所以开了 OTP 之后 403 也不会自己出现在日志里。
- MongoDB 侧：`ideahub` 库 120 个集合全扫过，**没有** `appVersion` / `lastAppVersion` 之类的埋点字段
  （只有 `scenarios.platform = wechat/qq`、`scraperjobs.platform = bilibili` 这种业务平台位，与 App 版本无关）。

> 一句话：**「每个请求都带版本头」是真的，「服务端会记日志」不是真的**——它只把版本挂到内存里的请求对象上，
> 而唯一可能落盘的 nginx 访问日志既没这个字段也读不了。

---

## 2. 替代证据：已发布 APK 的二进制检索（回答「哪些包会 403」）

APK 是发版脚本 scp 到 `/var/www/ideahub-server/releases/` 的，**它们才是线上真实客户端**。
用 `python3 + zipfile` 读每个 APK 的 `assets/**/*.js`（Capacitor 的 WebView 包），数字符串出现次数：

| 版本 | versionCode | `api/auth/register` | `email/register/verify` | `email/register/start` | `registerRequiresOtp` |
|---|---|---|---|---|---|
| 2.33 – 2.61（28 个；2.34 缺） | 45 – 73 | **0** | 1 | 1 | 0 |
| 2.62 | 74 | **0** | 1 | 1 | 0 |
| 2.63 – 2.89（各抽 2.63/2.70/2.80/2.86/2.88/2.89） | 75 – 101 | **0** | 1 | 1 | 0 |
| **2.90（2026-12-01）** | **102** | **1** | 0（改用 register + code） | 1 | **2** |

读法：

- **2.33～2.89 的注册流程是两步式 email 验证码**（先 `email/register/start` 发码，再 `email/register/verify` 建号），
  这条路**完全不受** `REGISTER_REQUIRE_OTP` 影响（那个开关只加在 `POST /api/auth/register` 上）。
- **2.90 是第一个走 `/api/auth/register` 的包**，也是第一个读 `registerRequiresOtp` 的包：
  能力位 false → 一步式直连（不带 code）；true → 两步式（先发码，再带 code 提交）。
  2.90 的发版说明原文：「服务端开启后，注册页签自动变成两步式；服务端没开时仍是现在的一步式表单」。
- 顺带核过 Web SPA（`/var/www/ideahub-client-dist/assets/*.js`，144 个文件）：**没有任何注册端点**（`api/auth/register` / `email/register/*` 均 0），
  网页端以登录为主，同样不受影响。

复现（在 ECS 上，只读）：

```bash
# 1) 版本号 ↔ versionCode（在 app 仓）
git log main -p -- android/app/build.gradle | grep -B1 -A1 'versionCode 75'   # 2.63 = 75
git log main -S 'versionCode 63' --oneline -- android/app/build.gradle         # 2.51 = 63

# 2) APK 里的注册端点
python3 - <<'PY'
import zipfile, glob
for p in sorted(glob.glob('/var/www/ideahub-server/releases/qimeng-*.apk')):
    z = zipfile.ZipFile(p)
    js = [n for n in z.namelist() if n.endswith('.js') and n.startswith('assets/')]
    blob = b''.join(z.read(n) for n in js)
    print(p.split('qimeng-')[1], 'register=%d verify=%d reqOtp=%d' % (
        blob.count(b'api/auth/register'),
        blob.count(b'email/register/verify'),
        blob.count(b'registerRequiresOtp')))
    z.close()
PY
```

---

## 3. 影响面量化（只读 Mongo 聚合，2026-12-02 11:4x UTC+8）

用户库 `users` 合计 **53**，近 7 天新建 16、近 30 天 21（近 30 天的新号几乎全落在最近 9 天里；11-26～11-28 为 0）。

近 7 天新账号按邮箱域：`example.com` 5、`e2e.invalid` 4、`gmail.com` 4（**同一秒创建**）、`guest.ideahub.local` 2、`no-email.ideahub.local` 1
→ **至少 14 个是测试 / 自动化账号**，真正像人的只有个位数。

关键交叉验证：`email/register/verify` 建号会写 `emailVerified: true`（`controllers/authOtp.controller.js:79`），
而**近 7 天新建的 16 个账号里 0 个是 `emailVerified: true`**；全库 `emailVerified: true` 只有 5 个，最近一个是 **2026-09-17**。
也就是说：**近 7 天没有一笔走 email 验证码完成注册**——要么真实用户注册量为 0，要么 2.62–2.89 那条链路在线上没被用到。
两种情况都指向同一个结论：**注册这条路的真实流量极小**，开 OTP 的可见影响面也就极小。

> 保守上限：即使 7 天内 16 笔注册**全部**来自老包（§2 已证明不可能），受影响也就是 **16 人/周**；且他们下载 2.90 即可恢复。

Mongo 查询只读（容器内用 `NODE_PATH` 复用服务端依赖，避免额外安装）：

```bash
cd /var/www/ideahub-server
NODE_PATH=$PWD/node_modules node -e '
require("dotenv").config(); const m=require("mongoose");
(async()=>{ await m.connect(process.env.MONGO_URI);
  const U=m.connection.db.collection("users");
  for (const d of [1,7,30]) console.log(d+"d", await U.countDocuments({createdAt:{$gte:new Date(Date.now()-d*864e5)}}));
  console.log(await U.aggregate([{$match:{createdAt:{$gte:new Date(Date.now()-7*864e5)}}},
    {$group:{_id:{ev:{$ifNull:["$emailVerified",false]},guest:{$ifNull:["$guest",false]}},n:{$sum:1}}}]).toArray());
  await m.disconnect(); })().catch(e=>{console.error(e.message);process.exit(1)})'
```

---

## 4. 建议：**开**，但按这个顺序

1. **先确认邮箱通道能发**（`EMAIL_PROVIDER` / `EMAIL_FROM` / `RESEND_API_KEY` 都已配在 `.env`）。
   2.62–2.89 注册本来就依赖它，理论上早已验过；开闸后自己完整走一遍注册最稳（这一次会真的发一封验证码邮件）。
2. **开 `REGISTER_REQUIRE_OTP=on`**（现在是默认关：`.env` 里没有这个键，线上 `GET /api/auth/capabilities` 回 `registerRequiresOtp:false`）。
   对 2.90 之前的包**没有影响**（它们不打这个端点）；2.90 用户最多在「开闸前已探过能力位」的那一次提交上吃一个 403，App 自动切两步式。
3. **不建议「先做强制更新」**：`releases/qimeng-latest.json` 里没有 `mandatory` / `minVersionCode`，
   加这个字段是发版链路 + 更新清单的改动；而按 §2，老包根本不走 `/api/auth/register`，强制更新的收益是 0。
4. **不建议「再等」**：等的是老包覆盖率，但老包不受影响，等没有意义。
5. 若之后要留下「版本分布」这份能力（这次量不到的根本原因），按 §5 补一行日志即可，7 天后
   `node scripts/report-app-versions.js --days 7` 直接出分布。

---

## 5. 怎么补（二选一；都算配置/代码改动，需运维点头，本次没做）

**A. nginx 侧（最小改动，立刻能看「有没有带版本头」）**
在 `/etc/nginx/nginx.conf` 的 `log_format upl` 末尾加 `v=$http_x_app_version`（其余不动），`nginx -t && nginx -s reload`。
之后 `node scripts/report-app-versions.js --dir /var/log/nginx` 就能出**请求占比**。
限制：nginx 不记 `userId`，用户数只能按 IP（CF 后面不可用）→ 这条路只给请求占比；
且老包没头 = 空串，正好是 `<75` 的证据。

**B. 服务端一行（能给用户数，推荐）**
在 `middleware/appVersion` 之后加一条轻量访问日志，只对 `/api/` 的请求、且只在有登录态时记：
`{ v: req.appVersion?.raw ?? null, u: req.user?._id ?? null, p: req.path, s: <status> }`（一行 JSON）。
量级参考：pm2 日志 7 天 1822 行，一天约 260 行，加这一条完全无压力。
**注意**：`error.js` 只记 5xx，4xx 不落盘——所以开了 OTP 之后 403 不会自己出现，这条访问日志同时补上「能不能观测」这一环。

本脚本两种格式都认：JSON 行里的 `appVersion` / `app_version` / `x-app-version` / `{raw,code}` 对象，
以及纯文本里的 `X-App-Version: 2.89+101`、`appVersion=2.89+101`、`version=2.89+101`。

---

## 6. 口径与不确定性

- **版本分桶阈值**：`<63` = `<2.51`、`<75` = `<2.63`（`versionCode = minor + 12`：2.33=45…2.62=74、2.63=75、2.90=102）。
  脚本同时给 `<63`、`63–74`、`<75`、`>=75` 四档，避免再被「63 就是 2.63」这个直觉骗一次。
- **用户数口径**：优先 `userId`；没有才退 IP。线上在 Cloudflare 后面、nginx 又不记 XFF，**IP 去重会严重低估**，
  所以本次没有给「用户占比」这类看似精确的数，只给基准事实。
- **无版本头的行不能算老包**：`noVersion` 桶里混着「非 App 请求」和「≤2.62 的包」；脚本单列，不并进 `<75`。
- **2.32 及更早的包没有安装包可核**：不能排除它们调用 `/api/auth/register`；但 2.33（8 月底）已经是 email verify，
  这类包距今 4 个月，风险按 0 处理，记在这里备查。
- **版本头是客户端写的、可伪造**：只用于统计，不做任何放行/计价判断（与 `middleware/appVersion` 的文件头纪律一致）。
- **注册量与真实用户**：近 7 天新增里绝大多数是测试账号（`example.com` / `e2e.invalid` / 同一秒的 gmail），
  任何「新增用户数」都不等于真实用户数；本文只用它作**上限**。
- **日志覆盖**：pm2 只保 14 天（retain 14 + 压缩）；nginx 的 7 天以上在 `.gz` 里但本机读不了；`/var/log/ideahub` 只有部署日志。
