import test from 'node:test';
import assert from 'node:assert/strict';
import { assertServerPasswordConfigured, isAllowedCorsOrigin, parseAllowedOrigins } from '../src/utils/requestSecurity';

test('production refuses to start without CLAWOS_PASSWORD', () => {
  assert.throws(() => assertServerPasswordConfigured('', 'production'), /CLAWOS_PASSWORD/);
  assert.throws(() => assertServerPasswordConfigured('', undefined), /CLAWOS_PASSWORD/);
  assert.doesNotThrow(() => assertServerPasswordConfigured('secret', 'production'));
  assert.doesNotThrow(() => assertServerPasswordConfigured('', 'development'));
  assert.doesNotThrow(() => assertServerPasswordConfigured('', 'test'));
});

test('CORS permits same-origin and explicit origins, not arbitrary ts.net domains', () => {
  const configured = parseAllowedOrigins('https://clawos.example.ts.net, https://desktop.example.com');

  assert.equal(isAllowedCorsOrigin(undefined, 'https://clawos.example.ts.net', configured, 'production'), true);
  assert.equal(isAllowedCorsOrigin('https://clawos.example.ts.net', 'https://clawos.example.ts.net', configured, 'production'), true);
  assert.equal(isAllowedCorsOrigin('https://desktop.example.com', 'https://clawos.example.ts.net', configured, 'production'), true);
  assert.equal(isAllowedCorsOrigin('https://attacker.ts.net', 'https://clawos.example.ts.net', configured, 'production'), false);
  assert.equal(isAllowedCorsOrigin('http://localhost:8888', 'https://clawos.example.ts.net', configured, 'production'), false);
  assert.equal(isAllowedCorsOrigin('http://localhost:5173', 'http://localhost:3001', configured, 'development'), true);
});
