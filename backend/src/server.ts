import express from 'express';
import cors from 'cors';
import compression from 'compression';
import dotenv from 'dotenv';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { ClientRequest, IncomingMessage, ServerResponse } from 'http';
import type { Socket } from 'net';
import { monitorEventLoopDelay } from 'perf_hooks';
import { createProxyMiddleware, responseInterceptor } from 'http-proxy-middleware';
import apiRoutes from './routes/index';
import { logger } from './utils/logger';
import { clearQuarkAuthSession, getCachedQuarkAuthSession, readQuarkAuthSession, updateQuarkAuthSession } from './utils/quarkAuth';
import { initCronJobs } from './routes/cron';
import { initStockAnalysisScheduler } from './services/stock-analysis/scheduler';
import {
  AUTH_SESSION_COOKIE,
  createAuthSessionToken,
  createScopedSessionToken,
  needsSessionRenewal,
  readCookieValue,
  serializeAuthSessionCookie,
  serializeExpiredCookie,
  serializeScopedSessionCookie,
  verifyAuthSessionToken,
  verifyScopedSessionToken,
} from './utils/authSession';
import { assertServerPasswordConfigured, isAllowedCorsOrigin, parseAllowedOrigins } from './utils/requestSecurity';
import {
  buildDshUnavailablePage,
  DSH_TARGET,
  getDshProxyPrefix,
  getDshSessionCookie,
  getDshUpstreamPath,
  injectDshProxyBootstrap,
  invalidateDshSession,
  rewriteDshLocation,
  rewriteDshSetCookie,
  rewriteDshText,
} from './utils/dshProxy';

dotenv.config();

const app = express();
app.set('trust proxy', 'loopback');
const PORT = process.env.PORT || 3001;
const SERVER_STARTED_AT = Date.now();
const PERFORMANCE_LOG_PATH = path.resolve(__dirname, '../logs/http-performance.log');
const PERFORMANCE_LOG_MAX_BYTES = 10 * 1024 * 1024;
const SLOW_REQUEST_MS = 1000;
let inFlightRequests = 0;
const eventLoopDelay = monitorEventLoopDelay({ resolution: 20 });
eventLoopDelay.enable();
let performanceLogRotationPromise: Promise<void> | null = null;
const FILEBROWSER_TARGET = 'http://127.0.0.1:18790';
const FILEBROWSER_BASE_PATH = '/proxy/filebrowser';
const FILEBROWSER_AUTH_COOKIE = 'clawos_filebrowser_auth';
const MEDIA_AUTH_COOKIE = 'clawos_media_auth';
const QUARK_AUTH_TARGET = 'https://pan.quark.cn';
const QUARK_UOP_TARGET = 'https://uop.quark.cn';
function appendPerformanceLog(line: string): void {
  void fs.promises.mkdir(path.dirname(PERFORMANCE_LOG_PATH), { recursive: true })
    .then(async () => {
      await fs.promises.appendFile(PERFORMANCE_LOG_PATH, `${line}\n`, 'utf8');
      if (!performanceLogRotationPromise) {
        performanceLogRotationPromise = rotatePerformanceLogIfNeeded().finally(() => {
          performanceLogRotationPromise = null;
        });
      }
    })
    .catch((error) => {
      logger.warn(`Performance log write failed: ${error.message}`, { module: 'Perf' });
    });
}

async function rotatePerformanceLogIfNeeded(): Promise<void> {
  try {
    const stat = await fs.promises.stat(PERFORMANCE_LOG_PATH);
    if (stat.size <= PERFORMANCE_LOG_MAX_BYTES) {
      return;
    }

    const rotatedPath = `${PERFORMANCE_LOG_PATH}.1`;
    await fs.promises.rm(rotatedPath, { force: true });
    await fs.promises.rename(PERFORMANCE_LOG_PATH, rotatedPath);
  } catch (error: any) {
    if (error?.code !== 'ENOENT') {
      logger.warn(`Performance log rotation failed: ${error.message}`, { module: 'Perf' });
    }
  }
}

