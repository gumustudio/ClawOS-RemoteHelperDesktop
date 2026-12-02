import { promises as fs } from 'fs';
import http from 'http';
import { homedir } from 'os';
import path from 'path';

export const DSH_TARGET = 'http://127.0.0.1:3080';
export const DSH_SERVICE_UNIT = 'clawos-dsh.service';
export const DSH_LAUNCH_LOG_PATH = path.join(homedir(), '.clawos/dsh-launch.log');

// DSH >= 0.1.5 要求浏览器先带启动 token 访问一次换取长期 cookie。ClawOS 在服务端
// 代持这份会话：从 dsh 服务的启动日志取 token、换 cookie 并缓存，转发时统一附加，
// 面板用户全程无感。DSH cookie 本身约 90 天有效；这里 6 小时刷新一次留足余量。
const DSH_SESSION_TTL_MS = 6 * 60 * 60 * 1000;
const DSH_TOKEN_EXCHANGE_TIMEOUT_MS = 5000;

interface DshSession {
  cookie: string;
  obtainedAt: number;
}

let dshSession: DshSession | null = null;
let dshSessionPromise: Promise<string | null> | null = null;

/** 取启动日志里最后一次打印的 launch token（多次重启后取最新的一个）。 */
export function extractDshLaunchToken(logText: string): string | null {
  let token: string | null = null;
  for (const match of logText.matchAll(/token=([A-Za-z0-9_-]+)/g)) {
    token = match[1] ?? null;
  }
  return token && token.length > 0 ? token : null;
}

async function readDshLaunchToken(): Promise<string | null> {
  try {
    return extractDshLaunchToken(await fs.readFile(DSH_LAUNCH_LOG_PATH, 'utf8'));
  } catch {
    return null;
  }
}

function exchangeDshTokenForCookie(token: string): Promise<string | null> {
  return new Promise((resolve) => {
    // 目标固定为本机 DSH_TARGET 常量，不接受任何请求输入，避免转发目标被伪造。
    const request = http.request(
      `${DSH_TARGET}/?token=${encodeURIComponent(token)}`,
      { method: 'GET', timeout: DSH_TOKEN_EXCHANGE_TIMEOUT_MS, headers: { Accept: 'text/html' } },
      (response) => {
        response.resume();
        const setCookie = response.headers['set-cookie'];
        const authCookie = (Array.isArray(setCookie) ? setCookie : [setCookie]).find(
          (value): value is string => typeof value === 'string' && value.startsWith('dsh-auth-'),
        );
        const raw = authCookie?.split(';')[0];
        resolve(raw && raw.length > 0 ? raw : null);
      },
    );
    request.on('timeout', () => request.destroy());
    request.on('error', () => resolve(null));
    request.end();
  });
}

/** DSH 返回 401 时调用，下次请求会重新走 token 换 cookie 流程。 */
export function invalidateDshSession(): void {
  dshSession = null;
  dshSessionPromise = null;
}

/** 取有效的 DSH 会话 cookie；拿不到（服务未起/日志缺 token）时返回 null，由 DSH 自行返回 401。 */
export async function getDshSessionCookie(): Promise<string | null> {
  if (dshSession && Date.now() - dshSession.obtainedAt < DSH_SESSION_TTL_MS) {
    return dshSession.cookie;
  }
  if (!dshSessionPromise) {
    dshSessionPromise = (async () => {
      const token = await readDshLaunchToken();
      if (!token) {
        return null;
      }
      const cookie = await exchangeDshTokenForCookie(token);
      dshSession = cookie ? { cookie, obtainedAt: Date.now() } : null;
      return cookie;
    })().finally(() => {
      dshSessionPromise = null;
    });
  }
  return dshSessionPromise;
}


const ROOT_PROXY_PATH = '/proxy/dsh';
const CLAWOS_PROXY_PATH = '/clawos/proxy/dsh';

export function getDshProxyPrefix(requestUrl: string): string {
  return requestUrl.startsWith(`${CLAWOS_PROXY_PATH}/`) || requestUrl === CLAWOS_PROXY_PATH
    ? CLAWOS_PROXY_PATH
    : ROOT_PROXY_PATH;
}

export function getDshUpstreamPath(requestUrl: string): string {
  const proxyPrefix = getDshProxyPrefix(requestUrl);
  const suffix = requestUrl.slice(proxyPrefix.length);

  if (!suffix) {
    return '/';
  }

  return suffix.startsWith('/') ? suffix : `/${suffix}`;
}

