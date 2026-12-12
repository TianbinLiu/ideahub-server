/**
 * app.js - Express应用配置中心
 * 
 * 📖 AI开发规范：修改前必读 /.ai-instructions.md 和 PROJECT_STRUCTURE.md
 * 🔄 修改后同步更新：PROJECT_STRUCTURE.md 相关章节
 * 
 * 职责：
 * - 配置Express中间件链
 * - 注册所有路由模块
 * - 错误处理中间件
 * - CORS和安全配置
 */

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const passport = require("passport");
const path = require("path");

const healthRoutes = require("./routes/health.routes");
const ideaRoutes = require("./routes/ideas.routes");
const authRoutes = require("./routes/auth.routes");
const meRoutes = require("./routes/me.routes");
const { notFound, errorHandler } = require("./middleware/error");
const companyRoutes = require("./routes/company.routes");
const notificationsRoutes = require("./routes/notifications.routes");
const adminRoutes = require("./routes/admin.routes");
const authOtpRoutes = require("./routes/authOtp.routes");
const oauthRoutes = require("./routes/oauth.routes");
const tagRankRoutes = require("./routes/tagRank.routes");
const usersRoutes = require("./routes/users.routes");
const messagesRoutes = require("./routes/messages.routes");
const scraperRoutes = require("./routes/scraper.routes");
const uploadsRoutes = require("./routes/uploads.routes");
const workshopRoutes = require("./routes/workshop.routes");
const groupsRoutes = require("./routes/groups.routes");
const arenaRoutes = require("./routes/arena.routes");
const scenarioRoutes = require("./routes/scenario.routes");
const standpointRoutes = require("./routes/standpoint.routes");
const bountyRoutes = require("./routes/bounty.routes");
const speakingStyleRoutes = require("./routes/speakingStyle.routes");
const personaRoutes = require("./routes/persona.routes");
const memeRoutes = require("./routes/meme.routes");
const { initPassport } = require("./config/passport");

const app = express();
app.set("trust proxy", 1);

// CORS 白名单。原先是裸 cors()，等于 Access-Control-Allow-Origin: *，
// 任意站点的脚本都能读我们 API 的响应。鉴权走 Bearer 头（不走 cookie）所以没有
// 经典 CSRF 面，但"任意来源可读响应"本身就不该开着。
// CORS_ORIGINS 逗号分隔；未配置时回退到 CLIENT_BASE_URL；都没有则只允许同源（无 origin 的请求）。
const allowedOrigins = String(process.env.CORS_ORIGINS || process.env.CLIENT_BASE_URL || "")
  .split(",")
  .map((s) => s.trim().replace(/\/+$/, ""))
  .filter(Boolean);

app.use(cors({
  origin(origin, cb) {
    // 无 Origin 头 = 同源请求 / 服务端调用 / App 原生请求（Capacitor 壳），放行
    if (!origin) return cb(null, true);
    if (!allowedOrigins.length) return cb(null, true); // 未配置时不阻断，避免误伤既有部署
    return cb(null, allowedOrigins.includes(origin.replace(/\/+$/, "")));
  },
  credentials: false,
  // ★★ 刻意**不写 allowedHeaders**：不写 = 预检要什么请求头就放什么（cors 包原样反射 Access-Control-Request-Headers）。
  //   App 跨域发的自定义请求头不止一个 —— Authorization、Content-Type: application/json、2.63 起每个请求都带的
  //   `X-App-Version`（middleware/appVersion）。哪天要收紧成白名单，**这几个一个都不能漏**：漏了的症状是
  //   App 的每一个请求预检被拒、整个连不上，而服务端日志里一行都没有（预检在这里就答完了）。
  //   tests/appVersion.spec.js 钉着「带 x-app-version 的预检能过」。
  // ★ 预检的结论让浏览器记 2 小时（Access-Control-Max-Age）。不写这个头，Chromium（App 的 WebView）只记 **5 秒**：
  //   2.63 起每个请求都带 X-App-Version，原来不用预检的 GET（没登录刷首页、`/api/ark/health` 探能力）也要先发一发
  //   OPTIONS，几乎每一发都变成两趟往返（CF → nginx → Node）；带 Authorization 的请求本来就每发都要预检，一并受益。
  //   7200 是 Chromium 的上限（写得更大也按 7200 算）。缓存按「源 + 完整地址」记 —— 是每个地址两小时一次，不是整个会话一次。
  //   代价只有一条：两小时内改了允许的请求头 / 方法，已经记住的地址不会立刻跟上；真请求的 Allow-Origin 仍然每一发现判，
  //   源白名单收紧照样当场生效。tests/appVersion.spec.js 钉着预检带这个头。
  maxAge: 7200,
  // ★ 跨域下自定义响应头默认对 JS **不可见**（只能读到那几个 CORS 安全头）。
  //   APK 里 WebView 的源是 https://localhost，打 api.ideahubs.org 是跨域的，
  //   不放行这两个头的话 /api/ark 回来的余额读不到，App 的钱包镜像就只能靠
  //   每次调用后再 GET 一次 —— 多一趟往返，还会在两次请求之间显示旧余额。
  exposedHeaders: ["X-Wallet-Plan", "X-Wallet-Addon", "X-Wallet-Debt"],
}));

