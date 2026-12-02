import { useEffect, useState } from 'react'
import { withBasePath } from '../lib/basePath'

export type RemoteConnectionStatus = 'checking' | 'offline' | 'service' | 'tailscale'

export function getRemoteConnectionPresentation(status: RemoteConnectionStatus) {
  switch (status) {
    case 'tailscale':
      return { label: 'Tailscale 正常', dotClass: 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.8)]' }
    case 'service':
      return { label: '服务连接正常', dotClass: 'bg-sky-500 shadow-[0_0_8px_rgba(14,165,233,0.7)]' }
    case 'offline':
      return { label: '连接已中断', dotClass: 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.7)]' }
    default:
      return { label: '正在检查连接', dotClass: 'bg-amber-400 animate-pulse' }
  }
}

export function useRemoteConnectionStatus(enabled: boolean): RemoteConnectionStatus {
  const [status, setStatus] = useState<RemoteConnectionStatus>('checking')

  useEffect(() => {
    if (!enabled) {
      setStatus('checking')
      return
    }

    let disposed = false
    let inFlight = false
    let controller: AbortController | null = null

    const checkConnection = async () => {
      if (disposed || inFlight || document.hidden) return
      if (!navigator.onLine) {
        setStatus('offline')
        return
      }

      inFlight = true
      controller = new AbortController()
      try {
        const response = await fetch(withBasePath('/api/system/network'), {
          cache: 'no-store',
          signal: controller.signal,
        })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const payload = await response.json()
        if (!disposed) {
          setStatus(payload.success && payload.data?.tailscale?.active ? 'tailscale' : 'service')
        }
      } catch (error) {
        if (!disposed && !(error instanceof DOMException && error.name === 'AbortError')) {
          setStatus('offline')
        }
      } finally {
        inFlight = false
      }
    }

    const handleOffline = () => setStatus('offline')
    const handleOnline = () => void checkConnection()
    const handleVisibility = () => {
      if (!document.hidden) void checkConnection()
    }

    void checkConnection()
    const timer = window.setInterval(() => void checkConnection(), 15_000)
    window.addEventListener('offline', handleOffline)
    window.addEventListener('online', handleOnline)
    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      disposed = true
      controller?.abort()
      window.clearInterval(timer)
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('online', handleOnline)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [enabled])

  return status
}
