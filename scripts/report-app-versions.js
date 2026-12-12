#!/usr/bin/env node
/**
 * scripts/report-app-versions.js — 「最近 N 天 App 版本分布」离线统计（只读、流式）
 *
 * 回答的问题：`POST /api/auth/register` 打开第二层 OTP（REGISTER_REQUIRE_OTP=on）时，
 * 还有多少请求 / 多少个用户来自不认这一位的包。
 *
 * ★★ 现状先说清楚（2026-12-02 在生产的日志上核过，详见 docs/app-version-distribution.md）：
 *   服务端**没有任何一行日志记 App 版本**。`middleware/appVersion` 只把
 *   `req.appVersion = { name, code, raw }` 挂到请求上，不落盘；nginx 的 log_format（upl）
 *   里没有 `$http_x_app_version`；pm2 日志是应用自己的 console 输出。
 *   所以本脚本在今天的生产日志上会打印「0 条带版本的请求行」—— 这是**正确的结果**，
 *   不是脚本坏了。它的用处有两个：
 *     ① 现在做一次体检（`--probe`），把「量不到」钉成可复现的结论；
 *     ② 补上一行日志之后（见文档「怎么补」），不用改脚本就能出分布。
 *
 * 用法：
 *   node scripts/report-app-versions.js --probe                 # 只体检：有没有版本字段
 *   node scripts/report-app-versions.js                         # 默认：~/.pm2/logs 最近 7 天
 *   node scripts/report-app-versions.js --dir /var/log/nginx --days 7
 *   node scripts/report-app-versions.js --file a.log --file b.log.gz --since 2026-11-25
 *   node scripts/report-app-versions.js --json                  # 机器可读
 *
 * 口径（与文档一致）：
 *   · 请求数 = 时间窗内、解析得出 App 版本的请求行条数；
 *   · 用户数 = 优先 userId（JSON 的 userId / user / uid / req.user 等），**没有 userId 才退回 IP**；
 *     生产在 Cloudflare 后面，nginx 记的是 CF 边缘 IP，按 IP 去重会**严重低估**用户数；
 *   · <2.63（versionCode < 75）的包在 2.63 之前不带版本头 —— 没带 = 分不出「老包」与「不是 App 的请求」，
 *     所以 noVersion 桶单列，**不并进 <75**；
 *   · 版本号↔versionCode：2.63 = 75、2.51 = 63（git log 1b401b64 / 21847c52）。
 *     brief 里「versionCode < 63 即 <2.63」是错的；脚本把 <63、63–74、<75 三档都摆出来。
 *
 * 纪律：只读日志；不打印 IP 明文、不打印 token；大文件按行流式处理（gz 走 gunzip 流）。
 */

"use strict";

const fs = require("fs");
const fsp = require("fs/promises");
const os = require("os");
const path = require("path");
const readline = require("readline");
const zlib = require("zlib");

// ---------- 参数 ----------

const argv = process.argv.slice(2);
const opt = { dirs: [], files: [], days: 7, since: null, probe: false, json: false, maxFiles: 500 };
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  const next = () => {
    const v = argv[++i];
    if (v === undefined) die(`参数 ${a} 少了值`);
    return v;
  };
  if (a === "--dir") opt.dirs.push(next());
  else if (a === "--file") opt.files.push(next());
  else if (a === "--days") opt.days = Number(next());
  else if (a === "--since") opt.since = new Date(next());
  else if (a === "--probe") opt.probe = true;
  else if (a === "--json") opt.json = true;
  else if (a === "--max-files") opt.maxFiles = Number(next());
  else if (a === "-h" || a === "--help") { printHelp(); process.exit(0); }
  else die(`不认识的参数：${a}（--help 看用法）`);
}

