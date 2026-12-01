/**
 * App 深链回跳目标（形如 `ideahub://oauth`、`whalemobile://oauth`）。
 *
 * 为什么需要它：Google 对**嵌入式 WebView** 的授权请求一律返回 disallowed_useragent
 * （反钓鱼策略，绕不过）。所以 App 必须把授权页交给系统浏览器，登完之后没法再回到
 * WebView 里的某个路径 —— 只能靠自定义 scheme 把人送回 App。
 *
 * ★ 只认【完全相等】，不做前缀匹配：`startsWith(scheme + "://")` 这种写法会放行
 *   `ideahub://oauth@evil.com/`、`ideahub://oauth.evil.com` 之类，等于把开放重定向
 *   从另一个门放回来。App 只会发这一个固定串，没有放宽的理由。
 * ★ 一个进程可能同时服务多个 App：启梦 App 用 `ideahub`，鲸鲸启动 App 用 `whalemobile`。
 *   `APP_OAUTH_SCHEMES` 是逗号分隔的多个；`APP_OAUTH_SCHEME` 是原来的单值配置，保持兼容。
 * ★ 一个都没配就整个特性关闭（返回空数组），纯 Web 部署不会因为多了这段代码而多出跳转目标。
 */

// 语法上合法、但绝不该出现在回跳里的 scheme（浏览器会把它们当可执行/本地资源处理）
const BLOCKED = new Set(["javascript", "data", "file", "vbscript", "about", "blob", "chrome", "intent"]);

function configuredSchemes() {
  const raw = [process.env.APP_OAUTH_SCHEME, ...String(process.env.APP_OAUTH_SCHEMES || "").split(",")]
    .map((value) => String(value || "").trim())
    .filter(Boolean);
  const schemes = new Set();
  for (const scheme of raw) {
    const lower = scheme.toLowerCase();
    if (/^[a-z][a-z0-9+.-]*$/i.test(scheme) && !BLOCKED.has(lower)) schemes.add(lower);
  }
  return [...schemes];
}

/** 所有允许的深链（`scheme://oauth`），顺序稳定 */
function appRedirectTargets() {
  return configuredSchemes().map((scheme) => `${scheme}://oauth`);
}

/** 命中的那个深链（严格等值）；没命中返回空串 */
function matchAppTarget(next) {
  const value = String(next || "");
  return appRedirectTargets().find((target) => target === value) || "";
}

module.exports = { appRedirectTargets, matchAppTarget };
