// src/middleware/guest.js
// 游客能力位：能看、能玩（大厅 / 对局）、能聊天、能补资料；**不能**发布 / 评论 / 关注 / 私信 / 购买等写操作。
//
// ★ 为什么是「按路由前缀 + HTTP 方法」的闸，而不是逐条路由去加中间件：
//   - 判定规则只有一条（「游客 + 非 GET/HEAD/OPTIONS」→ 403），逐条挂的话每加一条写路由
//     都要重新回答一次「游客能不能打它」，答错不报错 —— 与封禁那道门同一个教训；
//   - 前缀名单集中写在 app.js 一处（哪些域游客不能写、为什么），一眼能审。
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

function guestForbidden() {
  return new AppError({
    code: CODES.GUEST_FORBIDDEN,
    status: 403,
    message: GUEST_FORBIDDEN_MESSAGE,
    // App 拿这个提示直接跳绑定页（路径与 docs/api-contract.md 的游客一节一致）
    details: { bind: "/api/auth/guest/upgrade/start" },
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
 * 前缀级游客写闸。
 * @param {object} [opts]
 * @param {Array<RegExp|string>} [opts.allow] 该前缀下**允许游客写**的子路径（相对挂载点，如 /videos/:id/play 的 /videos/x/play）
 */
function guestWriteGate({ allow = [] } = {}) {
  const allowList = allow.map((re) => (re instanceof RegExp ? re : new RegExp(re)));

  return function guestWriteGateMiddleware(req, res, next) {
    // 读操作一律放行（游客能逛、能看视频、能进大厅看房间）
    if (SAFE_METHODS.has(req.method)) return next();
    if (allowList.some((re) => re.test(req.path))) return next();

    const decide = () => {
      if (req.user && req.user.guest === true) return next(guestForbidden());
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

module.exports = { requireFullAccount, guestWriteGate, GUEST_FORBIDDEN_MESSAGE };
