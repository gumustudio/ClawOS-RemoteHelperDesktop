import test from 'node:test'
import assert from 'node:assert/strict'

import { fetchAuthSession, loginWithPassword, logoutAuthSession } from './authSession'

function mockWindowPathname(pathname: string) {
  Object.defineProperty(globalThis, 'window', {
    value: { location: { pathname } },
    configurable: true,
  })
}

test('fetchAuthSession restores a valid server session without a password', async () => {
  const originalFetch = global.fetch
  const originalWindow = (globalThis as { window?: Window }).window
  let requestUrl = ''

  mockWindowPathname('/clawos/')
  global.fetch = (async (input: RequestInfo | URL) => {
    requestUrl = String(input)
    return {
      json: async () => ({ success: true, authenticated: true, expiresAt: 123456 }),
    } as Response
  }) as unknown as typeof fetch

  try {
    const session = await fetchAuthSession()
    assert.equal(requestUrl, '/clawos/api/system/auth/session')
    assert.equal(session.authenticated, true)
    assert.equal(session.expiresAt, 123456)
  } finally {
    global.fetch = originalFetch
    Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true })
  }
})

test('loginWithPassword exchanges the password for a session without persisting it client-side', async () => {
  const originalFetch = global.fetch
  const originalWindow = (globalThis as { window?: Window }).window
  let requestBody = ''

  mockWindowPathname('/')
  global.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    requestBody = String(init?.body || '')
    return {
      json: async () => ({ success: true, authenticated: true, expiresAt: 123456 }),
    } as Response
  }) as unknown as typeof fetch

  try {
    const session = await loginWithPassword('secret')
    assert.equal(session.authenticated, true)
    assert.deepEqual(JSON.parse(requestBody), { password: 'secret' })
  } finally {
    global.fetch = originalFetch
    Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true })
  }
})

test('logoutAuthSession clears the server session endpoint', async () => {
  const originalFetch = global.fetch
  const originalWindow = (globalThis as { window?: Window }).window
  let method = ''

  mockWindowPathname('/')
  global.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    method = String(init?.method || '')
    return {} as Response
  }) as unknown as typeof fetch

  try {
    await logoutAuthSession()
    assert.equal(method, 'POST')
  } finally {
    global.fetch = originalFetch
    Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true })
  }
})
