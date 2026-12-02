import test from 'node:test'
import assert from 'node:assert/strict'

import { buildMonitorSummary, formatRelativeAge, getHealthLabel, getServiceActionSuggestion, getServiceRiskLabel, isServiceAbnormal, sortServicesBySeverity, type MonitorServiceItem } from './monitorServiceMeta'

test('getHealthLabel maps warning health to user-facing copy', () => {
  assert.deepEqual(getHealthLabel({ level: 'warning', summary: '接口异常' }), {
    text: '异常',
    className: 'text-amber-700 bg-amber-50'
  })
})

test('getServiceRiskLabel marks stopped core service as high risk', () => {
  const service: MonitorServiceItem = {
    id: 'clawos',
    name: 'clawos.service',
    status: 'stopped',
    isRunning: false,
    description: '主界面',
    kind: 'core',
    health: { level: 'down', summary: '不可用' }
  }

  assert.deepEqual(getServiceRiskLabel(service), {
    text: '高风险',
    className: 'text-red-700 bg-red-50'
  })
})

test('sortServicesBySeverity brings unhealthy services to the top', () => {
  const services: MonitorServiceItem[] = [
    {
      id: 'ok',
      name: 'ok.service',
      status: 'running',
      isRunning: true,
      description: 'ok',
      kind: 'core',
      health: { level: 'ok', summary: '正常' }
    },
    {
      id: 'warn',
      name: 'warn.service',
      status: 'running',
      isRunning: true,
      description: 'warn',
      kind: 'core',
      health: { level: 'warning', summary: '异常' }
    },
    {
      id: 'down',
      name: 'down.service',
      status: 'stopped',
      isRunning: false,
      description: 'down',
      kind: 'core',
      health: { level: 'down', summary: '不可用' }
    }
  ]

  assert.deepEqual(sortServicesBySeverity(services).map((service) => service.id), ['down', 'warn', 'ok'])
})

test('formatRelativeAge returns friendly recent text', () => {
  const timestamp = new Date(Date.now() - 5 * 60_000).toISOString()
  assert.equal(formatRelativeAge(timestamp), '5 分钟前')
})

test('isServiceAbnormal detects warning service', () => {
  const service: MonitorServiceItem = {
    id: 'aria2',
    name: 'aria2',
    status: 'running',
    isRunning: true,
    description: '下载引擎',
    kind: 'core',
    health: { level: 'warning', summary: '异常' }
  }

  assert.equal(isServiceAbnormal(service), true)
})

test('getServiceActionSuggestion returns service-specific guidance', () => {
  const service: MonitorServiceItem = {
    id: 'alist',
    name: 'alist',
    status: 'running',
    isRunning: true,
    description: '网盘后台',
    kind: 'core',
    health: { level: 'warning', summary: '异常' }
  }

  assert.match(getServiceActionSuggestion(service), /AList/)
})

test('buildMonitorSummary counts high-risk and warning services', () => {
  const services: MonitorServiceItem[] = [
    {
      id: 'down',
      name: 'down',
      status: 'stopped',
      isRunning: false,
      description: 'down',
      kind: 'core',
      health: { level: 'down', summary: '不可用' }
    },
    {
      id: 'warn',
      name: 'warn',
      status: 'running',
      isRunning: true,
      description: 'warn',
      kind: 'core',
      health: { level: 'warning', summary: '异常' }
    },
    {
      id: 'ok',
      name: 'ok',
      status: 'running',
      isRunning: true,
      description: 'ok',
      kind: 'core',
      health: { level: 'ok', summary: '正常' }
    }
  ]

  assert.deepEqual(buildMonitorSummary(services), {
    total: 3,
    highRisk: 1,
    warning: 1,
    healthy: 1
  })
})

test('getServiceRiskLabel marks failed timer as high risk', () => {
  const service: MonitorServiceItem = {
    id: 'restic-backup',
    name: 'restic-backup.timer',
    status: 'active',
    isRunning: true,
    description: '备份定时器',
    kind: 'timer',
    timerStatus: { nextRun: '2026-07-19T02:00:00.000Z', lastRun: '2026-07-12T02:00:00.000Z', lastResult: 'failed' }
  }

  assert.deepEqual(getServiceRiskLabel(service), {
    text: '高风险',
    className: 'text-red-700 bg-red-50'
  })
})

