import { useState, useEffect, useCallback, useRef, type ReactNode } from 'react'
import { 
  ArrowPathIcon, 
  ShieldCheckIcon, 
  ClockIcon, 
  ServerIcon,
  PlayIcon,
  StopIcon,
  ArrowPathRoundedSquareIcon
} from '@heroicons/react/24/solid'
import { withBasePath } from '../lib/basePath'
import { getBackupObservationClassName } from './monitorBackupMeta'
import { buildMonitorSummary, formatRelativeAge, getHealthLabel, getServiceActionSuggestion, getServiceRiskLabel, sortServicesBySeverity, type MonitorServiceItem } from './monitorServiceMeta'

interface ServiceStatus extends MonitorServiceItem {
  id: string
  name: string
  status: string
  isRunning: boolean
  description: string
  kind: 'core' | 'watchdog' | 'timer'
  hasUnit?: boolean
  hasDocker?: boolean
}

interface TimeshiftStatus {
  latest: string | null
  timestamp?: string
  error?: string
  message?: string
}

interface ResticBackupStatus {
  rootDirectory: string
  localRepo: BackupStatus
  status: 'ok' | 'warning'
  message: string
}

interface BackupStatus {
  latest: string | null
  latestName?: string
  timestamp?: string
  count: number
  directory: string
  error?: string
  message?: string
}

interface SecuritySurfaceStatus {
  summary: {
    level: 'ok' | 'warning'
    message: string
  }
  ports: Array<{
    name: string
    port: number
    expected: 'local-only' | 'direct-access'
    actual: 'local-only' | 'direct-access' | 'closed'
    ok: boolean
  }>
  credentials: {
    alistAdmin: {
      weak: boolean
      source: 'env'
    }
    aria2Secret: {
      weak: boolean
      source: 'env'
    }
  }
}

const SCROLL_AREA_CLASS = 'min-h-0 overflow-y-auto overscroll-contain pr-1 [scrollbar-color:rgba(148,163,184,0.45)_transparent] [scrollbar-width:thin]'

function MonitorPanel({
  title,
  icon,
  count,
  children,
  className = '',
}: {
  title: string
  icon: ReactNode
  count?: number
  children: ReactNode
  className?: string
}) {
  return (
    <section className={`flex min-h-0 flex-col overflow-hidden rounded-2xl border border-white/50 bg-white/55 shadow-sm backdrop-blur-md ${className}`}>
      <header className="flex h-11 shrink-0 items-center justify-between border-b border-slate-200/55 px-3.5">
        <div className="flex min-w-0 items-center gap-2 text-slate-700">
          {icon}
          <h3 className="truncate text-sm font-semibold tracking-tight">{title}</h3>
        </div>
        {typeof count === 'number' ? (
          <span className="rounded-md bg-slate-100/80 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-slate-500">
            {count}
          </span>
        ) : null}
      </header>
      <div className="min-h-0 flex-1 p-3">{children}</div>
    </section>
  )
}