function formatLogUrl(req: express.Request): string {
  const originalUrl = req.originalUrl || req.url || '/';
  let sanitizedUrl = originalUrl;
  try {
    const parsed = new URL(originalUrl, 'http://clawos.local');
    for (const key of ['code', 'state', 'token', 'cookie', 'refresh_token', 'access_token']) {
      if (parsed.searchParams.has(key)) {
        parsed.searchParams.set(key, '[redacted]');
      }
    }
    sanitizedUrl = `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    // Keep the original path when it is not a valid URL.
  }
  return sanitizedUrl.length > 300 ? `${sanitizedUrl.slice(0, 300)}...` : sanitizedUrl;
}

function getEventLoopDelayMs(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.round(value / 1_000_000);
}

function startPerformanceHeartbeat(): void {
  let previousCpuUsage = process.cpuUsage();
  let previousWallTime = process.hrtime.bigint();

  setInterval(() => {
    const currentCpuUsage = process.cpuUsage();
    const currentWallTime = process.hrtime.bigint();
    const elapsedMicros = Number(currentWallTime - previousWallTime) / 1000;
    const cpuDeltaMicros = (currentCpuUsage.user - previousCpuUsage.user) + (currentCpuUsage.system - previousCpuUsage.system);
    const cpuPercent = elapsedMicros > 0 ? (cpuDeltaMicros / elapsedMicros) * 100 : 0;
    const memory = process.memoryUsage();
    const p95LagMs = getEventLoopDelayMs(eventLoopDelay.percentile(95));
    const maxLagMs = getEventLoopDelayMs(eventLoopDelay.max);

    appendPerformanceLog(JSON.stringify({
      ts: new Date().toISOString(),
      type: 'heartbeat',
      uptimeMs: Date.now() - SERVER_STARTED_AT,
      inFlightRequests,
      cpuPercent: Math.round(cpuPercent * 10) / 10,
      rssMb: Math.round(memory.rss / 1024 / 1024),
      heapUsedMb: Math.round(memory.heapUsed / 1024 / 1024),
      eventLoopDelayP95Ms: p95LagMs,
      eventLoopDelayMaxMs: maxLagMs,
    }));

    previousCpuUsage = currentCpuUsage;
    previousWallTime = currentWallTime;
    eventLoopDelay.reset();
  }, 5000).unref();
}

function resolveClawosPassword(): string {
  const envPassword = process.env.CLAWOS_PASSWORD?.trim();
  if (envPassword) {
    return envPassword;
  }

  const homeDir = process.env.HOME?.trim() || os.homedir();
  const clawosEnvPath = path.join(homeDir, '.clawos', '.env');
  try {
    const parsedEnv = dotenv.parse(fs.readFileSync(clawosEnvPath, 'utf8'));
    return parsedEnv.CLAWOS_PASSWORD?.trim() ?? '';
  } catch {
    return '';
  }
}

const CLAWOS_PASSWORD = resolveClawosPassword();
assertServerPasswordConfigured(CLAWOS_PASSWORD);
void initCronJobs();
initStockAnalysisScheduler();

// FileBrowser 代理与媒体流走按用途签名的 HMAC 会话 token（24h 过期），
// 与主会话同一机制，替代旧的静态 sha256(密码) cookie（无过期且可离线推导）。
function hasValidFileBrowserCookie(req: express.Request): boolean {
  if (!CLAWOS_PASSWORD) {
    return false;
  }
  const token = readCookieValue(req.headers.cookie, FILEBROWSER_AUTH_COOKIE);
  return token !== null && verifyScopedSessionToken(token, CLAWOS_PASSWORD, 'filebrowser') !== null;
}

function hasValidMediaCookie(req: express.Request): boolean {
  if (!CLAWOS_PASSWORD) {
    return false;
  }
  const token = readCookieValue(req.headers.cookie, MEDIA_AUTH_COOKIE);
  return token !== null && verifyScopedSessionToken(token, CLAWOS_PASSWORD, 'media') !== null;
}

function isSecureRequest(req: express.Request): boolean {
  return req.secure || req.headers['x-forwarded-proto'] === 'https';
}

function getAuthSessionExpiryFromCookie(cookieHeader: string | undefined): number | null {
  const token = readCookieValue(cookieHeader, AUTH_SESSION_COOKIE);
  return token ? verifyAuthSessionToken(token, CLAWOS_PASSWORD) : null;
}

function getAuthSessionExpiry(req: express.Request): number | null {
  return getAuthSessionExpiryFromCookie(req.headers.cookie);
}

// 滑动续期：主会话剩余有效期过半衰点（3.5 天）时，重签全部三张 cookie
// （主会话/媒体流/FileBrowser 代理必须同步，否则会出现主会话还活着、
// 音乐播放或文件总管 iframe 先失效的半死状态）。返回新的到期时间，
// 未触发续期返回 null。旧 token 是无状态 HMAC，无需吊销，自然老化即可。
function maybeRenewAuthCookies(req: express.Request, res: express.Response): number | null {
  if (!CLAWOS_PASSWORD) {
    return null;
  }
  const expiresAt = getAuthSessionExpiry(req);
  if (!expiresAt || expiresAt <= Date.now() || !needsSessionRenewal(expiresAt)) {
    return null;
  }

  const session = createAuthSessionToken(CLAWOS_PASSWORD);
  const mediaSession = createScopedSessionToken(CLAWOS_PASSWORD, 'media');
  const fileBrowserSession = createScopedSessionToken(CLAWOS_PASSWORD, 'filebrowser');
  const secure = isSecureRequest(req);
  res.setHeader('Set-Cookie', [
    serializeAuthSessionCookie(session.token, session.expiresAt, secure),
    serializeScopedSessionCookie(FILEBROWSER_AUTH_COOKIE, fileBrowserSession.token, fileBrowserSession.expiresAt, secure),
    serializeScopedSessionCookie(MEDIA_AUTH_COOKIE, mediaSession.token, mediaSession.expiresAt, secure),
  ]);
  return session.expiresAt;
}

function hasValidBasicAuthHeader(authHeader: string | undefined): boolean {
  if (!authHeader?.startsWith('Basic ')) {
    return false;
  }

  try {
    const credentials = Buffer.from(authHeader.slice(6), 'base64').toString('utf8');
    const separator = credentials.indexOf(':');
    return separator > 0 &&
      credentials.slice(0, separator) === 'clawos' &&
      credentials.slice(separator + 1) === CLAWOS_PASSWORD;
  } catch {
    return false;
  }
}

function isFileBrowserProxyRequest(req: express.Request): boolean {
  return req.originalUrl.startsWith('/proxy/filebrowser') || req.originalUrl.startsWith('/clawos/proxy/filebrowser');
}

function isPublicDidaCallbackRequest(req: express.Request): boolean {
  return req.originalUrl.startsWith('/api/system/dida/callback') || req.originalUrl.startsWith('/clawos/api/system/dida/callback');
}

function isMediaStreamRequest(req: express.Request): boolean {
  return (
    req.originalUrl.startsWith('/api/system/music/stream_local') ||
    req.originalUrl.startsWith('/clawos/api/system/music/stream_local')
  );
}

// Create auth middleware - checks Basic Auth header but doesn't prompt browser (frontend handles login UI)
const authMiddleware = (req: express.Request, res: express.Response, next: express.NextFunction) => {
      if (!CLAWOS_PASSWORD) {
        return next();
      }

      if (isPublicDidaCallbackRequest(req)) {
        return next();
      }

      if (getAuthSessionExpiry(req)) {
        maybeRenewAuthCookies(req, res);
        return next();
      }

      if (isFileBrowserProxyRequest(req) && hasValidFileBrowserCookie(req)) {
        return next();
      }

      if (isMediaStreamRequest(req) && hasValidMediaCookie(req)) {
        return next();
      }

      const clientIp = getRemoteAddress(req);
      if (isLoginLocked(clientIp)) {
        const remaining = getRemainingLockoutSeconds(clientIp);
        return res.status(429).json({
          success: false,
          error: `Too many failed attempts. Try again in ${Math.ceil(remaining / 60)} minutes.`,
          retryAfterSeconds: remaining,
        });
      }

      const authHeader = req.headers.authorization;
      if (!authHeader) {
        return res.status(401).json({ success: false, error: 'Authentication required' });
      }

      if (hasValidBasicAuthHeader(authHeader)) {
        clearLoginFailures(clientIp);
        return next();
      }
      
      recordLoginFailure(clientIp);
      logger.warn(`Failed Basic Auth attempt from ${clientIp}`);
      return res.status(401).json({ success: false, error: 'Invalid credentials' });
    };

function getQuarkProxyBasePath(requestPath: string): string {
  return requestPath.startsWith('/clawos/') ? '/clawos' : '';
}

function injectQuarkRequestRewrite(html: string, requestPath: string): string {
  const proxyBasePath = getQuarkProxyBasePath(requestPath);
  const marker = '</head>';
  const rewriteScript = `<script>(function(){const authPrefix='${proxyBasePath}/proxy/quark-auth';const uopPrefix='${proxyBasePath}/proxy/quark-auth-uop';const rewriteUrl=(input)=>{if(typeof input!=='string'){return input;}if(input.startsWith('https://pan.quark.cn/')){return input.replace('https://pan.quark.cn',authPrefix);}if(input.startsWith('https://uop.quark.cn/')){return input.replace('https://uop.quark.cn',uopPrefix);}return input;};const originalFetch=window.fetch.bind(window);window.fetch=(input,init)=>{if(typeof input==='string'){return originalFetch(rewriteUrl(input),init);}if(input instanceof Request){return originalFetch(new Request(rewriteUrl(input.url),input),init);}return originalFetch(input,init);};const originalOpen=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(method,url,async,username,password){return originalOpen.call(this,method,rewriteUrl(url),async,username,password);};})();</script>`;
  return html.includes(marker) ? html.replace(marker, `${rewriteScript}</head>`) : `${html}${rewriteScript}`;
}

function getRemoteAddress(req: { ip?: string; socket?: { remoteAddress?: string | undefined } }): string {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

// --- Login brute-force protection ---
const LOGIN_MAX_FAILURES = 5;
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes
const LOGIN_CLEANUP_INTERVAL_MS = 10 * 60 * 1000; // cleanup every 10 minutes

interface LoginAttemptRecord {
  failures: number;
  lockedUntil: number; // epoch ms, 0 = not locked
}

const loginAttempts = new Map<string, LoginAttemptRecord>();

function isLoginLocked(ip: string): boolean {
  const record = loginAttempts.get(ip);
  if (!record) {
    return false;
  }
  if (record.lockedUntil > 0 && Date.now() < record.lockedUntil) {
    return true;
  }
  if (record.lockedUntil > 0 && Date.now() >= record.lockedUntil) {
    loginAttempts.delete(ip);
    return false;
  }
  return false;
}

function recordLoginFailure(ip: string): void {
  const record = loginAttempts.get(ip) ?? { failures: 0, lockedUntil: 0 };
  record.failures += 1;
  if (record.failures >= LOGIN_MAX_FAILURES) {
    record.lockedUntil = Date.now() + LOGIN_LOCKOUT_MS;
    logger.warn(`Login locked for IP ${ip} after ${record.failures} failed attempts (${LOGIN_LOCKOUT_MS / 60000}min lockout)`);
  }
  loginAttempts.set(ip, record);
}

function clearLoginFailures(ip: string): void {
  loginAttempts.delete(ip);
}

function getRemainingLockoutSeconds(ip: string): number {
  const record = loginAttempts.get(ip);
  if (!record || record.lockedUntil <= 0) {
    return 0;
  }
  return Math.max(0, Math.ceil((record.lockedUntil - Date.now()) / 1000));
}

// Periodically clean up expired lockout records to prevent memory leak
setInterval(() => {
  const now = Date.now();
  for (const [ip, record] of loginAttempts) {
    if (record.lockedUntil > 0 && now >= record.lockedUntil) {
      loginAttempts.delete(ip);
    }
  }
}, LOGIN_CLEANUP_INTERVAL_MS);

function stripFrameProtectionHeaders(proxyRes: { headers: Record<string, string | string[] | undefined> }) {
  delete proxyRes.headers['x-frame-options'];
  delete proxyRes.headers['X-Frame-Options'];

  const cspHeader = proxyRes.headers['content-security-policy'];
  if (!cspHeader) {
    return;
  }

  if (Array.isArray(cspHeader)) {
    proxyRes.headers['content-security-policy'] = cspHeader.map((value) =>
      value.replace(/frame-ancestors\s+[^;]+;?/gi, ''),
    );
    return;
  }

  proxyRes.headers['content-security-policy'] = cspHeader.replace(/frame-ancestors\s+[^;]+;?/gi, '');
}

function rewriteDshResponseHeaders(
  proxyRes: { headers: Record<string, string | string[] | undefined> },
  requestUrl: string,
) {
  stripFrameProtectionHeaders(proxyRes);
  const proxyPrefix = getDshProxyPrefix(requestUrl);
  const location = proxyRes.headers.location;
  if (typeof location === 'string') {
    proxyRes.headers.location = rewriteDshLocation(location, proxyPrefix);
  }

  const setCookie = proxyRes.headers['set-cookie'];
  if (Array.isArray(setCookie)) {
    proxyRes.headers['set-cookie'] = setCookie.map((cookie) => rewriteDshSetCookie(cookie, proxyPrefix));
  } else if (typeof setCookie === 'string') {
    proxyRes.headers['set-cookie'] = rewriteDshSetCookie(setCookie, proxyPrefix);
  }
}

function getDshRequestUrl(req: express.Request): string {
  return req.originalUrl || req.url || '/proxy/dsh/';
}

function prepareDshProxyRequest(proxyReq: ClientRequest, req: IncomingMessage, useIdentityEncoding = false) {
  proxyReq.setHeader('Origin', DSH_TARGET);
  proxyReq.setHeader('Referer', `${DSH_TARGET}/`);
  const sessionCookie = (req as express.Request & { dshSessionCookie?: string }).dshSessionCookie;
  if (sessionCookie) {
    proxyReq.setHeader('Cookie', sessionCookie);
  }
  if (useIdentityEncoding) {
    proxyReq.setHeader('Accept-Encoding', 'identity');
  }
}

// DSH >= 0.1.5 的 web 界面要求 token 首次认证。这里在服务端代持会话 cookie，
// 让面板用户无需知道 token 也能直接使用代理的 DSH 页面。
async function ensureDshSession(req: express.Request, _res: express.Response, next: express.NextFunction) {
  try {
    const cookie = await getDshSessionCookie();
    if (cookie) {
      (req as express.Request & { dshSessionCookie?: string }).dshSessionCookie = cookie;
    }
  } catch {
    // 引导失败时照常放行，由 DSH 返回原始 401。
  }
  next();
}

function handleDshProxyError(error: Error, req: IncomingMessage, res: ServerResponse | Socket) {
  logger.warn(`DSH proxy unavailable for ${req.url ?? '/'}: ${error.message}`, { module: 'Proxy' });
  if (!('writeHead' in res)) {
    logger.warn(`DSH stream/socket destroyed (websocket upgrade path): ${error.message}`, { module: 'Proxy' });
    res.destroy();
    return;
  }

  if (res.headersSent || res.writableEnded) {
    if (!res.writableEnded) {
      res.end();
    }
    return;
  }

  const requestUrl = req.url ?? '';
  res.setHeader('Cache-Control', 'no-store');
  if (/\/(?:clawos\/)?proxy\/dsh\/(?:api(?:\/|\?|$)|plugins\/events(?:\?|$))/.test(requestUrl)) {
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ success: false, error: 'DSH service unavailable' }));
    return;
  }

  res.statusCode = 503;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(buildDshUnavailablePage());
}

function isDshEventStreamRequest(requestUrl: string): boolean {
  const pathname = requestUrl.split('?', 1)[0];
  return /^\/(?:clawos\/)?proxy\/dsh\/plugins\/events$/.test(pathname);
}

function prependBasePath(requestUrl: string | undefined, basePath: string): string {
  const normalizedUrl = requestUrl && requestUrl.length > 0 ? requestUrl : '/';
  return `${basePath}${normalizedUrl.startsWith('/') ? normalizedUrl : `/${normalizedUrl}`}`;
}

function closeSocketSet(socketSet: Set<Socket>, gracefulDelayMs: number) {
  for (const socket of socketSet) {
    socket.end();
    socket.setTimeout(gracefulDelayMs, () => {
      socket.destroy();
    });
  }
}

// Middleware
const configuredCorsOrigins = parseAllowedOrigins(process.env.CLAWOS_ALLOWED_ORIGINS);

app.use(compression({
  filter: (req, res) => {
    if (req.headers['x-no-compression']) return false
    if (isDshEventStreamRequest(req.originalUrl)) return false
    const ct = res.getHeader('content-type') as string | undefined
    if (ct && /javascript|css|json|html|xml|text|svg/i.test(ct)) return true
    return compression.filter(req, res)
  },
}));

app.use((req, res, next) => {
  const origin = req.get('origin');
  const requestOrigin = `${req.protocol}://${req.get('host')}`;
  if (!isAllowedCorsOrigin(origin, requestOrigin, configuredCorsOrigins)) {
    logger.warn(`CORS 拒绝：非白名单 origin=${origin}`, { module: 'Server' });
    return res.status(403).json({ success: false, error: 'Origin not allowed' });
  }

  return cors({ origin: origin ? true : false, credentials: true })(req, res, next);
});

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'self'; object-src 'none'; base-uri 'self'");
  if (isSecureRequest(req)) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

