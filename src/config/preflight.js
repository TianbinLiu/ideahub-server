// 生产配置自检。
//
// 目的：把「配错了但能跑起来」变成「配错了就起不来」，并且允许在【部署之前】
// 单独跑一次（npm run check:config），而不是等部署失败才发现。
//
// 这些值以前缺了也照常启动、等第一个请求进来才炸（JWT_SECRET），
// 或者更糟——静默降级成开发模式：SMS_PROVIDER 漏配会退回把验证码
// 明文打进日志的 dev 通道，谁能看日志谁就能登录任意手机账号。

/**
 * 收集配置问题。
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {{ problems: string[], isProd: boolean }}
 */
function collectConfigProblems(env = process.env) {
  const isProd = env.NODE_ENV === "production";
  const problems = [];

  // 支付：假渠道没有验签，生产环境开着等于任何人都能给自己发 token
  problems.push(...require("./payment").collectPaymentProblems(env));

  // 出片地区门禁（2026-10-26）：VIDEO_REGION_GATE 写了认不出的值（按 observe 跑 = 以为开了、其实只记日志）、
  // 生产配了开发用的 VIDEO_ZONE_FORCE（写 cn = 对海外放开 Seedance）—— 都是「配错了但能跑起来」，规则在 config/videoRegion
  problems.push(...require("./videoRegion").collectVideoRegionProblems(env));

  const secret = env.JWT_SECRET || "";
  if (!secret) problems.push("JWT_SECRET 未设置");
  else if (secret.length < 32) problems.push(`JWT_SECRET 过短（${secret.length} 字符，至少 32）`);
  else if (/^(replace|change|example|test|secret|dev)/i.test(secret)) problems.push("JWT_SECRET 仍是示例值");

  // QQ 登录是可选特性，不配就整个关掉——但**半配**要报出来：
  // 只填了 ID 没填 Key 时服务照常启动，App 里的 QQ 按钮也照常亮着（它只看跑没跑在壳里），
  // 用户点下去才拿到 503。这正是"配错了但能跑起来"那一类，所以在这里就拦住。
  const qqId = env.QQ_APP_ID || "";
  const qqKey = env.QQ_APP_KEY || "";
  if (Boolean(qqId) !== Boolean(qqKey)) {
    problems.push(`QQ 登录只配了一半（${qqId ? "有 QQ_APP_ID 缺 QQ_APP_KEY" : "有 QQ_APP_KEY 缺 QQ_APP_ID"}）`);
  }
  const wxId = env.WECHAT_APP_ID || "";
  const wxSecret = env.WECHAT_APP_SECRET || "";
  if (Boolean(wxId) !== Boolean(wxSecret)) {
    problems.push(`微信登录只配了一半（${wxId ? "有 WECHAT_APP_ID 缺 WECHAT_APP_SECRET" : "有 WECHAT_APP_SECRET 缺 WECHAT_APP_ID"}）`);
  }

  // 注册第二层（2026-11-30）：REGISTER_REQUIRE_OTP 写错不能被静默当关 —— 运维以为打开了、
  // 实际一直没打开，是「配了但没生效」里最坏的一类（第二层本来就是默认关的，肉眼分不出）。
  // 解析规则只在 utils/registerPolicy.parseSwitch 一处；这里只多问一句「是不是认不出」。
  const { parseSwitch } = require("../utils/registerPolicy");
  if (env.REGISTER_REQUIRE_OTP && parseSwitch(env.REGISTER_REQUIRE_OTP) === null) {
    problems.push(
      `REGISTER_REQUIRE_OTP 写了认不出的值（"${env.REGISTER_REQUIRE_OTP}"）：只认 on/off（也接受 true/false、1/0、yes/no）`,
    );
  }

  // 火山 AK/SK（真人肖像授权 OpenAPI）也是可选特性——不配就整个关掉（端点 503）。
  // 但**半配**要报出来：只填一个，签名一定失败，而 app 里"扫码授权"入口照常亮着
  // （它只看端点在不在），用户点下去才拿到 502。同 QQ 那条的"配错了但能跑起来"。
  const volcAk = env.VOLC_AK || "";
  const volcSk = env.VOLC_SK || "";
  if (Boolean(volcAk) !== Boolean(volcSk)) {
    problems.push(`火山 AK/SK 只配了一半（${volcAk ? "有 VOLC_AK 缺 VOLC_SK" : "有 VOLC_SK 缺 VOLC_AK"}）—— 真人肖像授权会签名失败`);
  }

  // 老师人格（tutor）：TUTOR_ENABLED=true 才挂 /api/tutor。开了就要有模型与文件存储，否则又是「配了但能跑起来」——
  // 生成 501、教材上传 503，用户点下去才知道。演示模式（确定性回复、不调模型）在生产必须是显式写下来的决定。
  if (env.TUTOR_ENABLED === "true") {
    const hasKey = env.AI_API_KEY || env.OPENAI_API_KEY;
    if (!hasKey && env.TUTOR_ALLOW_DEMO !== "1") problems.push("TUTOR_ENABLED=true 但没配 AI_API_KEY：老师人格的生成 / 教学 / 蒸馏都要模型（确实要演示模式就显式写 TUTOR_ALLOW_DEMO=1）");
    if (isProd && env.TUTOR_ALLOW_DEMO === "1") problems.push("生产环境不该开 TUTOR_ALLOW_DEMO=1：老师会是确定性演示回复而不报错");
    if (isProd && !(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET)) problems.push("TUTOR_ENABLED=true 但 Cloudinary 三项没配齐：教材直传会 503");
  }

  if (isProd) {
    if (!env.OTP_PEPPER || env.OTP_PEPPER === "dev_pepper_change_me") {
      problems.push("OTP_PEPPER 未设置或仍是默认值（6 位验证码的 sha256 可离线暴破）");
    }
    if (!env.SMS_PROVIDER || env.SMS_PROVIDER === "dev") {
      problems.push("SMS_PROVIDER 未配置真实短信通道（dev 通道会把验证码写进日志）");
    }
    if (!env.CORS_ORIGINS && !env.CLIENT_BASE_URL) {
      problems.push("CORS_ORIGINS / CLIENT_BASE_URL 均未设置，CORS 将对所有来源开放");
    }
    // ★★ 首次告知同意的开关（加州 SB 243 §22602(a)/§22604）。它是**合并之后的一个手工步骤**，
    //   而「忘了打开」与「功能没上线」在系统里长得一模一样：服务照常跑、用户照常聊，
    //   只是那道法定告知从来没出现过。所以在生产环境把「没打开」报出来 ——
    //   真要暂时不开，显式写 COMPANION_REQUIRE_CONSENT=0，让它成为一个有人做过的决定。
    if (!env.COMPANION_REQUIRE_CONSENT) {
      problems.push("COMPANION_REQUIRE_CONSENT 未设置：陪聊的首次告知同意（SB 243）不会生效。确实不开就显式写 0");
    }
    // ★★ MiniMax 两把 key 都配了却没写 MINIMAX_REGION：代码有确定答案（走国际站），
    //   但「钱从哪个账户出、任务落在哪个站」这种事不该由默认值替人决定 ——
    //   尤其任务是绑区域的，选错了那一批在途任务查不到而钱已经扣了。
    if (env.MINIMAX_API_KEY && env.MINIMAX_INTL_API_KEY) {
      const r = String(env.MINIMAX_REGION || "").trim().toLowerCase();
      if (r !== "cn" && r !== "intl") {
        problems.push("MiniMax 中国站与国际站的 key 都配了，但没写 MINIMAX_REGION（cn / intl）—— 不要让默认值替你决定钱从哪边出");
      }
    }
    // ★ 这里原来还有一条硬闸：「生产配了 RUNWAY_API_KEY 但计费没接 → 拒绝启动」，并写明
    //   「接上计费之后要连这条一起删 —— 留着它会让『已经接好了』的那天起不来」。
    //   2026-09-24 那一批已经把 Runway 接进了 billing（`runway.routes.js` 走 chargedCall，
    //   而且**查不到价直接 501、绝不降级成免费**），所以硬闸按当初的约定撤掉。
    //   ⚠ 撤掉的是「不许出网」，不是「随便出网」：价目表 `RUNWAY_TOKENS_PER_SECOND` 里
    //   只有三档有价，别的档位在路由层就被 501 挡住。往那张表里加档位时要拿真实账单校准。
  }

  return { problems, isProd };
}

/** 启动时调用：生产环境有问题则退出码 1，其余环境仅告警 */
function assertProductionConfig(env = process.env) {
  const { problems, isProd } = collectConfigProblems(env);
  if (!problems.length) return;

  const msg = problems.map((p) => `  - ${p}`).join("\n");
  if (isProd) {
    console.error(`❌ 生产配置自检未通过：\n${msg}`);
    process.exit(1);
  }
  console.warn(`⚠️  配置自检提示（非生产环境，仅告警）：\n${msg}`);
}

module.exports = { collectConfigProblems, assertProductionConfig };