export default function ServiceMonitor({ isActive = true }: { isActive?: boolean }) {
  const [services, setServices] = useState<ServiceStatus[]>([])
  const [security, setSecurity] = useState<SecuritySurfaceStatus | null>(null)
  const [restic, setRestic] = useState<ResticBackupStatus | null>(null)
  const [timeshift, setTimeshift] = useState<TimeshiftStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [actionLoading, setActionLoading] = useState<string | null>(null)
  const fetchInFlightRef = useRef(false)

  const fetchData = useCallback(async () => {
      if (fetchInFlightRef.current) return
      fetchInFlightRef.current = true
      try {
        const [svcRes, securityRes, resticRes, tsRes] = await Promise.all([
        fetch(withBasePath('/api/system/services')),
        fetch(withBasePath('/api/system/security-surface')),
        fetch(withBasePath('/api/system/restic-backup')),
        fetch(withBasePath('/api/system/timeshift')),
      ])

      const svcJson = await svcRes.json()
      const securityJson = await securityRes.json()
      const resticJson = await resticRes.json()
      const tsJson = await tsRes.json()

      if (svcJson.success) setServices(svcJson.data)
      if (securityJson.success) setSecurity(securityJson.data)
      if (resticJson.success) setRestic(resticJson.data)
      if (tsJson.success) setTimeshift(tsJson.data)
      
    } catch (error) {
      console.error('Failed to fetch monitor data', error)
    } finally {
      fetchInFlightRef.current = false
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  const handleManualRefresh = () => {
    if (fetchInFlightRef.current) return
    setRefreshing(true)
    void fetchData()
  }

  const handleServiceAction = async (serviceId: string, action: 'start' | 'stop' | 'restart') => {
    setActionLoading(`${serviceId}:${action}`)
    try {
      const res = await fetch(withBasePath(`/api/system/services/${serviceId}/action`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action })
      })
      const json = await res.json()
      if (!json.success) {
        console.error('Service action failed:', json.error)
      }
      await fetchData()
    } catch (error) {
      console.error('Service action error', error)
    } finally {
      setActionLoading(null)
    }
  }

  useEffect(() => {
    if (!isActive) return
    void fetchData()
    const timer = setInterval(() => void fetchData(), 10000)
    return () => clearInterval(timer)
  }, [fetchData, isActive])

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full text-slate-500">
        <ArrowPathIcon className="w-6 h-6 animate-spin mr-2" /> 正在探针连接中...
      </div>
    )
  }

  const coreServices = sortServicesBySeverity(services.filter((service) => service.kind === 'core'))
  const watchdogServices = sortServicesBySeverity(services.filter((service) => service.kind === 'watchdog'))
  const timerServices = sortServicesBySeverity(services.filter((service) => service.kind === 'timer'))
  const allServices = [...coreServices, ...watchdogServices, ...timerServices]
  const summary = buildMonitorSummary(allServices)

  const getStatusLabel = (service: ServiceStatus) => {
    if (service.isRunning) {
      if (service.kind === 'timer') {
        return { text: '已启用', className: 'text-green-600 bg-green-500/10', dot: 'bg-green-500 animate-pulse' }
      }
      if (service.kind === 'watchdog') {
        return { text: '守护中', className: 'text-green-600 bg-green-500/10', dot: 'bg-green-500 animate-pulse' }
      }
      return { text: '运行中', className: 'text-green-600 bg-green-500/10', dot: 'bg-green-500 animate-pulse' }
    }

    if (service.status === 'activating') {
      return { text: '启动中', className: 'text-amber-600 bg-amber-500/10', dot: 'bg-amber-500 animate-pulse' }
    }

    return {
      text: service.kind === 'timer' || service.kind === 'watchdog' ? '已停止' : '未运行',
      className: 'text-red-600 bg-red-500/10',
      dot: 'bg-red-500'
    }
  }

  const getWatchdogResultLabel = (result?: string) => {
    switch (result) {
      case 'passed':
        return '通过'
      case 'retrying':
        return '重试中'
      case 'repairing':
        return '修复中'
      case 'failed':
        return '失败'
      default:
        return '暂无记录'
    }
  }

  const formatWatchdogTimestamp = (timestamp?: string) => {
    if (!timestamp) {
      return '等待首次检查'
    }

    const date = new Date(timestamp)
    if (Number.isNaN(date.getTime())) {
      return '时间未知'
    }

    return date.toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    })
  }

  const formatBackupTimestamp = (timestamp?: string) => {
    if (!timestamp) {
      return '时间未知'
    }

    const date = new Date(timestamp)
    if (Number.isNaN(date.getTime())) {
      return '时间未知'
    }

    return date.toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    })
  }

  const formatTimerTimestamp = (timestamp?: string | null) => {
    if (!timestamp) {
      return '暂无记录'
    }
    return formatBackupTimestamp(timestamp)
  }

  const getTimerResultLabel = (result?: string) => {
    switch (result) {
      case 'success':
        return '成功'
      case 'failed':
        return '失败'
      default:
        return '暂无结果'
    }
  }

  const isActionDisabled = (serviceId: string, action: string) => {
    return actionLoading === `${serviceId}:${action}`
  }

  const renderActionButton = (service: ServiceStatus, action: 'start' | 'stop' | 'restart', icon: React.ReactNode, label: string, dangerClassName = '') => {
    const isLoading = isActionDisabled(service.id, action)
    return (
      <button
        key={action}
        onClick={() => handleServiceAction(service.id, action)}
        disabled={isLoading}
        title={label}
        aria-label={`${service.name}${label}`}
        className={`rounded-md p-1 text-slate-400 transition-colors hover:bg-white/60 hover:text-slate-700 disabled:opacity-40 ${dangerClassName}`}
      >
        {isLoading ? <ArrowPathIcon className="w-3.5 h-3.5 animate-spin" /> : icon}
      </button>
    )
  }

  const renderBackupContent = (options: {
    accentClassName: string
    backup: TimeshiftStatus | BackupStatus | null
    showCount?: boolean
    showDirectory?: boolean
  }) => {
    const backup = options.backup
    const extendedBackup = backup as BackupStatus | null

    if (backup?.error) {
      return <div className="flex h-full items-center justify-center text-center text-xs text-red-500">{backup.error}</div>
    }

    if (!backup?.latest) {
      return <div className="flex h-full items-center justify-center text-center text-xs text-slate-500">{backup?.message || '暂无备份记录'}</div>
    }

    return (
      <div className="flex h-full min-h-0 items-center gap-3 rounded-xl border border-white/50 bg-white/45 px-3 py-2.5">
        <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/70 ${options.accentClassName}`}>
          <ClockIcon className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[10px] font-medium text-slate-400">最新备份</div>
          <div className="mt-0.5 truncate text-sm font-semibold tracking-tight text-slate-800" title={extendedBackup?.latestName || backup.latest}>
            {extendedBackup?.latestName || backup.latest}
          </div>
          <div className="mt-1 flex items-center gap-2 text-[10px] text-slate-400">
            <span>{formatBackupTimestamp(backup.timestamp)}</span>
            {options.showCount && typeof extendedBackup?.count === 'number' ? <span>{extendedBackup.count} 份</span> : null}
          </div>
          {options.showDirectory && extendedBackup?.directory ? (
            <div className="mt-1 truncate text-[10px] text-slate-400" title={extendedBackup.directory}>{extendedBackup.directory}</div>
          ) : null}
        </div>
      </div>
    )
  }

  const renderResticBackupContent = (backup: ResticBackupStatus | null) => {
    const getStatusMeta = () => {
      if (!backup) {
        return { className: 'border-slate-200 bg-white/40 text-slate-500' }
      }

      return { className: getBackupObservationClassName(backup.status) }
    }

    if (!backup) {
      return <div className="flex h-full items-center justify-center text-center text-xs text-slate-500">暂无 restic 备份信息</div>
    }

    return (
      <div className="flex h-full min-h-0 flex-col gap-2">
        <div className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[10px] ${getStatusMeta().className}`}>
          <div className="truncate font-semibold" title={backup.message}>仓库状态：{backup.message}</div>
        </div>
        <div className="min-h-0 flex-1 rounded-xl border border-white/50 bg-white/45 px-3 py-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-slate-800">
                {backup.localRepo.latestName || backup.localRepo.latest || backup.localRepo.message || '暂无快照'}
              </div>
              <div className={`mt-1 text-[10px] ${backup.localRepo.error ? 'text-red-600' : 'text-slate-400'}`}>
                {backup.localRepo.error || formatBackupTimestamp(backup.localRepo.timestamp)}
              </div>
            </div>
            <div className="shrink-0 rounded-md bg-violet-50 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700">
              {backup.localRepo.count} 份
            </div>
          </div>
          <div className="mt-2 space-y-1 border-t border-slate-100 pt-2 text-[10px] text-slate-400">
            <div className="truncate" title={backup.localRepo.directory}>仓库：{backup.localRepo.directory}</div>
            <div className="truncate" title={backup.rootDirectory}>根目录：{backup.rootDirectory}</div>
          </div>
        </div>
      </div>
    )
  }

  const renderSecurityContent = (status: SecuritySurfaceStatus | null) => {
    const summaryClassName = !status
      ? 'border-slate-200 bg-white/40 text-slate-500'
      : status.summary.level === 'ok'
        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
        : 'border-amber-200 bg-amber-50 text-amber-700'

    const exposureLabel = (value: SecuritySurfaceStatus['ports'][number]['actual']) => {
      switch (value) {
        case 'local-only':
          return '仅本机'
        case 'direct-access':
          return '对外监听'
        default:
          return '未监听'
      }
    }

    if (!status) {
      return <div className="flex h-full items-center justify-center text-center text-xs text-slate-500">暂无安全状态信息</div>
    }

    return (
      <div className="flex h-full min-h-0 flex-col gap-2">
        <div className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[10px] ${summaryClassName}`}>
          <div className="truncate font-semibold" title={status.summary.message}>{status.summary.message}</div>
        </div>
        <div data-testid="security-port-scroll" className={`${SCROLL_AREA_CLASS} flex-1 space-y-1.5 rounded-xl border border-white/50 bg-white/45 p-2`}>
          {status.ports.map((port) => (
            <div key={port.port} className="flex items-center justify-between gap-2 rounded-lg px-1.5 py-1 text-[10px] hover:bg-white/55">
              <div className="min-w-0">
                <div className="truncate font-semibold text-slate-800">{port.name} <span className="font-normal text-slate-400">:{port.port}</span></div>
                <div className="truncate text-slate-400">预期 {port.expected === 'local-only' ? '仅本机' : '允许直连'}</div>
              </div>
              <span className={`shrink-0 rounded-md px-1.5 py-0.5 font-semibold ${port.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                {exposureLabel(port.actual)}
              </span>
            </div>
          ))}
        </div>
        <div className="grid shrink-0 grid-cols-2 gap-1.5 text-[10px]">
          <div className="rounded-lg border border-white/50 bg-white/45 px-2 py-1.5">
            <div className="truncate text-slate-400">AList 密码</div>
            <div className={`mt-0.5 font-semibold ${status.credentials.alistAdmin.weak ? 'text-amber-700' : 'text-emerald-700'}`}>
              {status.credentials.alistAdmin.weak ? '弱密码' : '已替换'}
            </div>
          </div>
          <div className="rounded-lg border border-white/50 bg-white/45 px-2 py-1.5">
            <div className="truncate text-slate-400">aria2 Secret</div>
            <div className={`mt-0.5 font-semibold ${status.credentials.aria2Secret.weak ? 'text-amber-700' : 'text-emerald-700'}`}>
              {status.credentials.aria2Secret.weak ? '弱密钥' : '已替换'}
            </div>
          </div>
        </div>
      </div>
    )
  }

  const renderStatus = (service: ServiceStatus) => {
    const statusLabel = getStatusLabel(service)
    const healthLabel = getHealthLabel(service.health)
    const riskLabel = getServiceRiskLabel(service)
    const actionSuggestion = getServiceActionSuggestion(service)
    const canControl = service.hasUnit || service.hasDocker

    return (
      <div key={service.id} className="group flex items-center justify-between gap-2 rounded-xl border border-white/35 bg-white/[0.42] px-3 py-2 transition-colors hover:bg-white/[0.58]">
        <div className="min-w-0">
          <div className="truncate text-xs font-semibold text-slate-800" title={service.name}>{service.name}</div>
          <div className="mt-0.5 truncate text-[10px] text-slate-500" title={service.description}>{service.description}</div>
          {service.kind === 'core' && service.health && (
            <div className="mt-1 flex items-center gap-1.5 text-[9px] text-slate-400">
              <span className={`px-1.5 py-0.5 rounded-sm font-semibold ${healthLabel.className}`}>健康: {healthLabel.text}</span>
              <span className={`px-1.5 py-0.5 rounded-sm font-semibold ${riskLabel.className}`}>风险: {riskLabel.text}</span>
              <span className="min-w-0 truncate" title={service.health.detail || service.health.summary}>{service.health.summary}</span>
            </div>
          )}
          {service.kind === 'watchdog' && (
            <div className="mt-1 flex items-center gap-1.5 text-[9px] text-slate-400">
              <span className="bg-white/50 px-1.5 py-0.5 rounded-sm">最近: {getWatchdogResultLabel(service.watchdogStatus?.result)}</span>
              <span className={`px-1.5 py-0.5 rounded-sm font-semibold ${riskLabel.className}`}>风险: {riskLabel.text}</span>
              <span className="min-w-0 truncate" title={`${service.watchdogStatus?.message ?? '等待检查'} · ${formatWatchdogTimestamp(service.watchdogStatus?.timestamp)}`}>
                {service.watchdogStatus?.message ?? '等待检查'} · {formatRelativeAge(service.watchdogStatus?.timestamp)}
              </span>
            </div>
          )}
          {service.kind === 'timer' && (
            <div className="mt-1 flex items-center gap-1.5 text-[9px] text-slate-400">
              <span className={`px-1.5 py-0.5 rounded-sm font-semibold ${riskLabel.className}`}>风险: {riskLabel.text}</span>
              <span className="bg-white/50 px-1.5 py-0.5 rounded-sm">上次: {getTimerResultLabel(service.timerStatus?.lastResult)}</span>
              {service.timerStatus?.nextRun && (
                <span className="min-w-0 truncate text-indigo-500" title={`上次：${formatTimerTimestamp(service.timerStatus?.lastRun)} · 下次：${formatTimerTimestamp(service.timerStatus.nextRun)}`}>
                  下次: {formatTimerTimestamp(service.timerStatus.nextRun)}
                </span>
              )}
            </div>
          )}
          <div className="mt-1 truncate text-[9px] text-slate-400" title={actionSuggestion}>建议：{actionSuggestion}</div>
        </div>
        <div className="flex items-center shrink-0 gap-1.5">
          {canControl && (
            <div className="flex items-center gap-0.5">
              {!service.isRunning && renderActionButton(service, 'start', <PlayIcon className="w-3.5 h-3.5" />, '启动')}
              {service.isRunning && renderActionButton(service, 'restart', <ArrowPathRoundedSquareIcon className="w-3.5 h-3.5" />, '重启')}
              {service.isRunning && renderActionButton(service, 'stop', <StopIcon className="w-3.5 h-3.5" />, '停止', 'hover:text-red-600')}
            </div>
          )}
          <span className={`flex items-center text-[11px] px-2.5 py-1 rounded-full font-semibold tracking-wide ${statusLabel.className}`}>
            <span className={`w-1.5 h-1.5 rounded-full mr-1.5 ${statusLabel.dot}`} /> {statusLabel.text}
          </span>
        </div>
      </div>
    )
  }

  const summaryItems = [
    { label: '总数', value: summary.total, className: 'text-slate-800' },
    { label: '高风险', value: summary.highRisk, className: 'text-red-700' },
    { label: '需关注', value: summary.warning, className: 'text-amber-700' },
    { label: '正常', value: summary.healthy, className: 'text-emerald-700' },
  ]

  return (
    <div data-testid="monitor-dashboard" className="h-full min-h-0 overflow-y-auto p-3 sm:p-4 xl:overflow-hidden">
      <div className="mx-auto flex min-h-full max-w-[1600px] flex-col gap-3 xl:h-full xl:min-h-0">
        <section className="shrink-0 rounded-2xl border border-white/50 bg-white/55 px-3 py-2.5 shadow-sm backdrop-blur-md sm:px-4 xl:h-[72px]">
          <div className="flex h-full flex-wrap items-center gap-3 sm:flex-nowrap">
            <div className="min-w-[132px] flex-1 sm:flex-none">
              <div className="text-sm font-semibold tracking-tight text-slate-800">服务总览</div>
              <div className="mt-1 flex items-center text-[10px] text-slate-400">
                <span className="mr-1.5 h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                系统探针运行中
              </div>
            </div>
            <div className="grid min-w-[300px] flex-1 grid-cols-4 divide-x divide-slate-200/70">
              {summaryItems.map((item) => (
                <div key={item.label} className="flex items-center justify-center gap-2 px-2">
                  <span className="text-[10px] font-medium text-slate-400">{item.label}</span>
                  <span className={`text-lg font-bold tabular-nums ${item.className}`}>{item.value}</span>
                </div>
              ))}
            </div>
            <button
              onClick={handleManualRefresh}
              disabled={refreshing}
              className="flex h-8 shrink-0 items-center gap-1.5 rounded-xl border border-white/60 bg-white/55 px-3 text-[10px] font-medium text-slate-500 transition-colors hover:bg-white/80 hover:text-slate-700 disabled:opacity-40"
            >
              <ArrowPathIcon className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              手动刷新
            </button>
          </div>
        </section>

        <div className="grid gap-3 xl:min-h-0 xl:flex-1 xl:grid-cols-[minmax(0,1.18fr)_minmax(0,0.94fr)_minmax(0,0.88fr)]">
          <MonitorPanel
            title="核心服务"
            count={coreServices.length}
            icon={<ServerIcon className="h-4 w-4 text-indigo-500" />}
            className="min-h-[430px] xl:min-h-0"
          >
            <div data-testid="core-service-scroll" className={`${SCROLL_AREA_CLASS} h-full space-y-1.5`}>
              {coreServices.map(renderStatus)}
            </div>
          </MonitorPanel>

          <div className="grid gap-3 lg:grid-cols-2 xl:min-h-0 xl:grid-cols-1 xl:grid-rows-2">
            <MonitorPanel
              title="自动守护"
              count={watchdogServices.length}
              icon={<ShieldCheckIcon className="h-4 w-4 text-indigo-400" />}
              className="min-h-[210px] xl:min-h-0"
            >
              <div data-testid="watchdog-service-scroll" className={`${SCROLL_AREA_CLASS} h-full space-y-1.5`}>
                {watchdogServices.length > 0 ? watchdogServices.map(renderStatus) : <div className="text-xs text-slate-400">暂无守护服务</div>}
              </div>
            </MonitorPanel>

            <MonitorPanel
              title="定时任务"
              count={timerServices.length}
              icon={<ClockIcon className="h-4 w-4 text-amber-500" />}
              className="min-h-[230px] xl:min-h-0"
            >
              <div data-testid="timer-service-scroll" className={`${SCROLL_AREA_CLASS} h-full space-y-1.5`}>
                {timerServices.length > 0 ? timerServices.map(renderStatus) : <div className="text-xs text-slate-400">暂无定时任务</div>}
              </div>
            </MonitorPanel>
          </div>

          <div className="grid gap-3 lg:col-span-2 lg:grid-cols-3 xl:col-span-1 xl:min-h-0 xl:grid-cols-1 xl:grid-rows-[1.35fr_1fr_0.72fr]">
            <MonitorPanel title="安全状态" icon={<ShieldCheckIcon className="h-4 w-4 text-rose-500" />} className="min-h-[230px] xl:min-h-0">
              {renderSecurityContent(security)}
            </MonitorPanel>

            <MonitorPanel title="本地 Restic 备份" icon={<ShieldCheckIcon className="h-4 w-4 text-violet-500" />} className="min-h-[180px] xl:min-h-0">
              {renderResticBackupContent(restic)}
            </MonitorPanel>

            <MonitorPanel title="系统级备份" icon={<ShieldCheckIcon className="h-4 w-4 text-teal-500" />} className="min-h-[130px] xl:min-h-0">
              {renderBackupContent({ accentClassName: 'text-teal-500', backup: timeshift })}
            </MonitorPanel>
          </div>
        </div>
      </div>
    </div>
  )
}