app.use((req, res, next) => {
  const startedAt = process.hrtime.bigint();
  inFlightRequests += 1;

  res.on('finish', () => {
    inFlightRequests = Math.max(0, inFlightRequests - 1);
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    const roundedDurationMs = Math.round(durationMs * 10) / 10;
    const payload = {
      ts: new Date().toISOString(),
      type: durationMs >= SLOW_REQUEST_MS ? 'slow-request' : 'request',
      method: req.method,
      url: formatLogUrl(req),
      status: res.statusCode,
      durationMs: roundedDurationMs,
      contentLength: res.getHeader('content-length') ?? null,
      inFlightRequests,
    };

    if (durationMs >= SLOW_REQUEST_MS || req.originalUrl.startsWith('/api/system/hardware') || req.originalUrl.startsWith('/api/system/services')) {
      appendPerformanceLog(JSON.stringify(payload));
    }
  });

  res.on('close', () => {
    if (!res.writableEnded) {
      inFlightRequests = Math.max(0, inFlightRequests - 1);
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
      appendPerformanceLog(JSON.stringify({
        ts: new Date().toISOString(),
        type: 'aborted-request',
        method: req.method,
        url: formatLogUrl(req),
        durationMs: Math.round(durationMs * 10) / 10,
        inFlightRequests,
      }));
    }
  });

  next();
});