// App 的版本头 → req.appVersion（只进日志，不做任何判断；理由见 middleware/appVersion 文件头）
app.use(require("./middleware/appVersion").appVersion);

// 两处需要放宽 body 上限（默认 100kb 会 413），且必须排在全局 express.json() 之前
// ——body-parser 解析过一次就不会重复解析，排在后面等于没挂：
//   /api/branch  发布体里带 dataURL 首尾帧（MB 级）
//   /api/ark     Seedance 任务创建请求带 base64 首尾帧（压到 720p 后仍有 2-3MB）
// 「大 body 只对持有效签名 token 的请求开放」这条闸门的实现见 middleware/bigJson.js
// （两处共用一份：改了阈值或判据要两边同时生效）。
const { jsonGate, jsonGateWith, smallJson } = require("./middleware/bigJson");
app.use("/api/branch", jsonGate);
app.use("/api/ark", jsonGate);
// MiniMax H3（V2）出片**不要**大 body（2026-10-26 终审）：图片只收我们图床上的 https 地址（data: 内联图一律拒），
// 一发合规的请求体也就几十 KB。给它 50MB 的话，任何登录用户都能让服务端在白名单之前先解析一整份 50MB 的 JSON（不花钱）。
// ★ 必须排在下面 /api/minimax 那一道**之前**：先挂的解析器读完 body，后面的就跳过（body-parser 见请求已读完不再读）
app.use("/api/minimax/v2", smallJson);
// 真人视频档：创建体带 base64 首帧/参考图（与 /api/ark 同理，不放宽就是 413）
app.use("/api/minimax", jsonGate);
app.use("/api/runway", jsonGate);
// 老师人格：教材直传 confirm 送来浏览器抽好的 pages、导入一份 .md 可到几百 KB —— 比 1mb 大、远比 50mb 小（tutor 仓 docs/05 §2.2）。
// 与下面的挂载同一个开关：不开就连这道闸也不挂。
if (process.env.TUTOR_ENABLED === "true") app.use("/api/tutor", jsonGateWith(process.env.TUTOR_TEXT_JSON_LIMIT || "8mb"));

// Resend 邮件事件回调（2026-12-02）：**必须在全局 express.json() 之前**按原始字节解析 ——
// Svix 签名是对请求体原文算的，先解析成 JSON 再 stringify 会改空白/转义，验签当场失败。
// 只挂这一条精确路径；拿到的是 Buffer（见 services/resendWebhook.service.verifyResendWebhook）。
app.use("/api/webhooks/resend", express.raw({ type: "*/*", limit: "1mb" }));

app.use(express.json({ limit: "1mb" }));
app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" }
}));

