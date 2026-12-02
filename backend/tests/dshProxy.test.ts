import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import {
  buildDshUnavailablePage,
  DSH_SERVICE_UNIT,
  extractDshLaunchToken,
  getDshProxyPrefix,
  getDshUpstreamPath,
  injectDshProxyBootstrap,
  rewriteDshLocation,
  rewriteDshSetCookie,
  rewriteDshText,
} from '../src/utils/dshProxy';

test('resolves root and /clawos proxy namespaces', () => {
  assert.equal(getDshProxyPrefix('/proxy/dsh/'), '/proxy/dsh');
  assert.equal(getDshProxyPrefix('/clawos/proxy/dsh/api/remote.mux'), '/clawos/proxy/dsh');
});

test('strips only the DSH proxy prefix while preserving query strings', () => {
  assert.equal(getDshUpstreamPath('/proxy/dsh/'), '/');
  assert.equal(getDshUpstreamPath('/proxy/dsh/assets/app.js?v=1'), '/assets/app.js?v=1');
  assert.equal(getDshUpstreamPath('/clawos/proxy/dsh/api/remote.mux?workspace=main'), '/api/remote.mux?workspace=main');
});

test('rewrites DSH static resources without changing its internal RPC channel', () => {
  const source = [
    '<script src="/plugins/@deepseek-ai/client.js"></script>',
    '<link href=/assets/app.css>',
    '<link rel="manifest" href="/manifest.webmanifest">',
    'new WebSocket(`/api/remote.mux`)',
    'new EventSource("/plugins/events")',
    'const absolute = "http://127.0.0.1:3080/assets/icon.svg";',
    'const external = "https://example.com/api/status";',
  ].join('\n');

  const rewritten = rewriteDshText(source, '/clawos/proxy/dsh');

  assert.match(rewritten, /\/clawos\/proxy\/dsh\/plugins\/@deepseek-ai\/client\.js/);
  assert.match(rewritten, /href=\/clawos\/proxy\/dsh\/assets\/app\.css/);
  assert.match(rewritten, /\/clawos\/proxy\/dsh\/manifest\.webmanifest/);
  assert.match(rewritten, /`\/api\/remote\.mux`/);
  assert.match(rewritten, /"\/clawos\/proxy\/dsh\/plugins\/events"/);
  assert.match(rewritten, /"\/clawos\/proxy\/dsh\/assets\/icon\.svg"/);
  assert.match(rewritten, /https:\/\/example\.com\/api\/status/);
});

test('injects an early network bootstrap for fetch, WebSocket and EventSource', () => {
  const html = '<html><head><script src="/plugins/client.js"></script></head></html>';
  const injected = injectDshProxyBootstrap(html, '/proxy/dsh');

  assert.match(injected, /<head><script data-clawos-dsh-proxy>/);
  assert.match(injected, /const prefix="\/proxy\/dsh"/);
  assert.match(injected, /window\.fetch=/);
  assert.match(injected, /window\.WebSocket=/);
  assert.match(injected, /window\.EventSource=/);
  assert.match(injected, /url\.protocol==='ws:'/);
  // SSE 模块图下发的 /plugins/<module> 动态加载路径也必须改写到代理前缀下
  assert.match(injected, /startsWith\('\/plugins\/'\)/);
  assert.equal(injectDshProxyBootstrap(injected, '/proxy/dsh'), injected);
});

test('does not duplicate paths that are already namespaced', () => {
  const source = 'fetch("/proxy/dsh/api/respond")';
  assert.equal(rewriteDshText(source, '/proxy/dsh'), source);
});

