import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AUTH_SESSION_COOKIE,
  AUTH_SESSION_RENEWAL_THRESHOLD_MS,
  AUTH_SESSION_TTL_MS,
  AUTH_SESSION_TTL_SECONDS,
  createAuthSessionToken,
  needsSessionRenewal,
  readCookieValue,
  serializeAuthSessionCookie,
  serializeExpiredCookie,
  verifyAuthSessionToken,
} from '../src/utils/authSession';

const PASSWORD = 'test-password';
const NOW = Date.UTC(2026, 7, 20, 12, 0, 0);

test('auth session token stays valid for the configured TTL (7 days) and then expires', () => {
  const session = createAuthSessionToken(PASSWORD, NOW, 'fixed-nonce');

  assert.equal(session.expiresAt, NOW + AUTH_SESSION_TTL_MS);
  assert.equal(AUTH_SESSION_TTL_MS, 7 * 24 * 60 * 60 * 1000);
  assert.equal(verifyAuthSessionToken(session.token, PASSWORD, NOW + AUTH_SESSION_TTL_MS - 1), session.expiresAt);
  assert.equal(verifyAuthSessionToken(session.token, PASSWORD, NOW + AUTH_SESSION_TTL_MS), null);
});

test('session renewal triggers only after crossing the half-life threshold', () => {
  // 刚签发：剩余 = 全程（7 天）> 半衰点（3.5 天），不续期
  assert.equal(needsSessionRenewal(NOW + AUTH_SESSION_TTL_MS, NOW), false);
  // 剩余恰好等于半衰点：不续期（严格小于才触发）
  assert.equal(needsSessionRenewal(NOW + AUTH_SESSION_RENEWAL_THRESHOLD_MS, NOW), false);
  // 剩余略小于半衰点：触发续期
  assert.equal(needsSessionRenewal(NOW + AUTH_SESSION_RENEWAL_THRESHOLD_MS - 1, NOW), true);
  // 即将到期：触发续期
  assert.equal(needsSessionRenewal(NOW + 60_000, NOW), true);
  // 已过期：仍判定需要处理（由过期分支清除 cookie，不会走到续期）
  assert.equal(needsSessionRenewal(NOW - 1, NOW), true);
});

test('auth session token rejects password changes and tampering', () => {
  const session = createAuthSessionToken(PASSWORD, NOW, 'fixed-nonce');

  assert.equal(verifyAuthSessionToken(session.token, 'changed-password', NOW), null);
  assert.equal(verifyAuthSessionToken(`${session.token}tampered`, PASSWORD, NOW), null);
});

test('auth session cookie is persistent, HttpOnly, strict same-site and secure when requested', () => {
  const session = createAuthSessionToken(PASSWORD, NOW, 'fixed-nonce');
  const cookie = serializeAuthSessionCookie(session.token, session.expiresAt, true);

  assert.match(cookie, new RegExp(`^${AUTH_SESSION_COOKIE}=`));
  assert.match(cookie, /Path=\//);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, new RegExp(`Max-Age=${AUTH_SESSION_TTL_SECONDS}`));
  assert.match(cookie, /Secure/);
  assert.equal(readCookieValue(`another=value; ${cookie.split(';')[0]}`, AUTH_SESSION_COOKIE), session.token);
});

test('expired cookie clears the session immediately', () => {
  const cookie = serializeExpiredCookie(AUTH_SESSION_COOKIE, false, 'Strict');

  assert.match(cookie, new RegExp(`^${AUTH_SESSION_COOKIE}=`));
  assert.match(cookie, /Max-Age=0/);
  assert.match(cookie, /SameSite=Strict/);
  assert.doesNotMatch(cookie, /Secure/);
});
