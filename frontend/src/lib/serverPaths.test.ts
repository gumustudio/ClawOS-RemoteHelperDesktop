import test from 'node:test'
import assert from 'node:assert/strict'

import { fetchServerPaths, saveServerPaths } from './serverPaths'

function mockWindowPathname(pathname: string) {
  Object.defineProperty(globalThis, 'window', {
    value: { location: { pathname } },
    configurable: true
  })
}

test('fetchServerPaths reads server-side path config', async () => {
  const originalFetch = global.fetch
  const originalWindow = (globalThis as { window?: Window }).window

  mockWindowPathname('/')

  global.fetch = (async () => ({
    json: async () => ({ success: true, data: { notesDir: '/mock/home/文档/随手小记', musicDownloadsDir: '/mock/home/音乐', stockAnalysisDir: '/mock/home/文档/AI炒股分析' } })
  } as Response)) as unknown as typeof fetch

  try {
    const paths = await fetchServerPaths()
    assert.equal(paths.notesDir, '/mock/home/文档/随手小记')
    assert.equal(paths.musicDownloadsDir, '/mock/home/音乐')
    assert.equal(paths.stockAnalysisDir, '/mock/home/文档/AI炒股分析')
  } finally {
    global.fetch = originalFetch
    Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true })
  }
})

test('saveServerPaths posts updated server-side path config', async () => {
  const originalFetch = global.fetch
  const originalWindow = (globalThis as { window?: Window }).window
  let requestBody = ''

  mockWindowPathname('/')

  global.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    requestBody = String(init?.body || '')
    return {
      json: async () => ({ success: true, data: { musicDownloadsDir: '/mock/home/音乐', notesDir: '/mock/home/文档/随手小记', stockAnalysisDir: '/mock/home/文档/AI炒股分析' } })
    } as Response
  }) as unknown as typeof fetch

  try {
    const paths = await saveServerPaths({ musicDownloadsDir: '/mock/home/音乐' })
    assert.equal(paths.musicDownloadsDir, '/mock/home/音乐')
    assert.match(requestBody, /musicDownloadsDir/)
  } finally {
    global.fetch = originalFetch
    Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true })
  }
})
