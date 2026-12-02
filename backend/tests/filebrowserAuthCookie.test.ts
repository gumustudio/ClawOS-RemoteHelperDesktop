import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs/promises';

import { createScopedSessionToken, verifyScopedSessionToken } from '../src/utils/authSession';

test('filebrowser auth cookie uses purpose-scoped expiring session token', async () => {
  const password = 'audit-password';
  const session = createScopedSessionToken(password, 'filebrowser');

  assert.ok(session.token.length > 0);
  assert.ok(session.expiresAt > Date.now());
  // 与主会话同机制：随机 nonce + 过期时间 + HMAC，不再是静态 sha256(密码)。
  assert.notEqual(session.token, createScopedSessionToken(password, 'filebrowser').token);
  assert.equal(verifyScopedSessionToken(session.token, password, 'filebrowser'), session.expiresAt);
});

test('filebrowser cookie token is rejected for other purposes, wrong password, or tampering', async () => {
  const password = 'audit-password';
  const fileBrowserToken = createScopedSessionToken(password, 'filebrowser').token;
  const mediaToken = createScopedSessionToken(password, 'media').token;
  const sessionToken = createScopedSessionToken(password, 'session').token;

  assert.equal(verifyScopedSessionToken(mediaToken, password, 'filebrowser'), null);
  assert.equal(verifyScopedSessionToken(sessionToken, password, 'filebrowser'), null);
  assert.equal(verifyScopedSessionToken(fileBrowserToken, 'wrong-password', 'filebrowser'), null);
  assert.equal(verifyScopedSessionToken(`${fileBrowserToken}x`, password, 'filebrowser'), null);
});

test('filebrowser cookie token expires after 24 hours', async () => {
  const password = 'audit-password';
  const now = Date.now();
  const session = createScopedSessionToken(password, 'filebrowser', now);

  assert.equal(verifyScopedSessionToken(session.token, password, 'filebrowser', now + 1), session.expiresAt);
  assert.equal(verifyScopedSessionToken(session.token, password, 'filebrowser', session.expiresAt + 1), null);
});

test('server issues filebrowser and media cookies as expiring scoped session cookies', async () => {
  const serverSource = await fs.readFile(new URL('../src/server.ts', import.meta.url), 'utf8');

  assert.match(serverSource, /FILEBROWSER_AUTH_COOKIE = 'clawos_filebrowser_auth'/);
  assert.match(serverSource, /MEDIA_AUTH_COOKIE = 'clawos_media_auth'/);
  assert.match(serverSource, /createScopedSessionToken\(CLAWOS_PASSWORD, 'filebrowser'\)/);
  assert.match(serverSource, /createScopedSessionToken\(CLAWOS_PASSWORD, 'media'\)/);
  assert.match(serverSource, /serializeScopedSessionCookie\(FILEBROWSER_AUTH_COOKIE/);
  assert.match(serverSource, /serializeScopedSessionCookie\(MEDIA_AUTH_COOKIE/);
  assert.match(serverSource, /verifyScopedSessionToken\(token, CLAWOS_PASSWORD, 'filebrowser'\)/);
  assert.doesNotMatch(serverSource, /buildFileBrowserAuthCookie/);
});
