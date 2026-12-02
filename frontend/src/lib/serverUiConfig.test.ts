import test from 'node:test'
import assert from 'node:assert/strict'

import { DEFAULT_WIDGET_VISIBILITY, fetchServerUiConfig, saveServerUiConfig } from './serverUiConfig'

function mockWindowPathname(pathname: string) {
  Object.defineProperty(globalThis, 'window', {
    value: { location: { pathname } },
    configurable: true
  })
}

test('fetchServerUiConfig reads server-side ui config', async () => {
  const originalFetch = global.fetch
  const originalWindow = (globalThis as { window?: Window }).window

  mockWindowPathname('/')

  global.fetch = (async () => ({
    json: async () => ({
      success: true,
      data: {
        dockSize: 48,
        showWidgets: true,
        widgetVisibility: { ...DEFAULT_WIDGET_VISIBILITY, weather: false },
        uninstalledApps: ['notes'],
        musicQuality: 'lossless'
      }
    })
  } as Response)) as unknown as typeof fetch

  try {
    const ui = await fetchServerUiConfig()
    assert.equal(ui.dockSize, 48)
    assert.equal(ui.showWidgets, true)
    assert.equal(ui.widgetVisibility.weather, false)
    assert.equal(ui.widgetVisibility.system, true)
    assert.deepEqual(ui.uninstalledApps, ['notes'])
    assert.equal(ui.musicQuality, 'lossless')
  } finally {
    global.fetch = originalFetch
    Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true })
  }
})

test('saveServerUiConfig posts updated server-side ui config', async () => {
  const originalFetch = global.fetch
  const originalWindow = (globalThis as { window?: Window }).window
  let requestBody = ''

  mockWindowPathname('/')

  global.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    requestBody = String(init?.body || '')
    return {
      json: async () => ({ success: true, data: { quickNote: 'server note', dockHideDelay: 5 } })
    } as Response
  }) as unknown as typeof fetch

  try {
    const ui = await saveServerUiConfig({
      quickNote: 'server note',
      dockHideDelay: 5,
      uninstalledApps: ['downloads'],
      widgetVisibility: { ...DEFAULT_WIDGET_VISIBILITY, downloads: false }
    })
    assert.equal(ui.quickNote, 'server note')
    assert.equal(ui.dockHideDelay, 5)
    assert.match(requestBody, /quickNote/)
    assert.match(requestBody, /dockHideDelay/)
    assert.match(requestBody, /uninstalledApps/)
    assert.match(requestBody, /widgetVisibility/)
    assert.match(requestBody, /"downloads":false/)
  } finally {
    global.fetch = originalFetch
    Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true })
  }
})
