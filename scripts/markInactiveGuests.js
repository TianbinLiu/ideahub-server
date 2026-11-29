#!/usr/bin/env node
// scripts/markInactiveGuests.js
// 长期不活跃游客账号的清理**骨架**：这一步只打标记，**绝不删除任何数据**（2026-11-29 主人拍板：
// 「先只做标记 + 脚本骨架，别真的删数据」）。
//
//   npm run mark:inactive-guests            # 只统计（dry-run，默认）
//   npm run mark:inactive-guests -- --mark   # 给命中的游客写 guestPurgeMarkedAt，仍然不删
//   npm run mark:inactive-guests -- --mark --limit 200
//
// 判据（与 docs/api-contract.md「游客账号 → 清理」一字不差）：
//   guest === true、没升级（guestUpgradedAt 为空）、没注销（deactivatedAt 为空），且
//   「最后活跃」早于 GUEST_PURGE_AFTER_DAYS 天前。最后活跃优先 guestLastSeenAt（每次
//   POST /api/auth/guest 续期都会刷新），老数据没有这个字段时退回 createdAt。
//
// ★ 为什么不在这里用 purgeUserCascade 真删：
//   删 User 会牵出卡组/卡/通知/房间/钱包一串级联（services 里已有唯一实现），而「多少天算不活跃、
//   要不要通知、能不能找回」都还没拍板。先只打标记，删除留给后续决策 —— 标记本身可逆、可统计。
// ★ 为什么不加 Mongo TTL：TTL 只会删 User 文档本身，留下来的卡片/卡组没有 owner，比不删更糟。
// ★ 多实例：这是手动运维脚本，不是常驻 worker；同一时间只跑一次（标记用的条件更新本身幂等）。
require("dotenv").config();
const mongoose = require("mongoose");

/** 多少天不活跃算「长期」。90 天是游客有效期，清理阈值要比它宽，默认 180。 */
function purgeAfterDays() {
  const n = Number(process.env.GUEST_PURGE_AFTER_DAYS || 180);
  return Number.isFinite(n) && n > 0 ? n : 180;
}

function argFlag(name) {
  return process.argv.slice(2).includes(name);
}

function argValue(name, fallback) {
  const argv = process.argv.slice(2);
  const eq = argv.find((a) => a.startsWith(`${name}=`));
  if (eq) return eq.slice(name.length + 1);
  const idx = argv.indexOf(name);
  if (idx >= 0 && argv[idx + 1] && !argv[idx + 1].startsWith("--")) return argv[idx + 1];
  return fallback;
}

async function main() {
  const uri = process.env.MONGO_URI || process.env.MONGODB_URI;
  if (!uri) {
    console.error("MONGO_URI 未配置");
    process.exit(1);
  }

  const days = purgeAfterDays();
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const mark = argFlag("--mark");
  const limit = Math.max(1, Number(argValue("--limit", 500)) || 500);

  await mongoose.connect(uri);
  const User = require("../src/models/User");

  // ★ 只碰「仍是游客、没升级、没注销」的账号；已升级的账号属于正式用户，一条都不动。
  const filter = {
    guest: true,
    guestUpgradedAt: null,
    deactivatedAt: null,
    $or: [
      { guestLastSeenAt: { $lt: cutoff } },
      { guestLastSeenAt: null, createdAt: { $lt: cutoff } },
    ],
  };

  const total = await User.countDocuments(filter);
  const candidates = await User.find(filter)
    .sort({ guestLastSeenAt: 1, createdAt: 1 })
    .limit(limit)
    .select("_id username createdAt guestLastSeenAt guestExpiresAt guestPurgeMarkedAt")
    .lean();

  const summary = {
    mode: mark ? "mark" : "dry-run",
    inactiveDays: days,
    cutoff: cutoff.toISOString(),
    matched: total,
    inspected: candidates.length,
    marked: 0,
    alreadyMarked: 0,
    deleted: 0, // 恒为 0：这一步从不删除
  };

  if (mark) {
    // 只标记还没标记过的；条件更新让重复跑幂等，也不会把旧标记时间刷新掉。
    const ids = candidates.filter((u) => !u.guestPurgeMarkedAt).map((u) => u._id);
    summary.alreadyMarked = candidates.length - ids.length;
    if (ids.length) {
      const result = await User.updateMany(
        { _id: { $in: ids }, guestPurgeMarkedAt: null },
        { $set: { guestPurgeMarkedAt: new Date() } }
      );
      summary.marked = Number(result.modifiedCount || 0);
    }
  }

  console.log(`[guests] ${summary.mode}：命中不活跃游客 ${total} 个（阈值 ${days} 天，本次检查 ${candidates.length} 个，上限 ${limit}）`);
  for (const u of candidates.slice(0, 10)) {
    console.log(
      `  ${String(u._id)} ${u.username || ""} createdAt=${u.createdAt?.toISOString?.() || "-"} lastSeen=${
        u.guestLastSeenAt?.toISOString?.() || "-"
      } marked=${u.guestPurgeMarkedAt ? "yes" : "no"}`
    );
  }
  if (candidates.length > 10) console.log(`  …其余 ${candidates.length - 10} 个省略`);
  console.log(`[guests] 结果：${JSON.stringify(summary)}`);
  if (!mark) console.log("[guests] 这是 dry-run，什么都没写；要打标记加 --mark（仍然不会删数据）。");

  await mongoose.disconnect();
}

main().catch(async (e) => {
  console.error(e);
  try {
    await mongoose.disconnect();
  } catch {}
  process.exit(1);
});