test('getServiceRiskLabel marks inactive timer as warning', () => {
  const service: MonitorServiceItem = {
    id: 'restic-backup',
    name: 'restic-backup.timer',
    status: 'inactive',
    isRunning: false,
    description: '备份定时器',
    kind: 'timer',
    timerStatus: null
  }

  assert.deepEqual(getServiceRiskLabel(service), {
    text: '需关注',
    className: 'text-amber-700 bg-amber-50'
  })
})

test('sortServicesBySeverity brings failed timer above healthy timer', () => {
  const services: MonitorServiceItem[] = [
    {
      id: 'ok-timer',
      name: 'ok.timer',
      status: 'active',
      isRunning: true,
      description: 'ok',
      kind: 'timer',
      timerStatus: { nextRun: null, lastRun: null, lastResult: 'success' }
    },
    {
      id: 'failed-timer',
      name: 'failed.timer',
      status: 'active',
      isRunning: true,
      description: 'failed',
      kind: 'timer',
      timerStatus: { nextRun: null, lastRun: null, lastResult: 'failed' }
    }
  ]

  assert.deepEqual(sortServicesBySeverity(services).map((s) => s.id), ['failed-timer', 'ok-timer'])
})

test('getServiceActionSuggestion returns timer-specific guidance for failed timer', () => {
  const service: MonitorServiceItem = {
    id: 'restic-backup',
    name: 'restic-backup.timer',
    status: 'active',
    isRunning: true,
    description: '备份',
    kind: 'timer',
    timerStatus: { nextRun: null, lastRun: null, lastResult: 'failed' }
  }

  assert.match(getServiceActionSuggestion(service), /失败/)
})

test('getServiceActionSuggestion returns guidance for inactive timer', () => {
  const service: MonitorServiceItem = {
    id: 'restic-backup',
    name: 'restic-backup.timer',
    status: 'inactive',
    isRunning: false,
    description: '备份',
    kind: 'timer',
    timerStatus: null
  }

  assert.match(getServiceActionSuggestion(service), /停止/)
})

test('buildMonitorSummary includes timer services in total count', () => {
  const services: MonitorServiceItem[] = [
    {
      id: 'ok-core',
      name: 'ok.service',
      status: 'running',
      isRunning: true,
      description: 'ok',
      kind: 'core',
      health: { level: 'ok', summary: '正常' }
    },
    {
      id: 'ok-timer',
      name: 'ok.timer',
      status: 'active',
      isRunning: true,
      description: 'ok timer',
      kind: 'timer',
      timerStatus: { nextRun: null, lastRun: null, lastResult: 'success' }
    },
    {
      id: 'failed-timer',
      name: 'failed.timer',
      status: 'active',
      isRunning: true,
      description: 'failed timer',
      kind: 'timer',
      timerStatus: { nextRun: null, lastRun: null, lastResult: 'failed' }
    }
  ]

  assert.deepEqual(buildMonitorSummary(services), {
    total: 3,
    highRisk: 1,
    warning: 0,
    healthy: 2
  })
})

test('stopped watchdog is high risk even when its previous snapshot passed', () => {
  const service: MonitorServiceItem = {
    id: 'clawos-watchdog',
    name: 'clawos-watchdog.timer',
    status: 'inactive',
    isRunning: false,
    description: '自动守护',
    kind: 'watchdog',
    watchdogStatus: {
      timestamp: new Date().toISOString(),
      result: 'passed',
      message: '上次巡检正常'
    }
  }

  assert.deepEqual(getServiceRiskLabel(service), {
    text: '高风险',
    className: 'text-red-700 bg-red-50'
  })
  assert.equal(buildMonitorSummary([service]).highRisk, 1)
  assert.match(getServiceActionSuggestion(service), /立即启动/)
})

test('running process-only core service counts as healthy', () => {
  const service: MonitorServiceItem = {
    id: 'display-inhibit',
    name: 'clawos-display-inhibit.service',
    status: 'running',
    isRunning: true,
    description: '显示保活',
    kind: 'core',
    health: { level: 'unknown', summary: '当前仅检测进程状态' }
  }

  assert.deepEqual(buildMonitorSummary([service]), {
    total: 1,
    highRisk: 0,
    warning: 0,
    healthy: 1
  })
})
