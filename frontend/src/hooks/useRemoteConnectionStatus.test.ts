import test from 'node:test'
import assert from 'node:assert/strict'
import { getRemoteConnectionPresentation } from './useRemoteConnectionStatus'

test('remote connection labels never claim Tailscale is healthy while offline', () => {
  assert.equal(getRemoteConnectionPresentation('offline').label, '连接已中断')
  assert.equal(getRemoteConnectionPresentation('checking').label, '正在检查连接')
  assert.equal(getRemoteConnectionPresentation('service').label, '服务连接正常')
  assert.equal(getRemoteConnectionPresentation('tailscale').label, 'Tailscale 正常')
})
