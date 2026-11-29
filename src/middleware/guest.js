// src/middleware/guest.js
// 游客能力位（2026-11-29 第二版，主人改口径）：
// **游客不可游玩、不给券和 AI 额度，游客只能点击手机入口去浏览视频。**
//   · 能：视频流 / 作品详情 / 分区 / 评论的「读」/ 搜索 / 自己的资料 / 通知 / 举报维权；
//   · 不能：进游戏（/api/game 全部 —— 连大厅、公开房列表、观战、券余额都拦，能看大厅就等于能点进去）、
//     AI 生成（/api/ark /api/tts /api/minimax /api/runway /api/asr、数字人 / 客服聊天、老师里的生成类）、
//     以及一切写操作（发布 / 评论 / 点赞 / 关注 / 私信 / 购买 / 充值 / 上传）。
//   · 券与 AI 额度在游客身份期间恒为 0：建号不发、懒发也跳过；升级成正式账号那一刻才发
//     （发放在 tokenWallet.ensureWallet 与 gameTicket.ensureTickets 各自的游客分支之外，那里不动）。
//
// ★ 为什么是「按路由前缀 + HTTP 方法」的闸，而不是逐条路由去加中间件：
//   - 判定规则只有一条（「游客 + 这一前缀的写」→ 403；游戏是「游客 + 这一前缀的一切」→ 403），
//     逐条挂的话每加一条写路由都要重新回答一次「游客能不能打它」，答错不报错 —— 与封禁那道门同一个教训；
//   - 前缀名单集中写在 app.js 一处（哪些域游客不能碰、为什么），一眼能审。
//
// ★ 为什么闸里要自己跑一次 requireAuth：闸挂在 router 之前，拿不到路由自己的 requireAuth
//   （中间件顺序），而它又必须知道「这个请求是不是游客」。所以对写请求先鉴权（公开写端点
//   用 allow 白名单跳过），判完再交给路由；requireAuth 成功后打 _guestGateAuth，
//   路由自己的 requireAuth 看到标记不再重复查库（见 middleware/auth.js 开头）。
//
// ★ 403 而不是 401 或「静默成功」：401 会让 App 清 token / 重登（游客重登还是游客，死循环），
//   静默成功则等于游客真能写。客户端要按 code 弹「绑定手机号 / 邮箱」入口。
const AppError = require("../utils/AppError");
const CODES = require("../utils/errorCodes");
const { requireAuth } = require("./auth");

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const GUEST_FORBIDDEN_MESSAGE = "游客账号不能执行此操作，请先绑定手机号或邮箱";
const GUEST_GAME_FORBIDDEN_MESSAGE = "游客账号不能游玩，请先绑定手机号或邮箱";
const GUEST_AI_FORBIDDEN_MESSAGE = "游客账号不能使用 AI 生成，请先绑定手机号或邮箱";

/**
 * 游客被拦时的统一错误。
 * @param {object} [o]
 * @param {string} [o.message] 给用户看的那句话（游戏 / AI / 写操作各一句，见上面三个常量）
 * @param {string} [o.feature] 机器可读的「被哪一类拦的」：game / ai / write。
 *   写进 details，App 按它决定弹哪段文案（`bind` 仍然只指升级入口，路径别在客户端另拼）。
 */
function guestForbidden({ message = GUEST_FORBIDDEN_MESSAGE, feature = "write" } = {}) {
  return new AppError({
    code: CODES.GUEST_FORBIDDEN,
    status: 403,
    message,
    // App 拿这个提示直接跳绑定页（路径与 docs/api-contract.md 的游客一节一致）
    details: { bind: "/api/auth/guest/upgrade/start", feature },
  });
}

/**
 * 逐条挂的版本：requireAuth 之后用，req.user 已经是登录态。
 * 现在主要被前缀闸覆盖；留给「前缀不被整段拦、但某一条写要单独拦」的场合。
 */
