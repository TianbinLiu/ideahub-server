# OAuth 深链：让两个 App 都能从系统浏览器回到自己

> 起因：鲸鲸启动 App（`whalemobile://oauth`）点 Google 登录，登完被扔到网页版，App 里还是未登录。
> 根因在服务端，修复在 `09ec506`；这份文档是部署与验证步骤。

## 现象

```
App 里点「Google 登录」→ 系统浏览器打开 Google → 选账号 → 回到 ideahubs.org 网页版
App 切回来还是「未登录」
```

## 根因

Google 拒绝嵌入式 WebView 授权（`disallowed_useragent`），所以 App 必须把授权页交给系统浏览器，
登完靠自定义 scheme 回跳。回跳目标由 `?next=` 决定，而服务端原来只认**一个** scheme：

```js
// 改之前
const scheme = process.env.APP_OAUTH_SCHEME;   // 线上是 ideahub（启梦 App 用的）
```

鲸鲸启动 App 传的 `next=whalemobile://oauth` 不等于 `ideahub://oauth`，被 `safeNextPath`
判成「不是站内路径」→ 归一成 `/` → 回跳到网页版 `/`。

实测证据（改之前）：

```
GET https://api.ideahubs.org/api/auth/oauth/google?next=whalemobile%3A%2F%2Foauth&state=...
→ 302 Google，state 的 payload = {"next":"/", ...}   ← 我们的 next 被丢掉了
```

## 改了什么

`src/utils/appDeepLink.js`（新文件）+ `src/routes/oauth.routes.js`：

- `APP_OAUTH_SCHEMES`：逗号分隔的多个 scheme；老的 `APP_OAUTH_SCHEME` 继续可用，两者合并
- 仍然**严格等值**匹配（`ideahub://oauth@evil.com`、`ideahub://oauth.evil.com` 一律不认）
- `javascript`/`data`/`file` 等危险 scheme 直接过滤
- `buildRedirect` 用命中的那个目标，其它逻辑（签名 state、失败回程）不变

测试：`tests/appDeepLink.spec.js`（6 项，纯函数，不需要数据库）

```bash
node node_modules/jest/bin/jest.js tests/appDeepLink.spec.js
```

## 部署

### 1. 加环境变量

**方式 A（推荐，跟着仓库走）**：`ecosystem.config.js` 的 `env` 里已经写好

```js
APP_OAUTH_SCHEMES: "whalemobile",
```

**方式 B（改服务器上的 `.env`）**：

```
APP_OAUTH_SCHEMES=whalemobile
```

> 两个 App 都要用就写成 `whalemobile,ideahub`；只写一个也可以，另一个仍走老的
> `APP_OAUTH_SCHEME`。**一个都不配 = 深链特性关闭**，只回跳网页版。

### 2. 重载（不要用 restart）

```bash
cd /var/www/ideahub-server
git pull
pm2 reload ecosystem.config.js      # cluster 模式下逐个替换，零停机
```

`restart` 会先停旧进程再起新进程，中间端口没人监听 → nginx 502（实测约 3 秒）。
`reload` 在新实例 ready 之后才切，见 `ecosystem.config.js` 顶部注释。

### 3. 确认进程拿到了变量

```bash
pm2 env 0 | grep APP_OAUTH      # 0 = 实例 id，两个实例都应能看到
```

## 回程地址不要多斜杠

线上实测过一跳：`new URL("whalemobile://oauth")` 再 `searchParams.set()` 会被规范化成
`whalemobile://oauth/?error=…`（多一个斜杠），而 App 只认严格相等的 `whalemobile://oauth`，
于是「登完了、也回到 App 了，但 App 什么都不做」。

现在 `buildRedirect` 回 App 时直接拼查询串，不再经过 URL 规范化；App 侧也放宽成
「允许一个可选斜杠」，两种形状都收（`src/ideahub/oauth.ts` 的 `parseReturn`）。

## 验证（部署后必做）

看回跳 state 里的 `next` 是不是我们传进去的那个：

```bash
curl -s -o /dev/null -w '%{redirect_url}' \
  'https://api.ideahubs.org/api/auth/oauth/google?next=whalemobile%3A%2F%2Foauth&state=abcdef1234567890' \
| sed 's/.*state=//' \
| cut -d'&' -f1 \
| node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const p=JSON.parse(Buffer.from(s.trim().split(".")[1],"base64url"));console.log("next =",p.next)})'
```

期望输出：

```
next = whalemobile://oauth
```

如果还是 `next = /`，说明变量没生效（`pm2 reload` 用了旧 env，或改在了错的 `.env`）。

App 侧配合验证：装 ≥0.1.2 的包，点 Google → 浏览器登完 → 应该弹「打开鲸鲸启动」并直接回到 App 登录成功。

## 回滚

```bash
git revert <提交>
pm2 reload ecosystem.config.js
```

回滚后 `whalemobile` 深链失效，鲸鲸启动 App 的 Google 登录会退回「登完到网页版」——
但**不影响**启梦 App 与网页版登录（`APP_OAUTH_SCHEME=ideahub` 那条路完全没动）。

## 相关位置

| 位置 | 作用 |
|---|---|
| `src/utils/appDeepLink.js` | 唯一实现：哪些 scheme 算数、严格等值 |
| `src/routes/oauth.routes.js` | `buildRedirect` 用它决定回跳目标 |
| `tests/appDeepLink.spec.js` | 规则的单测 |
| `.env.example` | 变量说明 |
| App 侧 `src/ideahub/oauth.ts` | `OAUTH_SCHEME = 'whalemobile'`，必须与服务端一致 |
| App 侧 `AndroidManifest.xml` | `intent-filter` 的 `data android:scheme="whalemobile"` |