// 提供静态文件服务 - 上传的文件（配置CORS）
app.use('/uploads', (req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  // Ensure cross-origin pages can embed uploaded images without CORP blocking.
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Cross-Origin-Embedder-Policy', 'unsafe-none');
  // ★ 这个目录托管的是【用户上传的内容】，且带 ACAO:*。万一有文件绕过了上传侧的
  //   类型白名单（components.controller.js 的 zip 解压、multer 的 MIME 校验），
  //   这道 CSP 保证它即便被当成 HTML 渲染也执行不了脚本、加载不了外部资源。
  //   sandbox 还会把它放进不透明源，拿不到主站的 localStorage/cookie。
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; sandbox");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
}, express.static(path.join(__dirname, '../uploads'), {
  // 用户可控文件名不参与 index/重定向推断，减少一层意外行为
  index: false,
  dotfiles: 'deny',
}));


// ✅ passport
initPassport();
app.use(passport.initialize());

app.use("/api", healthRoutes);
// 安卓 App 的版本清单（无需登录，检查更新发生在登录之前）
app.use("/api/app", require("./routes/appRelease.routes"));
// App 自报的客户端事件（白屏 / 更新失败 / IndexedDB 丢数据 …）：免登录、按 IP 限流、**只进日志**（理由见文件头）。
// 挂在 /api/app 旁边：都是「登录之前就要能打」的 App 基础设施；App 先探 /api/ark/health 的 clientEvents 能力位再发
app.use("/api/client-events", require("./routes/clientEvents.routes"));
// 出片地区（2026-10-26）：GET /api/video/zone —— 这次请求按哪个地区算、这台服务器在这个地区给得出哪几家视频供应商。
// 免登录（开机就要决定摆哪几档，在登录之前）、no-store；App 先看 /api/ark/health 的 videoZone 能力位再来问
app.use("/api/video", require("./routes/videoZone.routes"));

// 第三方服务端回调（2026-12-02）：目前只有 Resend 邮件事件 `POST /api/webhooks/resend`。
// 免登录（Resend 服务器没有用户 token），入口安全压在 Svix 验签上；缺 secret 整条端点 503。
// 原始字节解析器挂在上面的 express.json() 之前（那条注释说明了为什么）。
app.use("/api/webhooks", require("./routes/webhooks.routes"));

// ── 游客闸（2026-11-29 游客账号；主人口径：**游客只能点击手机入口去浏览视频**）──────────
// 三道闸，判定实现只有 middleware/guest.js 一份；名单集中在这里，一眼能审：
//   ① 游戏全拦：/api/game 全部（大厅 / 公开房列表 / 房间 / 观战 / 对局 / 券）—— 连读也拦，
//      403 GUEST_FORBIDDEN（details.feature="game"）。「不可游玩」不能只拦写：能看大厅就等于能点进去。
//   ② AI 生成拦：生成类全是写请求，只拦非 GET/HEAD/OPTIONS；health / voices / 任务查询这些读放行
//      （App 开机要探 /api/ark/health，拦了会把整个 App 的档位探测打掉）。
//      数字人 / 客服聊天、老师里的生成类（建课 / 出题 / 上课 / 整理）与「整理记忆」同样拦。
//   ③ 写操作拦：发布 / 评论 / 点赞 / 关注 / 私信 / 购买 / 上传 / 充值等，见下面的前缀名单。
// 放行（游客就是来刷视频的）：视频流 / 作品详情 / 分区 / 评论读 / 搜索 / 用户主页 / 通知 /
// 自己的资料（改昵称头像、注销、签协议）/ 举报与维权（安全出口）/ 公开计数写（play、view）/
// 支付渠道回调。客服工单与反馈也放行（安全出口，不烧模型）。
// ★ 券与 AI 额度不靠闸保证：/api/game 全拦所以券的懒发跑不到；钱包那边游客返回全 0 且**不建钱包**
//   （见 tokenWallet.ensureWallet 与 gameTicket.ensureTickets 的游客分支）。升级成正式账号那一拍
//   才发注册点数 / 首月券 / 新人 AI 额度。
// 新加一条路由时先看它落在哪个前缀 —— 落在下面这些前缀里自动被拦，不在名单里的要重新回答
// 「游客能不能碰它」（答错不会报错，只会悄悄多开口子）。
const {
  guestPlayGate,
  guestWriteGate,
  GUEST_AI_FORBIDDEN_MESSAGE,
} = require("./middleware/guest");