startPerformanceHeartbeat();

const frontendPath = path.resolve(__dirname, '../../frontend/dist');
const staticCacheOptions = {
  setHeaders: (res: express.Response, filePath: string) => {
    if (filePath.includes('/assets/') || filePath.includes('/wallpapers/')) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } else if (path.basename(filePath) === 'wallpaper.svg') {
      res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
    }
  },
};
app.use(express.static(frontendPath, staticCacheOptions));
app.use('/clawos', express.static(frontendPath, { ...staticCacheOptions, redirect: false }));

const authSessionPaths = ['/api/system/auth/session', '/clawos/api/system/auth/session'];
const authVerifyPaths = ['/api/system/auth/verify', '/clawos/api/system/auth/verify'];
const authLogoutPaths = ['/api/system/auth/logout', '/clawos/api/system/auth/logout'];

// Auth session endpoints are public so the frontend can restore or clear its HttpOnly session.
app.get(authSessionPaths, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!CLAWOS_PASSWORD) {
    return res.json({ success: true, authenticated: true, expiresAt: null });
  }

  const expiresAt = getAuthSessionExpiry(req);
  if (!expiresAt && readCookieValue(req.headers.cookie, AUTH_SESSION_COOKIE)) {
    res.setHeader('Set-Cookie', serializeExpiredCookie(AUTH_SESSION_COOKIE, isSecureRequest(req), 'Strict'));
  }

  // 会话有效且过半衰点时顺带续期，前端轮询本端点即可拿到新到期时间。
  const renewedExpiresAt = expiresAt ? maybeRenewAuthCookies(req, res) : null;

  return res.json({ success: true, authenticated: Boolean(expiresAt), expiresAt: renewedExpiresAt ?? expiresAt });
});