function requireFullAccount(req, res, next) {
  if (req.user && req.user.guest === true) return next(guestForbidden());
  return next();
}

/**
 * 前缀级游客写闸：该前缀下游客的非 GET/HEAD/OPTIONS 一律 403。
 * @param {object} [opts]
 * @param {Array<RegExp|string>} [opts.allow] 该前缀下**允许游客写**的子路径（相对挂载点，如 /videos/:id/play 的 /videos/x/play）
 * @param {string} [opts.message] 给用户看的那句话（缺省是「不能执行此操作」；AI 生成用 GUEST_AI_FORBIDDEN_MESSAGE）
 * @param {string} [opts.feature] details.feature：write / ai（App 按它选文案）
 */
function guestWriteGate({ allow = [], message = GUEST_FORBIDDEN_MESSAGE, feature = "write" } = {}) {
  const allowList = allow.map((re) => (re instanceof RegExp ? re : new RegExp(re)));

  return function guestWriteGateMiddleware(req, res, next) {
    // 读操作一律放行（游客能逛、能看视频、能进设置页）
    if (SAFE_METHODS.has(req.method)) return next();
    if (allowList.some((re) => re.test(req.path))) return next();

    const decide = () => {
      if (req.user && req.user.guest === true) return next(guestForbidden({ message, feature }));
      return next();
    };

    // 已经在本闸里鉴过（同一请求只有一道闸会真正跑鉴权）
    if (req.user && req._guestGateAuth === true) return decide();

    return requireAuth(req, res, (err) => {
      if (err) return next(err);
      req._guestGateAuth = true;
      return decide();
    });
  };
}

/**
 * 「游客一律不能碰」的整段闸（今天是 /api/game）：**读也拦**。
 * 大厅、公开房列表、房间快照、观战、回合历史、券余额全在 /api/game 下 —— 主人点名「游客不可游玩」，
 * 所以这里不能只拦写：能看大厅就等于能点进去（群嘲「为什么游客能进来」就是这么来的）。
 *
 * ★ 只放行 CORS 预检 OPTIONS：掐了它，正式用户在浏览器 / WebView 里的预检也会挂
 *   （预检不带 Authorization，拦不得）。
 * ★ SSE（GET /rooms/:code/stream）允许 `?token=` 兜底，规则与 routes/gameRoom.routes.streamAuth 逐字一致。
 *   闸跑在路由之前，必须先把 query token 挪进 Authorization，否则**正式用户**用 EventSource 连流时
 *   会被闸的 requireAuth 判成匿名 401 —— 闸只该拦游客，不该改正式用户的鉴权方式。
 *   只认这一条流路径：不把「URL 里带 token」放宽到别的端点（理由见 streamAuth 的注释）。
 */
function guestPlayGate({ message = GUEST_GAME_FORBIDDEN_MESSAGE, feature = "game" } = {}) {
  return function guestPlayGateMiddleware(req, res, next) {
    if (req.method === "OPTIONS") return next();
    if (req.method === "GET" && !req.headers.authorization && /^\/rooms\/[^/]+\/stream$/.test(req.path)) {
      const raw = typeof req.query?.token === "string" ? req.query.token.trim() : "";
      if (raw) req.headers.authorization = `Bearer ${raw}`;
    }

    const decide = () => {
      if (req.user && req.user.guest === true) return next(guestForbidden({ message, feature }));
      return next();
    };

    // 已被别的闸鉴过（req.user 已挂上）：直接判，不再查一次库
    if (req.user) return decide();

    return requireAuth(req, res, (err) => {
      if (err) return next(err);
      req._guestGateAuth = true;
      return decide();
    });
  };
}

module.exports = {
  requireFullAccount,
  guestWriteGate,
  guestPlayGate,
  GUEST_FORBIDDEN_MESSAGE,
  GUEST_GAME_FORBIDDEN_MESSAGE,
  GUEST_AI_FORBIDDEN_MESSAGE,
};