// ① 游客不能游玩：/api/game 全部（读也拦；只有 CORS 预检 OPTIONS 放行）
app.use("/api/game", guestPlayGate());

// ② 游客不能使用 AI 生成（生成全是写请求；同前缀下的读端点照旧放行）
const GUEST_AI_WRITE_PREFIXES = [
  "/api/ark", // 出图 / 出视频 / 对话（GET health / 任务与账单查询放行）
  "/api/minimax", // 真人档 / H3 出片（GET health / 任务查询放行）
  "/api/runway", // 真人档（GET health / 任务查询放行）
  "/api/tts", // 语音合成（GET /voices 是货架，放行）
  "/api/asr", // 语音识别（同样按 token 计费）
  "/api/chat", // 数字人 / 客服会话的写（「整理记忆」会调模型；翻历史这些读放行）
];
for (const prefix of GUEST_AI_WRITE_PREFIXES) {
  app.use(prefix, guestWriteGate({ message: GUEST_AI_FORBIDDEN_MESSAGE, feature: "ai" }));
}
// 聊天生成发生在 POST /chat（同前缀下的 GET config、工单读取照旧放行）
app.use("/api/companion/chat", guestWriteGate({ message: GUEST_AI_FORBIDDEN_MESSAGE, feature: "ai" }));
app.use("/api/support/chat", guestWriteGate({ message: GUEST_AI_FORBIDDEN_MESSAGE, feature: "ai" }));
// 灵感区「帮我想几句」也是模型生成（ideas / scenarios / personas 的生成端点已被下面 ③ 的写闸整段拦住）
app.use("/api/arena/suggest", guestWriteGate({ message: GUEST_AI_FORBIDDEN_MESSAGE, feature: "ai" }));

// ③ 游客不能写（发布 / 评论 / 点赞 / 关注 / 私信 / 购买 / 上传 / 充值…）
const GUEST_WRITE_BLOCKED_PREFIXES = [
  "/api/ideas", // 发点子 / 评论 / 点赞 / 收藏 / 反馈
  "/api/users", // 关注 / 评价 / 注销
  "/api/messages", // 私信全部
  "/api/groups", // 小组 / 群聊
  "/api/workshop", // 工坊模板（发布 / 评论 / 应用）
  "/api/scenarios", // 情景（创建 / 游玩写回 / 评论）
  "/api/personas", // 人格（含购买 / 安装）
  "/api/bounties", // 悬赏
  "/api/tag-rank", // 榜单 / 投票
  "/api/memes", // 表情包
  "/api/live2d-models", // 数字人形象市场
  "/api/voice-templates", // 声音市场
  "/api/uploads", // 上传（作品素材）
  "/api/speaking-style", // 语风档案
  "/api/standpoint", // 观点助手
  "/api/me/wallet", // 充值 / 套餐
];
for (const prefix of GUEST_WRITE_BLOCKED_PREFIXES) app.use(prefix, guestWriteGate());
// 支付：/play/rtdn 与 /callback/:channel 都是渠道服务器打来的（没有用户 token），必须放行；
// 其余写（下单 / 充值 / Play 兑换 / mock 支付）照样拦。
// ★ callback 用宽松前缀：`/callback/`（空渠道名）本来就不匹配任何路由、应回 404 ——
//   闸若在这里先要 token 就会变成 401，payOrder.spec 钉着这个形状。
app.use("/api/pay", guestWriteGate({ allow: [/^\/play\/rtdn$/, /^\/callback(?:\/.*)?$/] }));