// Password verification remains public and exchanges the password for a 24-hour signed session.
app.post(authVerifyPaths, express.json(), (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!CLAWOS_PASSWORD) {
    return res.json({ success: true, authenticated: true, expiresAt: null, message: 'No password required' });
  }

  const clientIp = getRemoteAddress(req);
  if (isLoginLocked(clientIp)) {
    const remaining = getRemainingLockoutSeconds(clientIp);
    logger.warn(`Login attempt from locked IP ${clientIp} (${remaining}s remaining)`);
    return res.status(429).json({
      success: false,
      error: `Too many failed attempts. Try again in ${Math.ceil(remaining / 60)} minutes.`,
      retryAfterSeconds: remaining,
    });
  }

  const { password } = req.body;
  if (password === CLAWOS_PASSWORD) {
    clearLoginFailures(clientIp);
    const session = createAuthSessionToken(CLAWOS_PASSWORD);
    const mediaSession = createScopedSessionToken(CLAWOS_PASSWORD, 'media');
    const fileBrowserSession = createScopedSessionToken(CLAWOS_PASSWORD, 'filebrowser');
    const secure = isSecureRequest(req);
    res.setHeader('Set-Cookie', [
      serializeAuthSessionCookie(session.token, session.expiresAt, secure),
      serializeScopedSessionCookie(FILEBROWSER_AUTH_COOKIE, fileBrowserSession.token, fileBrowserSession.expiresAt, secure),
      serializeScopedSessionCookie(MEDIA_AUTH_COOKIE, mediaSession.token, mediaSession.expiresAt, secure),
    ]);
    res.json({
      success: true,
      authenticated: true,
      expiresAt: session.expiresAt,
      message: 'Authentication successful',
    });
  } else {
    recordLoginFailure(clientIp);
    logger.warn(`Failed login attempt from ${clientIp}`);
    res.status(401).json({ success: false, error: 'Invalid password' });
  }
});