function die(msg) { console.error("✖ " + msg); process.exit(2); }
function printHelp() {
  const head = fs.readFileSync(__filename, "utf8").split("*/")[0];
  console.log(head.replace(/^#![^\n]*\n/, "").replace(/^\/\*\*?\s?/, "").replace(/^ \* ?/gm, ""));
}

const SINCE = opt.since && !Number.isNaN(opt.since.getTime())
  ? opt.since
  : new Date(Date.now() - opt.days * 86400000);
const SINCE_MS = SINCE.getTime();
// 轮转文件的 mtime 是它停止写入的那一刻，比内容里最早的行晚一整个周期 —— 选文件时放宽，逐行再精筛。
const MTIME_SLACK_MS = 3 * 86400000;

if (!opt.files.length) {
  opt.dirs = opt.dirs.length
    ? opt.dirs
    : [process.env.PM2_LOG_DIR || path.join(os.homedir(), ".pm2", "logs"), "/var/log/nginx", "/var/log/ideahub"];
}

// ---------- 版本解析（唯一判据，与 middleware/appVersion 同形） ----------

const RAW_RE = /^(\d[\w.-]{0,23})\+(\d{1,9})$/;
const TEXT_PATTERNS = [
  /X-App-Version:\s*([0-9][\w.-]{0,23}\+\d{1,9})/i,
  /x-app-version["']?\s*[=:]\s*["']?([0-9][\w.-]{0,23}\+\d{1,9})/i,
  /appVersion["']?\s*[=:]\s*["']?([0-9][\w.-]{0,23}\+\d{1,9})/i,
  /\bversion=([0-9][\w.-]{0,23}\+\d{1,9})\b/,
];
const VERSION_KEYS = ["x-app-version", "xAppVersion", "appVersion", "app_version", "clientVersion", "client_version"];

function parseRaw(s) {
  if (typeof s !== "string") return null;
  const m = RAW_RE.exec(s.trim());
  return m ? { name: m[1], code: Number(m[2]), raw: s.trim() } : null;
}

function versionOfJson(o, depth = 0) {
  if (!o || typeof o !== "object" || depth > 2) return null;
  for (const k of VERSION_KEYS) {
    const v = o[k];
    if (typeof v === "string") {
      const p = parseRaw(v);
      if (p) return p;
    } else if (v && typeof v === "object") {
      if (typeof v.raw === "string") {
        const p = parseRaw(v.raw);
        if (p) return p;
      }
      if (Number.isFinite(v.code)) return { name: String(v.name || ""), code: Number(v.code), raw: `+${v.code}` };
    }
  }
  if (o.headers && typeof o.headers === "object") {
    const p = versionOfJson(o.headers, depth + 1);
    if (p) return p;
  }
  for (const k of Object.keys(o)) {
    if (k === "headers") continue;
    const v = o[k];
    if (v && typeof v === "object") {
      const p = versionOfJson(v, depth + 1);
      if (p) return p;
    }
  }
  return null;
}

function versionOfText(line) {
  for (const re of TEXT_PATTERNS) {
    const m = re.exec(line);
    if (m) {
      const p = parseRaw(m[1]);
      if (p) return p;
    }
  }
  return null;
}

// ---------- 请求行 / 用户识别 ----------

const NGINX_UPL = /^(\S+) \[([^\]]+)\] "([A-Z]+) (\S+)[^"]*" (\d{3}) /;

function requestInfoOfJson(o) {
  if (!o || typeof o !== "object") return null;
  const method = o.method || o.req_method || (o.req && o.req.method);
  const url = o.url || o.path || o.originalUrl || (o.req && (o.req.url || o.req.path));
  if (typeof method === "string" && typeof url === "string") return { method, url };
  if (typeof o.status === "number" && typeof url === "string") return { method: "", url };
  return null;
}

function userIdOfJson(o) {
  if (!o || typeof o !== "object") return null;
  const cand = [o.userId, o.user_id, o.uid, o.user, o.req && o.req.user && (o.req.user._id || o.req.user.id)];
  for (const c of cand) {
    if (typeof c === "string" && c) return "u:" + c;
    if (typeof c === "number") return "u:" + c;
    if (c && typeof c === "object" && c._id) return "u:" + c._id;
  }
  return null;
}

function ipOfJson(o) {
  if (!o || typeof o !== "object") return null;
  const cand = [o.ip, o.remoteAddr, o.remote_addr, o.req && o.req.ip];
  for (const c of cand) if (typeof c === "string" && c) return "ip:" + c;
  return null;
}

// ---------- 文件发现 ----------

async function discover() {
  const out = opt.files.map((f) => path.resolve(f));
  for (const dir of opt.dirs) {
    const abs = path.resolve(dir);
    let st;
    try { st = await fsp.stat(abs); } catch { continue; }
    if (st.isFile()) { out.push(abs); continue; }
    let entries;
    try { entries = await fsp.readdir(abs, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (!e.isFile() || !/\.log/.test(e.name)) continue; // 只要日志（含 .log.1 / .log.gz）
      const p = path.join(abs, e.name);
      let s;
      try { s = await fsp.stat(p); } catch { continue; }
      if (s.mtimeMs >= SINCE_MS - MTIME_SLACK_MS) out.push(p);
    }
  }
  return [...new Set(out)].slice(0, opt.maxFiles);
}

// ---------- 统计 ----------

const stats = {
  files: [],
  lines: 0,
  requestLines: 0,
  versionLines: 0,
  byCode: new Map(), // code -> { requests, users:Set, name, raw }
  noVersion: { requests: 0, users: new Set() },
  unreadable: [],
  firstTs: null,
  lastTs: null,
  samples: [],
};

function noteTs(ms) {
  if (!Number.isFinite(ms)) return;
  if (stats.firstTs === null || ms < stats.firstTs) stats.firstTs = ms;
  if (stats.lastTs === null || ms > stats.lastTs) stats.lastTs = ms;
}

async function scanFile(file) {
  try {
    await fsp.access(file, fs.constants.R_OK);
  } catch (e) {
    stats.unreadable.push({ file, why: e.code === "EACCES" ? "EACCES（权限不够；nginx 日志是 root:adm 640）" : (e.message || String(e)) });
    return false;
  }
  let streamErr = null;
  const src = fs.createReadStream(file);
  src.on("error", (e) => { streamErr = e; });
  let stream = src;
  if (file.endsWith(".gz")) {
    const gz = zlib.createGunzip();
    gz.on("error", (e) => { streamErr = e; });
    stream = src.pipe(gz);
  }
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  rl.on("error", () => { /* 由 streamErr 统一报 */ });
  let any = false;
  try {
    for await (const line of rl) {
      if (streamErr) break;
      stats.lines++;
      if (!line || line.length > 200000) continue;
      let version = null;
      let json = null;
      if (line[0] === "{") {
        try { json = JSON.parse(line); } catch { /* 非 JSON，按文本兜 */ }
        if (json) version = versionOfJson(json);
      }
      if (!version) version = versionOfText(line);

      let reqInfo = json ? requestInfoOfJson(json) : null;
      let ipKey = json ? ipOfJson(json) : null;
      let tsMs = NaN;
      if (!reqInfo) {
        const m = NGINX_UPL.exec(line);
        if (m) {
          reqInfo = { method: m[3], url: m[4] };
          ipKey = "ip:" + m[1];
          tsMs = Date.parse(m[2].replace(":", " "));
        }
      }
      if (json && json.time) tsMs = Date.parse(json.time);
      if (json && json.timestamp) tsMs = Date.parse(json.timestamp);

      if (!reqInfo) continue;
      if (Number.isFinite(tsMs) && tsMs < SINCE_MS) continue; // 轮转文件里窗外的行
      noteTs(tsMs);
      stats.requestLines++;
      if (!version) {
        stats.noVersion.requests++;
        if (ipKey) stats.noVersion.users.add(ipKey);
        if (stats.samples.length < 3) stats.samples.push(line.slice(0, 220));
        continue;
      }
      any = true;
      stats.versionLines++;
      const cur = stats.byCode.get(version.code) || { requests: 0, users: new Set(), name: version.name || "", raw: version.raw };
      cur.requests++;
      if (!cur.name && version.name) cur.name = version.name;
      const userKey = (json && userIdOfJson(json)) || ipKey;
      if (userKey) cur.users.add(userKey);
      stats.byCode.set(version.code, cur);
    }
  } catch (e) {
    if (e && e.code === "ENOENT") { /* 列目录后被删：跳过 */ }
    else if (!streamErr) streamErr = e;
  } finally {
    rl.close();
    stream.destroy?.();
  }
  if (streamErr) {
    stats.unreadable.push({ file, why: streamErr.code === "EACCES" ? "EACCES（权限不够；nginx 日志是 root:adm 640）" : (streamErr.message || String(streamErr)) });
  }
  return any;
}

// ---------- 输出 ----------

function fmtTs(ms) { return ms === null ? "-" : new Date(ms).toISOString().replace("T", " ").slice(0, 19) + "Z"; }
function pct(n, d) { return d ? ((n / d) * 100).toFixed(1) + "%" : "-"; }
function redactIp(s) { return s.replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, "<ip>"); }

function summarize() {
  const rows = [...stats.byCode.entries()]
    .map(([code, v]) => ({ code, name: v.name, raw: v.raw, requests: v.requests, users: v.users.size }))
    .sort((a, b) => b.requests - a.requests);

  const bands = {
    lt63: { requests: 0, users: new Set() },
    mid: { requests: 0, users: new Set() }, // 63–74：brief 的阈值会漏掉的那一档
    lt75: { requests: 0, users: new Set() },
    ge75: { requests: 0, users: new Set() },
  };
  for (const [code, v] of stats.byCode.entries()) {
    if (code < 63) { bands.lt63.requests += v.requests; v.users.forEach((u) => bands.lt63.users.add(u)); }
    if (code >= 63 && code < 75) { bands.mid.requests += v.requests; v.users.forEach((u) => bands.mid.users.add(u)); }
    if (code < 75) { bands.lt75.requests += v.requests; v.users.forEach((u) => bands.lt75.users.add(u)); }
    else { bands.ge75.requests += v.requests; v.users.forEach((u) => bands.ge75.users.add(u)); }
  }
  const allUsers = new Set();
  for (const v of stats.byCode.values()) v.users.forEach((u) => allUsers.add(u));
  const shaped = Object.fromEntries(Object.entries(bands).map(([k, v]) => [k, { requests: v.requests, users: v.users.size }]));

  return {
    window: { since: SINCE.toISOString(), until: new Date().toISOString(), days: opt.days },
    files: stats.files,
    unreadable: stats.unreadable,
    lines: stats.lines,
    requestLines: stats.requestLines,
    versionLines: stats.versionLines,
    totalUsers: allUsers.size,
    noVersion: { requests: stats.noVersion.requests, users: stats.noVersion.users.size },
    bands: shaped,
    top: rows.slice(0, 5),
    all: rows,
    firstTs: stats.firstTs,
    lastTs: stats.lastTs,
    samples: stats.samples.map(redactIp),
  };
}

async function main() {
  const files = await discover();
  for (const f of files) {
    const any = await scanFile(f);
    stats.files.push({ file: f, versionSeen: any });
  }
  const r = summarize();

  if (opt.json) { console.log(JSON.stringify(r, null, 2)); return; }

  if (opt.probe) {
    console.log("=== 体检：日志里到底有没有 App 版本 ===（窗口 " + opt.days + " 天，自 " + fmtTs(r.firstTs === null ? SINCE_MS : r.firstTs) + " 起）");
    console.log("文件：发现 " + files.length + " 个，读不了 " + r.unreadable.length + " 个");
    const bad = new Set(r.unreadable.map((u) => u.file));
    for (const f of r.files.slice(0, 12)) {
      const tag = bad.has(f.file) ? "读不了      " : f.versionSeen ? "有版本字段  " : "无版本字段  ";
      console.log("  " + tag + f.file);
    }
    if (r.files.length > 12) console.log("  …另有 " + (r.files.length - 12) + " 个文件");
    console.log("行数：" + r.lines + "，请求行 " + r.requestLines + "，带版本 " + r.versionLines);
    if (r.versionLines) {
      console.log("✓ 有 " + r.versionLines + " 条带版本的请求行，可以直接跑统计（去掉 --probe）。");
    } else {
      console.log("✗ 0 条带版本 —— 这套日志量不出分布。原因与补法见 docs/app-version-distribution.md。");
      if (r.noVersion.requests) {
        console.log("  参考：识别到 " + r.noVersion.requests + " 条请求行（去重 " + r.noVersion.users + "），没有一条带版本；样例行：");
        for (const s of r.samples) console.log("    " + s);
      }
    }
    if (r.unreadable.length) {
      console.log("读不了的文件：");
      for (const u of r.unreadable.slice(0, 6)) console.log("  " + u.file + " —— " + u.why);
    }
    return;
  }

  console.log("=== App 版本分布（最近 " + opt.days + " 天，只读统计） ===");
  console.log("时间窗：" + fmtTs(r.firstTs) + " → " + fmtTs(r.lastTs) + "（按日志行时间戳）");
  console.log("文件：发现 " + files.length + " 个，读不了 " + r.unreadable.length + " 个");
  console.log("行数：" + r.lines + "（请求行 " + r.requestLines + "，其中带 App 版本 " + r.versionLines + "）");

  if (!r.versionLines) {
    console.log("");
    console.log("⚠ 0 条带 App 版本的请求行 —— 当前日志里没有这个字段，这份分布**不存在**，不是脚本算错。");
    console.log("  已确认：src/middleware/appVersion.js 只把版本挂到 req.appVersion，没有任何 logger 写它；");
    console.log("          /etc/nginx/nginx.conf 的 log_format(upl) 里没有 $http_x_app_version。");
    console.log("  要量分布：先补一行日志（docs/app-version-distribution.md「怎么补」），再回来跑本脚本。");
    if (r.noVersion.requests) {
      console.log("  参考：窗口内识别到 " + r.noVersion.requests + " 条请求行（去重 " + r.noVersion.users + "），没有一条带版本。");
      for (const s of r.samples) console.log("    sample: " + s);
    }
  } else {
    console.log("");
    console.log("按 versionCode 分桶（请求数 / 独立用户数）：");
    const lines = [
      ["lt63", "<63（<2.51；brief 的阈值）"],
      ["mid", "63–74（2.51–2.62；brief 会漏掉）"],
      ["lt75", "<75（<2.63；真正的分界）"],
      ["ge75", ">=75（>=2.63；走 email verify）"],
    ];
    for (const [k, label] of lines) {
      const b = r.bands[k];
      console.log("  " + label.padEnd(30) + " 请求 " + String(b.requests).padStart(6) + " (" + pct(b.requests, r.versionLines).padStart(6) + ")  用户 " + String(b.users).padStart(5) + " (" + pct(b.users, r.totalUsers).padStart(6) + ")");
    }
    console.log("  " + "noVersion（无法归因）".padEnd(28) + " 请求 " + String(r.noVersion.requests).padStart(6) + " (" + pct(r.noVersion.requests, r.requestLines).padStart(6) + ")  用户 " + String(r.noVersion.users).padStart(5));
    console.log("");
    console.log("Top 5 版本（按请求数）：");
    for (const t of r.top) {
      console.log("  " + String(t.raw || t.name || "?").padEnd(16) + " code=" + String(t.code).padStart(3) + "  请求 " + String(t.requests).padStart(6) + "  用户 " + String(t.users).padStart(5));
    }
    console.log("");
    console.log("口径：用户数优先 userId，没有才按 IP；生产在 Cloudflare 后面，IP 是 CF 边缘 IP，会低估。");
    console.log("判据：<75（<2.63）的包才调用 /api/auth/register；>=75 走 /api/auth/email/register/verify，不受 OTP 开关影响。");
  }

  if (r.unreadable.length) {
    console.log("");
    console.log("读不了的文件（结论不变，只是样本变少）：");
    for (const u of r.unreadable.slice(0, 6)) console.log("  " + u.file + " —— " + u.why);
  }
}

main().catch((e) => { console.error("✖ " + ((e && e.stack) || e)); process.exit(1); });