app.use("/api/ideas", ideaRoutes);
app.use("/api/search", require("./routes/search.routes"));
app.use("/api/feed", require("./routes/feed.routes"));
app.use("/api/auth", authRoutes);
app.use("/api/auth", authOtpRoutes);

// ✅ OAuth routes under /api/auth
app.use("/api/auth", oauthRoutes);

app.use("/api/me", meRoutes);
app.use("/api/company", companyRoutes);
app.use("/api/notifications", notificationsRoutes);
// 举报（视频 / 评论 / 弹幕 / 人格 / 玩家 / 对局投稿）。两个入口、一份实现（见 routes/report.routes.js）：
// 用户提交挂在 /api/branch 下，管理端的列队与处理挂在既有的 /api/admin 门后面。
// ★ 管理端这条**必须排在 `app.use("/api/admin", adminRoutes)` 之前**：admin.routes.js
//   开头就是 `router.use(requireAuth, requireRole)`，排在它后面的话每个请求会白白
//   多做一次 requireAuth（多一次 User.findById），行为一样但平白多一趟库。
const reportRoutes = require("./routes/report.routes");
app.use("/api/admin/branch/reports", reportRoutes.adminRouter);
app.use("/api/branch/reports", reportRoutes.publicRouter);

// 游客写操作闸的 /api/branch 这一段：必须排在公开举报端点（上面）**之后**、branchVideo 等路由之前
// —— 排前面会把 /api/branch/reports 一起拦掉（游客连举报都做不了），排路由后面则一次都不生效。
// 放行的两个公开写：播放计数 `/videos/:id/play` 与卡片/卡组浏览量 `/assets/:kind/:key/view`
// —— 都不需要账号，游客看东西照常计数（controller 里 optionalAuth 本来就允许匿名）。
app.use("/api/branch", guestWriteGate({
  allow: [
    /^\/videos\/[^/]+\/play$/,
    /^\/assets\/[^/]+\/[^/]+\/view$/,
  ],
}));