// Catch-all to serve index.html for unknown routes (React Router support)
// This must be BEFORE authMiddleware so the login page can load
app.use((req, res, next) => {
  if (
    req.originalUrl.startsWith('/api') ||
    req.originalUrl.startsWith('/proxy') ||
    req.originalUrl.startsWith('/clawos/api') ||
    req.originalUrl.startsWith('/clawos/proxy')
  ) {
    return next(); // Let the 404 fallback handle it
  }
  res.sendFile(path.join(frontendPath, 'index.html'));
});

app.use('/clawos', (req, res, next) => {
  if (req.originalUrl.startsWith('/clawos/api') || req.originalUrl.startsWith('/clawos/proxy')) {
    return next();
  }
  res.sendFile(path.join(frontendPath, 'index.html'));
});

// Authentication middleware - protects API routes and other proxies only
app.use(authMiddleware);

app.post(authLogoutPaths, (req, res) => {
  const secure = isSecureRequest(req);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Set-Cookie', [
    serializeExpiredCookie(AUTH_SESSION_COOKIE, secure, 'Strict'),
    serializeExpiredCookie(FILEBROWSER_AUTH_COOKIE, secure),
    serializeExpiredCookie(MEDIA_AUTH_COOKIE, secure),
  ]);
  return res.json({ success: true, authenticated: false });
});

app.use((req, res, next) => {
  if (req.originalUrl === '/clawos') {
    res.redirect('/clawos/');
    return;
  }
  next();
});

// DSH uses root-relative /api, /plugins and /assets URLs. Keep all of them in a
// dedicated namespace so they cannot collide with ClawOS routes. API and HMR
// event requests bypass responseInterceptor to preserve streaming semantics.
// DSH >= 0.1.5 uses /api/remote.mux. Keep automatic upgrade subscription off:
// the authenticated server upgrade handler below owns dispatch and awaits the
// DSH session before calling .upgrade(), which works independently of ws.
const dshStreamProxy = createProxyMiddleware({
  target: DSH_TARGET,
  changeOrigin: true,
  ws: false,
  pathRewrite: (_path, req) => getDshUpstreamPath(getDshRequestUrl(req as express.Request)),
  on: {
    error: handleDshProxyError,
    proxyReq: (proxyReq, req) => prepareDshProxyRequest(proxyReq, req),
    proxyReqWs: (proxyReq, req) => prepareDshProxyRequest(proxyReq, req),
    proxyRes: (proxyRes, req) => {
      if (proxyRes.statusCode === 401) {
        invalidateDshSession();
      }
      rewriteDshResponseHeaders(
        proxyRes as { headers: Record<string, string | string[] | undefined> },
        getDshRequestUrl(req as express.Request),
      );
    },
  },
});

const dshContentProxy = createProxyMiddleware({
  target: DSH_TARGET,
  changeOrigin: true,
  ws: false,
  selfHandleResponse: true,
  pathRewrite: (_path, req) => getDshUpstreamPath(getDshRequestUrl(req as express.Request)),
  on: {
    error: handleDshProxyError,
    proxyReq: (proxyReq, req) => prepareDshProxyRequest(proxyReq, req, true),
    proxyRes: responseInterceptor(async (responseBuffer, proxyRes, req) => {
      if (proxyRes.statusCode === 401) {
        invalidateDshSession();
      }
      const requestUrl = getDshRequestUrl(req as express.Request);
      rewriteDshResponseHeaders(
        proxyRes as { headers: Record<string, string | string[] | undefined> },
        requestUrl,
      );

      const contentType = String(proxyRes.headers['content-type'] ?? '');
      if (!/(?:^text\/|javascript|json|css|manifest|svg|xml)/i.test(contentType)) {
        return responseBuffer;
      }

      const proxyPrefix = getDshProxyPrefix(requestUrl);
      const rewritten = rewriteDshText(responseBuffer.toString('utf8'), proxyPrefix);
      return contentType.includes('text/html')
        ? injectDshProxyBootstrap(rewritten, proxyPrefix)
        : rewritten;
    }),
  },
});

app.use(['/clawos/proxy/dsh', '/proxy/dsh'], ensureDshSession);
app.use([
  '/clawos/proxy/dsh/api',
  '/proxy/dsh/api',
  '/clawos/proxy/dsh/plugins/events',
  '/proxy/dsh/plugins/events',
], dshStreamProxy);
app.use('/clawos/proxy/dsh', dshContentProxy);
app.use('/proxy/dsh', dshContentProxy);