test('authenticated remote pages opt into Host settings without replacing transport hooks', () => {
  for (const prefix of ['/proxy/dsh', '/clawos/proxy/dsh']) {
    const calls: string[] = [];
    class NativeWebSocket {
      static OPEN = 1;
      constructor(url: string) { calls.push(url); }
    }
    const transport = { ownsHost: false, fetch: () => undefined };
    const window = {
      fetch: async (url: string) => { calls.push(url); },
      WebSocket: NativeWebSocket,
      EventSource: class { constructor(url: string) { calls.push(url); } },
    };
    const context = {
      window, URL, Request,
      location: new URL(`https://remote.example${prefix}/`),
      __DSH_TRANSPORT__: transport,
    };
    const html = injectDshProxyBootstrap('<html><head></head></html>', prefix);
    const script = html.match(/<script data-clawos-dsh-proxy>([\s\S]*?)<\/script>/)?.[1];
    assert.ok(script);
    runInNewContext(script, context);

    assert.equal(context.__DSH_TRANSPORT__, transport);
    assert.equal(transport.ownsHost, true);
    assert.equal(typeof transport.fetch, 'function');
    void window.fetch('/api/settings/describe');
    new window.WebSocket('wss://remote.example/api/remote.mux');
    new window.WebSocket(`wss://remote.example${prefix}/api/remote.mux`);
    new window.EventSource('/plugins/events');
    // DSH 0.1.7 makes the rewritten endpoint document-relative before resolving it.
    new window.EventSource(new URL(`${prefix.slice(1)}/plugins/events`, context.location).toString());
    void window.fetch('https://external.example/api/status');
    assert.deepEqual(calls, [
      `${prefix}/api/settings/describe`,
      `wss://remote.example${prefix}/api/remote.mux`,
      `wss://remote.example${prefix}/api/remote.mux`,
      `${prefix}/plugins/events`,
      `https://remote.example${prefix}/plugins/events`,
      'https://external.example/api/status',
    ]);
    assert.equal(window.WebSocket.OPEN, NativeWebSocket.OPEN);
  }
});

test('rewrites the DSH base tag into the proxy namespace so relative assets resolve there', () => {
  assert.equal(
    rewriteDshText('<base href="/">', '/proxy/dsh'),
    '<base href="/proxy/dsh/">',
  );
  assert.equal(
    rewriteDshText('<base href=\'./\'>', '/proxy/dsh'),
    '<base href=\'/proxy/dsh/\'>',
  );
  assert.equal(
    rewriteDshText('<base target="_top" href="/">', '/clawos/proxy/dsh'),
    '<base target="_top" href="/clawos/proxy/dsh/">',
  );
});

test('keeps redirects and cookies inside the active proxy namespace', () => {
  assert.equal(rewriteDshLocation('/settings?tab=api', '/proxy/dsh'), '/proxy/dsh/settings?tab=api');
  assert.equal(
    rewriteDshLocation('http://127.0.0.1:3080/workspace#main', '/clawos/proxy/dsh'),
    '/clawos/proxy/dsh/workspace#main',
  );
  assert.equal(rewriteDshLocation('https://example.com/login', '/proxy/dsh'), 'https://example.com/login');
  assert.equal(
    rewriteDshSetCookie('session=abc; Path=/; Domain=127.0.0.1; HttpOnly', '/proxy/dsh'),
    'session=abc; Path=/proxy/dsh/; HttpOnly',
  );
});

test('renders a safe recovery page when the local DSH service is unavailable', () => {
  const page = buildDshUnavailablePage();

  assert.match(page, /DSH 暂时不可用/);
  assert.match(page, new RegExp(DSH_SERVICE_UNIT.replace('.', '\\.')));
  assert.match(page, /location\.reload\(\)/);
  assert.doesNotMatch(page, /127\.0\.0\.1:3080/);
});

test('extracts the latest launch token from the DSH service launch log', () => {
  const log = [
    'dsh web: http://127.0.0.1:3080/?token=first_token_abc',
    'Done in 3s using pnpm v11.7.0',
    'dsh web: http://127.0.0.1:3080/?token=second-token_xyz',
  ].join('\n');

  assert.equal(extractDshLaunchToken(log), 'second-token_xyz');
  assert.equal(extractDshLaunchToken('no token here'), null);
  assert.equal(extractDshLaunchToken(''), null);
});