// NCII 移除请求（TAKE IT DOWN Act §3）。★ 公开那条**免登录**：受害者通常不是我们的用户。
//   管理端这条同样要排在 `app.use("/api/admin", adminRoutes)` 之前，理由与上面逐字相同。
app.use("/api/admin/takedown", require("./routes/takedown.routes").adminRouter);
app.use("/api/takedown", require("./routes/takedown.routes").publicRouter);
// 分支视频的其余管理端：下架 / 撤销下架 / 下架列表 / 平台统计。
// ★ 与上面那条同一个 base（`/api/admin/branch`），后台控制台只用记一个前缀；
//   同样必须排在 `app.use("/api/admin", adminRoutes)` **之前**，理由与上面逐字相同。
app.use("/api/admin/branch", require("./routes/branchAdmin.routes"));
// 客服工单（管理员侧）：同样要排在 /api/admin 之前，理由同上
app.use("/api/admin/support", require("./routes/support.routes").adminRouter);
app.use("/api/admin", adminRoutes);
app.use("/api/ai-jobs", require("./routes/aiJobs.routes"));
app.use("/api/tag-rank", tagRankRoutes);
app.use("/api/users", usersRoutes);
app.use("/api/messages", messagesRoutes);
app.use("/api/blocks", require("./routes/blocks.routes"));
// 首页看板娘数字人：GET /config 游客可探测、POST /chat 需登录且按用户限流（SSE）
app.use("/api/companion", require("./routes/companion.routes"));
// 鲸鲸启动 App 的套餐：只有免费档，没有付费升级（GET /plan，见 routes/whale.routes.js）
app.use("/api/whale", require("./routes/whale.routes"));
// App「AI 客服」：GET /config 游客可探测、POST /chat 流式问答、/tickets 转人工工单（用户侧）
app.use("/api/support", require("./routes/support.routes").publicRouter);
// 数字人对话的会话与记忆（陪聊 + 客服共用）：翻历史、手动整理、删会话、「记得的事」；全部需登录、只碰自己的
app.use("/api/chat", require("./routes/chatThreads.routes"));
// 语音识别代理（客服页按住说话）：收音频二进制，自己 express.raw，不占全局 1MB JSON 阈值
app.use("/api/asr", require("./routes/asr.routes"));
// Live2D 模型市场（数字人套装：模型包 + 推荐人格 + 推荐嗓子）；解压落在 uploads/live2d-market/
app.use("/api/live2d-models", require("./routes/live2dModel.routes"));
// 声音市场（豆包 1.0 混音模板：1～3 味音色按权重调一把嗓子）；「使用」= 配方快照进数字人 / 人格 / 模型的 voice
app.use("/api/voice-templates", require("./routes/voiceTemplate.routes"));
app.use("/api/scraper", scraperRoutes);
app.use("/api/uploads", uploadsRoutes);
app.use("/api/workshop", workshopRoutes);
app.use("/api/groups", groupsRoutes);
app.use("/api/arena", arenaRoutes);
app.use("/api/scenarios", scenarioRoutes);
app.use("/api/standpoint", standpointRoutes);
app.use("/api/bounties", bountyRoutes);
app.use("/api/speaking-style", speakingStyleRoutes);
app.use("/api/personas", personaRoutes);
// 老师人格（tutor，tutor 仓 docs/04 §5 S1）：TUTOR_ENABLED=true 才 require —— 一个坏 import 就不会让 deploy.sh 的整树装载自检拦住启梦发布；
// 关开关不回滚代码。挂在 /api/personas 之后：它自己的路径全在 /api/tutor 下，与人格市场不重叠（M2 发布时 Persona{kind:tutor} 再进 personas）。
// ★ 游客闸：老师里的生成类（建课 / 出题 / 试教 / 上课 / 整理 / 直传票）全是写请求，对这棵树整段拦；
//   市场与课程读取（GET）照旧 —— 游客只能看。referral 是引流埋点（不烧模型、optionalAuth），留给游客。
if (process.env.TUTOR_ENABLED === "true") {
  app.use("/api/tutor", guestWriteGate({ allow: [/^\/referral$/], message: GUEST_AI_FORBIDDEN_MESSAGE, feature: "ai" }));
  app.use("/api/tutor", require("./routes/tutor.routes"));
}
app.use("/api/memes", memeRoutes);
app.use("/api/branch", require("./routes/branchVideo.routes"));
// 已发布作品的「公开配方」（制作过程：别人能看、能按它复制一条流水线）。同一个 /api/branch base，
// 路径在 /videos/:id/recipe 下（与 branchVideo.routes 的各条不重叠）外加模板市场的 /templates/workflows ——
// ★ 所以必须挂在 branchTemplate.routes **之前**：那边的 `/templates/:id` 会把 "workflows" 当 id 吞掉（400）。
// 配方最大 512KB，jsonGate 已经在上面对整个 /api/branch 生效
app.use("/api/branch", require("./routes/branchRecipe.routes"));
// 白模模板（blockout r2v）：同一个 /api/branch base（App 只记一个前缀），
// 路径全在 /templates 下，与 /videos /cards /decks 不重叠
app.use("/api/branch", require("./routes/branchTemplate.routes"));
// 提示词方案（人物卡设定图的出图配方）与它的广场。同一个 /api/branch base，
// 路径全在 /schemes 下，与 /videos /cards /decks /templates 不重叠
app.use("/api/branch", require("./routes/promptScheme.routes"));
// 出片技能（画布 agent 指令的封装）与它的广场。同 base，路径全在 /skills 下
app.use("/api/branch", require("./routes/agentSkill.routes"));
// 已发布作品的「工坊工程」（画布快照，回炉重做用）。同一个 /api/branch base，
// 路径全在 /projects 下，与 /videos /cards /decks /templates 不重叠。
// jsonGate 已经在上面对整个 /api/branch 生效（画布最大 2MB，默认 100kb 会 413）
app.use("/api/branch", require("./routes/branchProject.routes"));
// 成片合并（把已转存的 N 段拼成一条）。同一个 /api/branch base，路径全在 /compose 下。
// 端上原来用 MediaRecorder 实时重录，弱网/低端机上不可靠（2026-08-21 真机复盘）
app.use("/api/branch", require("./routes/branchCompose.routes"));
// 工坊 NPC 的语音合成。原来只是 app 仓 vite dev 的一个中间件，打成 APK 后无人应答
// （真机上 NPC 全程哑巴），且密钥不能进前端包，所以收到服务端
app.use("/api/tts", require("./routes/tts.routes"));
// 火山方舟（出图/出视频/对话）代理。与 /api/tts 同一个理由、同一个事故：
// 原来是 app 仓 vite dev 的代理，APK 里不存在，而 Capacitor 对未命中路径回 200+index.html，
// 表现成"第 1 段生成失败：Unexpected token '<'"。白名单转发，不是通用反向代理。
app.use("/api/ark", require("./routes/ark.routes"));
// 真人肖像授权（素材库）：生成邀约二维码 / 查授权状态。同一个 /api/ark base，
// 路径全在 /portrait 下，与代理不重叠。走 AK/SK 的 OpenAPI（arkOpenApi.service），
// 不烧 token、不进钱包 —— 与 /api/ark 代理是两套认证，别混。
app.use("/api/ark", require("./routes/arkPortrait.routes"));
// 真人视频档的两家供应商代理（MiniMax 海螺 / Runway）。当前是**脚手架**：key 还没申请，
// 未配时全部 501，App 据此把真人档置灰。与 /api/ark 同款纪律：白名单转发、密钥只在
// 服务端；★ 接上钱包扣费之前不要在生产配真 key（见两个文件头）。Runway 的
// contentModeration 由服务端钉死不透传——那是产品与合规决定，见 runway.routes.js。
app.use("/api/minimax", require("./routes/minimax.routes"));
app.use("/api/runway", require("./routes/runway.routes"));
// AI token 钱包。★ 必须在服务端：它以前长在 app 的 IndexedDB 里，等于把收银台交给顾客，
// 而每次方舟调用都是真金白银。扣费发生在 /api/ark 转发之前（见 ark.routes 的 billedForward）
app.use("/api/me/wallet", require("./routes/wallet.routes"));
// 工坊游戏券（2026-11-23）：GET /api/game/tickets（余额/本月已用/上限/下次重置）+
// POST /api/game/tickets/grant（**仅管理员**；分享 / 邀请的事件源还没落，见那个路由的文件头）。
// ★ 出片扣券**不在这里**：那三条出片路由上带 `X-Game-Ticket` 标记即可（钱的那段序列仍在 billing 一份里）。
app.use("/api/game", require("./routes/gameTicket.routes"));
// 工坊对局 · 房间与匹配（2026-11-23，G5 联机的第一块）：
// /api/game/rooms（建房 / 进房 / 退房 / 准备 / 开局 / 踢人 / 快照 / **SSE 推送**）+ /api/game/queue（进队 / 状态 / 离队）。
// ★ 与上面那个路由共用 /api/game 前缀，路径不重叠；两块的判定都在各自 service 里，互不引用。
// ★ 推送（GET /api/game/rooms/:code/stream，2026-11-23）走 services/gameRoomBus：有 REDIS_URL 时经
//   Redis pub/sub 跨实例（2026-11-24），没有 / 连不上时退回进程内广播，那段时间轮询端点是唯一退路。
//   取舍与降级见那个文件的 ★★，能力位见 /api/ark/health 的 gameRoomStreamShared。
app.use("/api/game", require("./routes/gameRoom.routes"));
// 充值订单与支付回调。★ 发币的唯一入口是这里的回调结算，钱包路由已经不发币了。
// 回调端点无鉴权（渠道服务器不带 token），安全全压在渠道 adapter 的验签上，
// 所以未注册的渠道一律拒绝——见 services/payment/channels.js 的文件头。
app.use("/api/pay", require("./routes/pay.routes"));

app.use(notFound);
app.use(errorHandler);

module.exports = app;