// --- Proxy for FileBrowser ---
const filebrowserProxy = createProxyMiddleware({
  target: FILEBROWSER_TARGET,
  changeOrigin: true,
  ws: false,
  pathRewrite: (path) => prependBasePath(path, FILEBROWSER_BASE_PATH),
  on: {
    proxyReq: (proxyReq, req) => {
      logger.info(
        `FileBrowser HTTP proxying ${req.url ?? '/'} from ${getRemoteAddress(req)} to ${proxyReq.path}`,
        { module: 'Proxy' },
      );
    },
    // 只剥掉上游的 iframe 防护头，不修改响应体；无需 selfHandleResponse 缓冲整个响应。
    proxyRes: (proxyRes, req) => {
      stripFrameProtectionHeaders(proxyRes as { headers: Record<string, string | string[] | undefined> });
      // FileBrowser 对 static/ 一律发 max-age=86400，自定义主题 custom.css 的改动
      // 会被浏览器缓存一天；这里改为协商缓存，保证主题更新即时生效。
      if (typeof req.url === 'string' && req.url.includes('/static/custom.css')) {
        proxyRes.headers['cache-control'] = 'no-cache';
      }
    },
  }
});

app.use('/clawos/proxy/filebrowser', filebrowserProxy);
app.use('/proxy/filebrowser', filebrowserProxy);