export function rewriteDshText(content: string, proxyPrefix: string): string {
  return content
    // DSH >= 0.1.5 输出 <base href="/">，把相对路径（./assets/* 等）的解析基准
    // 钉在站点根，导致资源绕过代理前缀、撞上 ClawOS 自己的 /assets。将基准改写
    // 到代理命名空间下，相对引用即可全部自动归位。
    .replace(
      /(<base\b[^>]*\bhref=)(["'])(?:\.?\/?)?\2/i,
      `$1$2${proxyPrefix}/$2`,
    )
    .replace(
      /(["'`])http:\/\/127\.0\.0\.1:3080\/(plugins|assets)(?=\/|[?"'`])/g,
      `$1${proxyPrefix}/$2`,
    )
    .replace(
      /(["'`])\/(plugins|assets)(?=\/|[?"'`])/g,
      `$1${proxyPrefix}/$2`,
    )
    .replace(
      /(["'`])\/(favicon\.svg|manifest\.webmanifest)(?=[?#"'`])/g,
      `$1${proxyPrefix}/$2`,
    )
    .replace(
      /(url\(\s*["']?)\/(assets|plugins)(?=\/)/g,
      `$1${proxyPrefix}/$2`,
    )
    .replace(
      /(\b(?:src|href)=)\/(assets|plugins|favicon\.svg|manifest\.webmanifest)(?=[/?#\s>])/gi,
      `$1${proxyPrefix}/$2`,
    );
}

export function injectDshProxyBootstrap(html: string, proxyPrefix: string): string {
  const marker = 'data-clawos-dsh-proxy';
  if (html.includes(marker)) {
    return html;
  }

  // Only authenticated ClawOS pages receive this bootstrap. ClawOS owns the
  // fixed local DSH transport and its session; tell DSH to use Host settings
  // even when the browser opens our Tailscale hostname. This is a UI capability
  // hint, not an auth bypass: both ClawOS and DSH still authenticate requests.
  // DSH 0.1.7 resolves some rewritten endpoints against <base>; collapse the
  // duplicate mount prefix before fetch, WebSocket or EventSource dispatch.
  const script = `<script ${marker}>(function(){(globalThis.__DSH_TRANSPORT__??={}).ownsHost=true;const prefix=${JSON.stringify(proxyPrefix)};const rewrite=(input)=>{try{const url=new URL(input,location.href);const sameAuthority=url.host===location.host&&(url.protocol===location.protocol||(url.protocol==='ws:'&&location.protocol==='http:')||(url.protocol==='wss:'&&location.protocol==='https:'));if(!sameAuthority){return input;}if(url.pathname.startsWith(prefix+prefix+'/')){url.pathname=url.pathname.slice(prefix.length);return rewrite(url.toString());}if(url.pathname.startsWith(prefix+'/')){return input;}if(url.pathname==='/api'||url.pathname.startsWith('/api/')||url.pathname.startsWith('/plugins/')){url.pathname=prefix+url.pathname;return typeof input==='string'&&input.startsWith('/')?url.pathname+url.search+url.hash:url.toString();}}catch{}return input;};const nativeFetch=window.fetch.bind(window);window.fetch=(input,init)=>{if(input instanceof Request){return nativeFetch(new Request(rewrite(input.url),input),init);}if(input instanceof URL){return nativeFetch(rewrite(input.toString()),init);}return nativeFetch(rewrite(input),init);};const NativeWebSocket=window.WebSocket;window.WebSocket=function(url,protocols){const next=rewrite(String(url));return protocols===undefined?new NativeWebSocket(next):new NativeWebSocket(next,protocols);};window.WebSocket.prototype=NativeWebSocket.prototype;Object.setPrototypeOf(window.WebSocket,NativeWebSocket);const NativeEventSource=window.EventSource;window.EventSource=function(url,options){return new NativeEventSource(rewrite(String(url)),options);};window.EventSource.prototype=NativeEventSource.prototype;Object.setPrototypeOf(window.EventSource,NativeEventSource);})();</script>`;
  const headPattern = /<head([^>]*)>/i;
  return headPattern.test(html) ? html.replace(headPattern, `<head$1>${script}`) : `${script}${html}`;
}

export function rewriteDshLocation(location: string, proxyPrefix: string): string {
  if (location.startsWith('/') && !location.startsWith('//')) {
    return `${proxyPrefix}${location}`;
  }

  try {
    const parsed = new URL(location);
    if (parsed.origin === DSH_TARGET) {
      return `${proxyPrefix}${parsed.pathname}${parsed.search}${parsed.hash}`;
    }
  } catch {
    // Relative redirects already stay within the mounted proxy path.
  }

  return location;
}

export function rewriteDshSetCookie(cookie: string, proxyPrefix: string): string {
  return cookie
    .replace(/;\s*Domain=[^;]+/gi, '')
    .replace(/;\s*Path=\/(?=;|$)/i, `; Path=${proxyPrefix}/`);
}

export function buildDshUnavailablePage(): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>DSH 暂时不可用</title>
  <style>
    :root { color-scheme: light dark; font-family: ui-sans-serif, system-ui, sans-serif; }
    body { min-height: 100vh; margin: 0; display: grid; place-items: center; background: #f8fafc; color: #172033; }
    main { width: min(420px, calc(100% - 48px)); padding: 32px; border: 1px solid #dbe3ef; border-radius: 20px; background: #fff; box-shadow: 0 18px 50px #1e293b14; }
    h1 { margin: 0 0 12px; font-size: 22px; }
    p { margin: 0 0 22px; color: #64748b; line-height: 1.65; }
    button { border: 0; border-radius: 10px; padding: 10px 16px; background: #4f46e5; color: white; font: inherit; cursor: pointer; }
    @media (prefers-color-scheme: dark) { body { background: #0f172a; color: #e2e8f0; } main { border-color: #334155; background: #172033; } p { color: #94a3b8; } }
  </style>
</head>
<body>
  <main>
    <h1>DSH 暂时不可用</h1>
    <p>本机 DeepSeek Harness 服务尚未就绪。ClawOS 会保持代理入口，请稍后重试；如持续失败，请检查 ${DSH_SERVICE_UNIT}。</p>
    <button type="button" onclick="location.reload()">重新加载</button>
  </main>
</body>
</html>`;
}
