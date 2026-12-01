/**
 * OAuth 回跳深链：多个 App 同时在线时，各自用自己的 scheme。
 *
 * 背景：鲸鲸启动 App 用 whalemobile://oauth，启梦 App 用 ideahub://oauth。
 * 原来只认 APP_OAUTH_SCHEME 这一个值，鲸鲸启动 App 传上来的 next 会被 safeNextPath 判成
 * 「不是站内路径」而退回 "/"，于是用户在浏览器里登完 Google 被扔到网页版，App 里还是过期状态。
 */

const { appRedirectTargets, matchAppTarget } = require('../src/utils/appDeepLink');

const ENV_KEYS = ['APP_OAUTH_SCHEME', 'APP_OAUTH_SCHEMES'];
let saved = {};

beforeEach(() => {
  saved = {};
  for (const key of ENV_KEYS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

describe('多个 App 的 OAuth 深链', () => {
  test('都没配 → 一个目标都没有（纯 Web 部署）', () => {
    expect(appRedirectTargets()).toEqual([]);
    expect(matchAppTarget('ideahub://oauth')).toBe('');
  });

  test('老的单值配置照旧可用', () => {
    process.env.APP_OAUTH_SCHEME = 'ideahub';
    expect(appRedirectTargets()).toEqual(['ideahub://oauth']);
    expect(matchAppTarget('ideahub://oauth')).toBe('ideahub://oauth');
  });

  test('逗号分隔的多个 scheme 都认（ideahub + whalemobile）', () => {
    process.env.APP_OAUTH_SCHEME = 'ideahub';
    process.env.APP_OAUTH_SCHEMES = 'whalemobile';
    expect(appRedirectTargets().sort()).toEqual(['ideahub://oauth', 'whalemobile://oauth']);
    expect(matchAppTarget('whalemobile://oauth')).toBe('whalemobile://oauth');
    expect(matchAppTarget('ideahub://oauth')).toBe('ideahub://oauth');
  });

  test('重复、带空格、大小写都归一到同一个小写目标', () => {
    process.env.APP_OAUTH_SCHEMES = ' whalemobile , WHALEMOBILE ,whalemobile';
    expect(appRedirectTargets()).toEqual(['whalemobile://oauth']);
  });

  test('不合法的 scheme 直接丢掉，不会变成跳转目标', () => {
    process.env.APP_OAUTH_SCHEMES = 'javascript, http://x, 9bad, ok-scheme';
    expect(appRedirectTargets()).toEqual(['ok-scheme://oauth']);
  });

  test('严格等值：前缀、后缀、大小写变体一律不认（防开放重定向）', () => {
    process.env.APP_OAUTH_SCHEMES = 'whalemobile';
    expect(matchAppTarget('whalemobile://oauth@evil.com')).toBe('');
    expect(matchAppTarget('whalemobile://oauth.evil.com')).toBe('');
    expect(matchAppTarget('whalemobile://oauth/extra')).toBe('');
    expect(matchAppTarget('whalemobile://OAuth')).toBe('');
    expect(matchAppTarget('evil://oauth')).toBe('');
    expect(matchAppTarget('')).toBe('');
  });
});
