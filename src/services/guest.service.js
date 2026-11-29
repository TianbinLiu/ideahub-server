// src/services/guest.service.js
// 游客账号的建号 / 续期 / 过期重建 —— 唯一实现。
//
// ★ 幂等是需求本身：同一台设备（同一 guestKey）反复 POST /api/auth/guest 必须拿回**同一个**
//   userId。实现靠 User.guestKeyHash 上的 sparse+unique 索引：并发的两个请求只有一个插得进去，
//   另一个撞 E11000 后回读赢家，绝不建出第二个游客。
//
// ★ 过期（默认 90 天滑动，env GUEST_TTL_DAYS）：只把旧账号的 guestKeyHash **摘掉**、
//   记 guestExpiredAt，然后建新账号；旧账号的数据一条不删 —— 真正的清理是
//   scripts/markInactiveGuests.js 先打标记（guestPurgeMarkedAt），删除留给后续决策。
//   摘掉是一步条件原子更新（filter 带 guestKeyHash），两个并发请求只会有一个摘成功。
//
// ★ 升级过的账号（guest:false）如果 guestKeyHash 还在，也直接返回：同一台设备再用 /guest
//   会回到那个正式账号（设备级会话），不会在它旁边再多开一个游客。见 models/User.js 的字段注释。
const crypto = require("crypto");
const User = require("../models/User");
const { badRequest } = require("../utils/http");
const {
  hashGuestKey,
  guestIdentityOf,
  guestExpiresAt,
  GUEST_KEY_MIN_LEN,
  GUEST_KEY_MAX_LEN,
} = require("../utils/guest");

/** 合成 username/email 撞唯一索引时换尾巴重试的次数（hash 碰撞概率可忽略，纯属兜底） */
const MAX_IDENTITY_RETRY = 3;

function isDuplicateKeyError(err) {
  return Boolean(err && (err.code === 11000 || err.code === 11001));
}

/**
 * 找到 / 创建 / 续期这个设备键对应的游客账号。
 *
 * @param {object} input
 * @param {string} input.guestKey 已归一过的设备键（明文只在内存里过一趟）
 * @param {string} [input.nickname] 可选昵称；传了才覆盖 displayName
 * @returns {Promise<{user: object, created: boolean}>}
 */
async function ensureGuestAccount({ guestKey, nickname }) {
  if (!guestKey) {
    badRequest(`guestKey / deviceId is required (${GUEST_KEY_MIN_LEN}-${GUEST_KEY_MAX_LEN} chars)`);
  }
  const guestKeyHash = hashGuestKey(guestKey);
  const now = new Date();

  let user = await User.findOne({ guestKeyHash });

  // 已经升级成正式账号：同一设备仍能拿回它（换身 token），但不再续游客有效期。
  if (user && user.guest !== true) {
    return { user, created: false };
  }

  // 过期：先摘设备键（数据不动），再按「这台设备还没有游客」往下走。
  if (user && user.guestExpiresAt && new Date(user.guestExpiresAt) <= now) {
    const detached = await User.findOneAndUpdate(
      { _id: user._id, guestKeyHash },
      { $unset: { guestKeyHash: "" }, $set: { guestExpiredAt: now } },
      { returnDocument: "before" }
    )
      .select("_id")
      .lean();
    // 没抢到（另一个并发请求已经摘掉/重建了）就重新读一次，别在这里擅自再建一个。
    if (!detached) {
      const fresh = await User.findOne({ guestKeyHash });
      if (fresh) return { user: fresh, created: false };
    }
    user = null;
  }

  if (user) {
    const patch = { guestExpiresAt: guestExpiresAt(now), guestLastSeenAt: now };
    if (nickname) patch.displayName = nickname;
    const renewed = await User.findByIdAndUpdate(user._id, { $set: patch }, { returnDocument: "after" });
    return { user: renewed || user, created: false };
  }

  const identity = guestIdentityOf(guestKeyHash);
  const base = {
    guest: true,
    guestKeyHash,
    username: identity.username,
    email: identity.email,
    displayName: nickname || identity.displayName,
    passwordHash: "",
    role: "user",
    // 游客**不领**注册点数：points 的默认值是 1000（注册赠送），这里显式压成 0，
    // 等升级成正式账号那一拍再补（那才是这个账号的「注册」，见 guest.controller.upgradeVerify）。
    points: 0,
    emailVerified: false,
    guestCreatedAt: now,
    guestLastSeenAt: now,
    guestExpiresAt: guestExpiresAt(now),
  };

  for (let attempt = 0; ; attempt += 1) {
    // 正常第一发就能成；只有合成 username/email 撞了唯一索引才会换一段随机尾巴重试。
    const tail = attempt === 0 ? "" : crypto.randomBytes(3).toString("hex");
    try {
      const created = await User.create({
        ...base,
        username: `${identity.username}${tail}`,
        email: tail ? `${tail}_${identity.email}` : identity.email,
        displayName: base.displayName,
      });
      return { user: created, created: true };
    } catch (err) {
      if (!isDuplicateKeyError(err)) throw err;
      // 并发建号：另一个请求已经用同一设备键建好了 —— 回读它，本次算「已有」。
      const existing = await User.findOne({ guestKeyHash });
      if (existing) return { user: existing, created: false };
      if (attempt >= MAX_IDENTITY_RETRY) throw err;
    }
  }
}

module.exports = { ensureGuestAccount };