const quarkAuthProxy = createProxyMiddleware({
  target: QUARK_AUTH_TARGET,
  changeOrigin: true,
  ws: false,
  secure: true,
  selfHandleResponse: true,
  pathRewrite: {
    '^/proxy/quark-auth': '',
    '^/clawos/proxy/quark-auth': ''
  },
  on: {
    proxyReq: (proxyReq) => {
      const session = getCachedQuarkAuthSession();
      if (session?.cookieHeader) {
        proxyReq.setHeader('Cookie', session.cookieHeader);
      }
      proxyReq.setHeader('User-Agent', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36');
      proxyReq.setHeader('Accept', 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8');
      proxyReq.setHeader('Accept-Language', 'zh-CN,zh;q=0.9,en;q=0.8');
      proxyReq.setHeader('Sec-Fetch-Site', 'same-origin');
      proxyReq.setHeader('Sec-Fetch-Mode', 'navigate');
      proxyReq.setHeader('Sec-Fetch-Dest', 'iframe');
      proxyReq.setHeader('Origin', QUARK_AUTH_TARGET);
      proxyReq.setHeader('Referer', `${QUARK_AUTH_TARGET}/`);
    },
    proxyRes: responseInterceptor(async (responseBuffer, proxyRes, req) => {
      stripFrameProtectionHeaders(proxyRes as { headers: Record<string, string | string[] | undefined> });

      const setCookieHeader = proxyRes.headers['set-cookie'];
      if (Array.isArray(setCookieHeader) && setCookieHeader.length > 0) {
        await updateQuarkAuthSession(setCookieHeader);
      }

      delete proxyRes.headers['x-frame-options'];
      const contentType = String(proxyRes.headers['content-type'] ?? '');
      if (!contentType.includes('text/html')) {
        return responseBuffer;
      }

      return injectQuarkRequestRewrite(responseBuffer.toString('utf8'), req.url ?? '/proxy/quark-auth/');
    })
  }
});

const quarkUopProxy = createProxyMiddleware({
  target: QUARK_UOP_TARGET,
  changeOrigin: true,
  ws: false,
  secure: true,
  pathRewrite: {
    '^/proxy/quark-auth-uop': '',
    '^/clawos/proxy/quark-auth-uop': ''
  },
  on: {
    proxyReq: (proxyReq) => {
      const session = getCachedQuarkAuthSession();
      if (session?.cookieHeader) {
        proxyReq.setHeader('Cookie', session.cookieHeader);
      }
      proxyReq.setHeader('User-Agent', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36');
      proxyReq.setHeader('Accept', 'application/json, text/plain, */*');
      proxyReq.setHeader('Accept-Language', 'zh-CN,zh;q=0.9,en;q=0.8');
      proxyReq.setHeader('Origin', QUARK_AUTH_TARGET);
      proxyReq.setHeader('Referer', `${QUARK_AUTH_TARGET}/`);
    },
    proxyRes: async (proxyRes) => {
      stripFrameProtectionHeaders(proxyRes as { headers: Record<string, string | string[] | undefined> });

      const setCookieHeader = proxyRes.headers['set-cookie'];
      if (Array.isArray(setCookieHeader) && setCookieHeader.length > 0) {
        await updateQuarkAuthSession(setCookieHeader);
      }

      delete proxyRes.headers['x-frame-options'];
      delete proxyRes.headers['access-control-allow-origin'];
      delete proxyRes.headers['access-control-allow-credentials'];
    }
  }
});

app.use('/proxy/quark-auth', quarkAuthProxy);
app.use('/clawos/proxy/quark-auth', quarkAuthProxy);
app.use('/proxy/quark-auth-uop', quarkUopProxy);
app.use('/clawos/proxy/quark-auth-uop', quarkUopProxy);

app.use(express.json());

app.post('/api/system/netdisk/quark-auth/reset', async (_req, res) => {
  await clearQuarkAuthSession();
  res.json({ success: true });
});

app.post('/clawos/api/system/netdisk/quark-auth/reset', async (_req, res) => {
  await clearQuarkAuthSession();
  res.json({ success: true });
});

const quarkAuthStatusHandler: express.RequestHandler = async (_req, res) => {
  const session = await readQuarkAuthSession();
  const cookieHeader = session?.cookieHeader || '';
  const hasSession = cookieHeader.length > 0;
  const loginDetected = /_m_h5_tk=|__uid=|sid=|kps=|sign=/.test(cookieHeader);

  res.setHeader('Cache-Control', 'no-store');
  res.json({
    success: true,
    data: {
      hasSession,
      loginDetected,
      updatedAt: session?.updatedAt || null
    }
  });
};

app.get('/api/system/netdisk/quark-auth/status', quarkAuthStatusHandler);
app.get('/clawos/api/system/netdisk/quark-auth/status', quarkAuthStatusHandler);

// Request Logging Middleware
app.use((req, res, next) => {
  logger.info(`${req.method} ${formatLogUrl(req)}`, { module: 'HTTP' });
  next();
});

// API Routes (protected by authMiddleware)
app.use('/api/system', apiRoutes);
app.use('/clawos/api/system', apiRoutes);

// Error handling fallback for API
app.use((req, res) => {
  logger.warn(`404 Not Found: ${formatLogUrl(req)}`, { module: 'HTTP' });
  res.status(404).json({ success: false, error: 'Not Found' });
});

// Start server - bind to 127.0.0.1 to prevent LAN access (only Tailscale Funnel and localhost can access)
const server = app.listen(Number(PORT), '127.0.0.1', () => {
  logger.info(`ClawOS Backend started on port ${PORT} (bound to 127.0.0.1)`, { module: 'Server' });
  logger.info(`Serving frontend from: ${frontendPath}`, { module: 'Server' });
});

const httpSockets = new Set<Socket>();
let isShuttingDown = false;

server.on('connection', (socket) => {
  httpSockets.add(socket);
  socket.on('close', () => {
    httpSockets.delete(socket);
  });
});

server.on('upgrade', (req, socket, head) => {
  const requestUrl = req.url ?? '';
  if (/^\/(?:clawos\/)?proxy\/dsh\/api\/remote\.mux(?:\?|$)/.test(requestUrl)) {
    const authorized = !CLAWOS_PASSWORD ||
      Boolean(getAuthSessionExpiryFromCookie(req.headers.cookie)) ||
      hasValidBasicAuthHeader(req.headers.authorization);
    if (authorized) {
      logger.info(`Accepted DSH WebSocket upgrade ${requestUrl} from ${getRemoteAddress(req)}`, { module: 'Proxy' });
      // DSH >= 0.1.5 对 WebSocket 升级也要求浏览器会话；附加代持的 DSH cookie。
      void (async () => {
        try {
          const cookie = await getDshSessionCookie();
          if (cookie) {
            (req as IncomingMessage & { dshSessionCookie?: string }).dshSessionCookie = cookie;
          }
          dshStreamProxy.upgrade(req as IncomingMessage, socket as Socket, head);
        } catch (error) {
          logger.warn(`DSH websocket upgrade failed for ${requestUrl}: ${error instanceof Error ? error.message : String(error)}`, { module: 'Proxy' });
          socket.destroy();
        }
      })();
      return;
    }

    logger.warn(`Rejected unauthorized DSH WebSocket upgrade from ${getRemoteAddress(req)}`, { module: 'Proxy' });
    socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  logger.warn(`Rejected WebSocket upgrade for ${req.url ?? 'unknown path'} from ${getRemoteAddress(req)}`, {
    module: 'Proxy'
  });
  socket.destroy();
});

function shutdownServer(signal: string) {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;
  logger.warn(`Received ${signal}, shutting down ClawOS backend`, { module: 'Server' });

  server.close((error) => {
    if (error) {
      logger.error(`Graceful shutdown failed: ${error.message}`, { module: 'Server' });
      process.exit(1);
      return;
    }

    logger.info('ClawOS backend stopped cleanly', { module: 'Server' });
    process.exit(0);
  });

  closeSocketSet(httpSockets, 1500);

  setTimeout(() => {
    logger.error('Forced shutdown after timeout while waiting for sockets to close', { module: 'Server' });
    for (const socket of httpSockets) {
      socket.destroy();
    }
    process.exit(1);
  }, 5000).unref();
}

process.on('SIGTERM', () => {
  shutdownServer('SIGTERM');
});

process.on('SIGINT', () => {
  shutdownServer('SIGINT');
});

server.on('error', (e: NodeJS.ErrnoException) => {
  console.error('Server failed to start', e);
  logger.error(`Server error: ${e.message}`, { module: 'Server' });

  if (e.code === 'EADDRINUSE') {
    logger.error('Port 3001 is still occupied, exiting so systemd can retry cleanly', { module: 'Server' });
    process.exit(1);
  }
});
