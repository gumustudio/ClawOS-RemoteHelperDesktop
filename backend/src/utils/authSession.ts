import crypto from 'crypto';

export const AUTH_SESSION_COOKIE = 'clawos_session';
export const AUTH_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
export const AUTH_SESSION_TTL_MS = AUTH_SESSION_TTL_SECONDS * 1000;
// 剩余有效期低于一半（3.5 天）时触发滑动续期：
// 正常使用强度下约每 3.5 天静默重签一次，连续 7 天不用才需要重新登录。
export const AUTH_SESSION_RENEWAL_THRESHOLD_MS = AUTH_SESSION_TTL_MS / 2;

// 主会话、媒体流、FileBrowser 代理共用同一套"随机 nonce + 过期时间 + HMAC"token 机制，
// 仅以 purpose 区分签名密钥，避免静态 sha256(密码) cookie 永不过期且可离线推导的问题。
export type AuthSessionPurpose = 'session' | 'media' | 'filebrowser';

const PURPOSE_SIGNING_LABELS: Record<AuthSessionPurpose, string> = {
  session: 'clawos-session',
  media: 'clawos-media-session',
  filebrowser: 'clawos-filebrowser-session',
};

interface AuthSessionToken {
  token: string;
  expiresAt: number;
}

function getSigningKey(password: string, purpose: AuthSessionPurpose): Buffer {
  return crypto.createHash('sha256').update(`${PURPOSE_SIGNING_LABELS[purpose]}:${password}`).digest();
}

function signPayload(payload: string, password: string, purpose: AuthSessionPurpose): string {
  return crypto.createHmac('sha256', getSigningKey(password, purpose)).update(payload).digest('base64url');
}

function signaturesMatch(actual: string, expected: string): boolean {
  const actualBuffer = Buffer.from(actual);
  const expectedBuffer = Buffer.from(expected);
  return actualBuffer.length === expectedBuffer.length && crypto.timingSafeEqual(actualBuffer, expectedBuffer);
}

export function createScopedSessionToken(
  password: string,
  purpose: AuthSessionPurpose,
  now = Date.now(),
  nonce = crypto.randomBytes(16).toString('base64url')
): AuthSessionToken {
  const expiresAt = now + AUTH_SESSION_TTL_MS;
  const payload = `v1.${expiresAt}.${nonce}`;
  return {
    token: `${payload}.${signPayload(payload, password, purpose)}`,
    expiresAt,
  };
}

export function verifyScopedSessionToken(token: string, password: string, purpose: AuthSessionPurpose, now = Date.now()): number | null {
  if (!token || !password) {
    return null;
  }

  const [version, rawExpiresAt, nonce, signature, ...extra] = token.split('.');
  const expiresAt = Number(rawExpiresAt);
  if (
    version !== 'v1' ||
    extra.length > 0 ||
    !nonce ||
    !signature ||
    !Number.isSafeInteger(expiresAt) ||
    expiresAt <= now
  ) {
    return null;
  }

  const payload = `${version}.${expiresAt}.${nonce}`;
  return signaturesMatch(signature, signPayload(payload, password, purpose)) ? expiresAt : null;
}

export function createAuthSessionToken(
  password: string,
  now = Date.now(),
  nonce = crypto.randomBytes(16).toString('base64url')
): AuthSessionToken {
  return createScopedSessionToken(password, 'session', now, nonce);
}

export function verifyAuthSessionToken(token: string, password: string, now = Date.now()): number | null {
  return verifyScopedSessionToken(token, password, 'session', now);
}

// 滑动续期判定：会话仍有效但剩余时间过半衰点时应当重签。
export function needsSessionRenewal(expiresAt: number, now = Date.now()): boolean {
  return expiresAt - now < AUTH_SESSION_RENEWAL_THRESHOLD_MS;
}

export function readCookieValue(cookieHeader: string | undefined, cookieName: string): string | null {
  if (!cookieHeader) {
    return null;
  }

  for (const rawCookie of cookieHeader.split(';')) {
    const [rawName, ...rawValueParts] = rawCookie.trim().split('=');
    if (rawName === cookieName) {
      try {
        return decodeURIComponent(rawValueParts.join('='));
      } catch {
        return null;
      }
    }
  }

  return null;
}

export function serializeAuthSessionCookie(token: string, expiresAt: number, secure: boolean): string {
  return serializeScopedSessionCookie(AUTH_SESSION_COOKIE, token, expiresAt, secure, 'Strict');
}

export function serializeScopedSessionCookie(
  cookieName: string,
  token: string,
  expiresAt: number,
  secure: boolean,
  sameSite: 'Lax' | 'Strict' = 'Lax'
): string {
  const cookieParts = [
    `${cookieName}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `SameSite=${sameSite}`,
    `Max-Age=${AUTH_SESSION_TTL_SECONDS}`,
    `Expires=${new Date(expiresAt).toUTCString()}`,
  ];

  if (secure) {
    cookieParts.push('Secure');
  }

  return cookieParts.join('; ');
}

export function serializeExpiredCookie(cookieName: string, secure: boolean, sameSite: 'Lax' | 'Strict' = 'Lax'): string {
  const cookieParts = [
    `${cookieName}=`,
    'Path=/',
    'HttpOnly',
    `SameSite=${sameSite}`,
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ];

  if (secure) {
    cookieParts.push('Secure');
  }

  return cookieParts.join('; ');
}
