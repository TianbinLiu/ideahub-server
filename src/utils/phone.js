// src/utils/phone.js
// 手机号归一与「中国大陆手机号」判定的**唯一实现**（铁律六）。
//
// 原来这两个函数只长在 controllers/authOtp.controller.js 里；游客绑定手机号（guest.controller）
// 要用同一套判定，所以搬到这里，两处都从这一份 import —— 各写一份的话，登录收的号与
// 绑定收的号迟早一个含 +86、一个不含，症状是「同一个号码提示已被占用 / 又注册出一个新号」。
//
// 只认中国大陆 11 位（1[3-9] 开头）：这是现有短信通道与产品范围，别在这里悄悄放宽。

/** 归一：去空格/连字符，去掉 +86 / 86 前缀，只留 11 位。 */
function normPhone(p) {
  return String(p || "").replace(/[\s-]/g, "").replace(/^\+?86/, "");
}

function isCnMobile(p) {
  return /^1[3-9]\d{9}$/.test(p);
}

module.exports = { normPhone, isCnMobile };
