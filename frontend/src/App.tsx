import { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react'
import { Minus, Square, X, Settings, LogOut } from 'lucide-react'
import * as ContextMenu from '@radix-ui/react-context-menu'
import { DashboardIcon, MonitorIcon, FilesIcon, DownloadsIcon, NotesIcon, QuarkIcon, NeteaseIcon, DidaIcon, DshIcon, CalendarIcon } from './components/Icons'
import NeteaseLogin from './components/NeteaseLogin'
import DidaLogin from './components/DidaLogin'
import LoginScreen from './components/LoginScreen'
import ToastProvider from './components/ToastProvider'
import NotificationCenter from './components/NotificationCenter'
import AppManagementSettings from './components/AppManagementSettings'
import WidgetSettings from './components/WidgetSettings'

import { motion, AnimatePresence } from 'framer-motion'
import AIQuantIcon from "./components/AIQuantIcon"
import { withBasePath } from './lib/basePath'
import { fetchAuthSession, loginWithPassword, logoutAuthSession } from './lib/authSession'
import DesktopWidgets from './components/DesktopWidgets'
import {
  DEFAULT_WIDGET_VISIBILITY,
  fetchServerUiConfig,
  saveServerUiConfig,
  type WidgetId,
  type WidgetVisibilityConfig,
} from './lib/serverUiConfig'
import { useNotificationStore } from './store/useNotificationStore'
import { getRemoteConnectionPresentation, useRemoteConnectionStatus } from './hooks/useRemoteConnectionStatus'

const Dashboard = lazy(() => import('./apps/Dashboard'))
const ServiceMonitor = lazy(() => import('./apps/Monitor'))
const IframeApp = lazy(() => import('./apps/IframeApp'))
const MusicApp = lazy(() => import('./apps/MusicApp'))
const DownloadApp = lazy(() => import('./apps/DownloadApp'))
const NotesApp = lazy(() => import('./apps/NotesApp'))
const AIQuantApp = lazy(() => import('./apps/AIQuantApp'))
const NetdiskApp = lazy(() => import('./apps/NetdiskApp'))
const DidaApp = lazy(() => import('./apps/DidaApp'))
const CalendarApp = lazy(() => import('./apps/CalendarApp'))




type AppId = 'aiquant' | 'dashboard' | 'monitor' | 'files' | 'dsh' | 'music' | 'downloads' | 'notes' | 'calendar' | 'quark' | 'dida'
type SettingsTab = 'personal' | 'apps' | 'widgets' | 'download' | 'account' | 'about'

interface AppDef {
  id: AppId
  name: string
  icon: React.ElementType
  color: string
}

interface MiniStats {
  cpu: number
  mem: number
}

const APPS: AppDef[] = [
  { id: "aiquant", name: "AI 炒股", icon: AIQuantIcon, color: "" },
  { id: 'dashboard', name: '系统状态', icon: DashboardIcon, color: '' },
  { id: 'monitor', name: '服务监控', icon: MonitorIcon, color: '' },
  { id: 'files', name: '文件总管', icon: FilesIcon, color: '' },
  { id: 'dsh', name: 'DSH', icon: DshIcon, color: '' },
  { id: 'music', name: '网易云', icon: NeteaseIcon, color: '' },
  { id: 'downloads', name: '下载管理', icon: DownloadsIcon, color: '' },
  { id: 'notes', name: '随手小记', icon: NotesIcon, color: '' },
  { id: 'calendar', name: '日历', icon: CalendarIcon, color: '' },
  { id: 'dida', name: '滴答清单', icon: DidaIcon, color: '' },
  { id: 'quark', name: '夸克网盘', icon: QuarkIcon, color: '' }
]

const APP_IDS = new Set<AppId>(APPS.map((app) => app.id))

const SETTINGS_TABS: { id: SettingsTab; label: string }[] = [
  { id: 'personal', label: '个性化' },
  { id: 'apps', label: '应用管理' },
  { id: 'widgets', label: '桌面小组件' },
  { id: 'download', label: '下载设置' },
  { id: 'account', label: '账号授权' },
  { id: 'about', label: '关于系统' },
]

function normalizeUninstalledApps(value: string[] | undefined): AppId[] {
  return value?.filter((id): id is AppId => APP_IDS.has(id as AppId)) ?? []
}

const WALLPAPERS = [
  withBasePath('/wallpaper.svg'),
  withBasePath('/wallpapers/forest-air-v1.webp'),
  withBasePath('/wallpapers/sumi-night-v1.webp'),
  withBasePath('/wallpapers/washi-gray-v1.webp'),
  withBasePath('/wallpapers/karesansui-sage-v1.webp')
]

function App() {
  // Login state - must be declared before any useEffect that uses it
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [authChecked, setAuthChecked] = useState(false)
  const [sessionExpiresAt, setSessionExpiresAt] = useState<number | null>(null)
  const [loginError, setLoginError] = useState<string | null>(null)
  const [loginLoading, setLoginLoading] = useState(false)
  const [logoutLoading, setLogoutLoading] = useState(false)
  const authFetchReady = isAuthenticated && authChecked
  const remoteConnectionStatus = useRemoteConnectionStatus(authFetchReady)
  const remoteConnection = getRemoteConnectionPresentation(remoteConnectionStatus)

  useEffect(() => {
    document.title = 'ClawOS'
    
    // Hide splash screen smoothly after app mounts
    const splash = document.getElementById('clawos-splash')
    if (splash) {
      setTimeout(() => {
        splash.style.opacity = '0'
        setTimeout(() => splash.remove(), 500)
      }, 300) // brief delay to let React fully render the first frame
    }
  }, [])

  useEffect(() => {
    let cancelled = false

    fetchAuthSession()
      .then((session) => {
        if (cancelled) return
        setIsAuthenticated(session.authenticated)
        setSessionExpiresAt(session.expiresAt)
      })
      .catch(() => {
        if (cancelled) return
        setIsAuthenticated(false)
        setSessionExpiresAt(null)
      })
      .finally(() => {
        if (!cancelled) setAuthChecked(true)
      })

    return () => {
      cancelled = true
    }
  }, [])

  // 会话保活轮询：服务端在剩余有效期过半衰点时静默续期（滑动 7 天），
  // 前端定期重查以刷新"免密至"显示并重排到期定时器；页面重新可见时立即查一次。
  useEffect(() => {
    if (!isAuthenticated) return

    let cancelled = false
    const refreshSession = async () => {
      try {
        const session = await fetchAuthSession()
        if (cancelled) return
        if (session.authenticated) {
          setSessionExpiresAt(session.expiresAt)
        } else {
          setIsAuthenticated(false)
          setSessionExpiresAt(null)
        }
      } catch {
        // 网络抖动忽略，等待下一轮
      }
    }

    const interval = window.setInterval(() => { void refreshSession() }, 30 * 60 * 1000)
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') void refreshSession()
    }
    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      cancelled = true
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [isAuthenticated])

  const [activeApp, setActiveApp] = useState<AppId | null>(null)
  const [lastActiveApp, setLastActiveApp] = useState<AppId | null>(null)
  const [openedApps, setOpenedApps] = useState<Set<AppId>>(new Set())
  const [maximizedApps, setMaximizedApps] = useState<Set<AppId>>(new Set())
  const [time, setTime] = useState(new Date())
  const [showSettings, setShowSettings] = useState(false)

  const [settingsTab, setSettingsTab] = useState<SettingsTab>('personal')
  const [dockSize, setDockSize] = useState(48)
  const [autoHideDock, setAutoHideDock] = useState(false)
  const [defaultFullscreen, setDefaultFullscreen] = useState(false)
  const [wallpaper, setWallpaper] = useState(WALLPAPERS[0])
  const [showWidgets, setShowWidgets] = useState(true)
  const [widgetVisibility, setWidgetVisibility] = useState<WidgetVisibilityConfig>(DEFAULT_WIDGET_VISIBILITY)
  const [showMiniDock, setShowMiniDock] = useState(true)
  const [uninstalledApps, setUninstalledApps] = useState<AppId[]>([])
  const [savingAppId, setSavingAppId] = useState<AppId | null>(null)
  const [appManagementError, setAppManagementError] = useState<string | null>(null)
  const [dockHideDelay, setDockHideDelay] = useState(2)
  const [stickyNotifications, setStickyNotifications] = useState(false)
  const [neteaseConnected, setNeteaseConnected] = useState(false)
  const [uiConfigReady, setUiConfigReady] = useState(false)
  const uiConfigHydratedRef = useRef(false)
  const setNotificationBehavior = useNotificationStore((state) => state.setBehavior)
  
  const [isDockVisible, setIsDockVisible] = useState(true)
  const [isHoveringDock, setIsHoveringDock] = useState(false)
  const [windowPadX, setWindowPadX] = useState(typeof window !== 'undefined' && window.innerWidth < 768 ? 16 : 48)
  const [downloadDir, setDownloadDir] = useState('')

  useEffect(() => {
    if (!sessionExpiresAt) return

    const expireSession = () => {
      setIsAuthenticated(false)
      setSessionExpiresAt(null)
      setUiConfigReady(false)
      setShowSettings(false)
    }
    const remainingMs = sessionExpiresAt - Date.now()
    if (remainingMs <= 0) {
      expireSession()
      return
    }

    const timer = window.setTimeout(expireSession, remainingMs)
    return () => window.clearTimeout(timer)
  }, [sessionExpiresAt])

  useEffect(() => {
    if (!isAuthenticated) return
    // Fetch initial download directory
    fetch(withBasePath('/api/system/downloads/config'))
      .then(res => res.json())
      .then(data => {
        if (data.success && data.data.dir) {
          setDownloadDir(data.data.dir)
        }
      })
      .catch(console.error)
  }, [isAuthenticated])

  const handleDownloadDirUpdate = (newDir: string) => {
    setDownloadDir(newDir)
    fetch(withBasePath('/api/system/downloads/config'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dir: newDir })
    }).catch(console.error)
  }

  useEffect(() => {
    const handleResize = () => setWindowPadX(window.innerWidth < 768 ? 16 : 48)
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  useEffect(() => {
    if (!isAuthenticated) {
      setUiConfigReady(false)
      uiConfigHydratedRef.current = false
      return
    }

    let cancelled = false
    setUiConfigReady(false)
    uiConfigHydratedRef.current = false

    fetchServerUiConfig()
      .then((ui) => {
        const nextWallpaper = ui.wallpaper || WALLPAPERS[0]
        if (cancelled) return

        setDockSize(ui.dockSize)
        setAutoHideDock(ui.autoHideDock)
        setDefaultFullscreen(ui.defaultFullscreen)
        setWallpaper(nextWallpaper)
        setShowWidgets(ui.showWidgets)
        setWidgetVisibility({ ...DEFAULT_WIDGET_VISIBILITY, ...ui.widgetVisibility })
        setShowMiniDock(ui.showMiniDock ?? true)
        setUninstalledApps(normalizeUninstalledApps(ui.uninstalledApps))
        setDockHideDelay(ui.dockHideDelay)
        setStickyNotifications(ui.stickyNotifications)
      })
      .catch((error) => {
        if (cancelled) return
        console.error('Failed to load server UI config', error)
      })
      .finally(() => {
        if (!cancelled) setUiConfigReady(true)
      })

    return () => {
      cancelled = true
    }
  }, [isAuthenticated])

  useEffect(() => {
    if (!isAuthenticated || !uiConfigReady) {
      return
    }

    if (!uiConfigHydratedRef.current) {
      uiConfigHydratedRef.current = true
      return
    }

    saveServerUiConfig({
      dockSize,
      autoHideDock,
      defaultFullscreen,
      wallpaper,
      showWidgets,
      widgetVisibility,
      showMiniDock,
      dockHideDelay,
      stickyNotifications,
    }).catch((error) => {
      console.error('Failed to save server UI config', error)
    })
  }, [isAuthenticated, uiConfigReady, dockSize, autoHideDock, defaultFullscreen, wallpaper, showWidgets, widgetVisibility, showMiniDock, dockHideDelay, stickyNotifications])

  useEffect(() => {
    setNotificationBehavior({
      stickyToasts: stickyNotifications,
    })
  }, [stickyNotifications, setNotificationBehavior])

  useEffect(() => {
    if (!isAuthenticated) return
    fetch(withBasePath('/api/system/music/settings/cookie'))
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          setNeteaseConnected(data.data?.configured === true)
        }
      })
      .catch(console.error)
  }, [isAuthenticated])

  const handleNeteaseConnectionChange = (connected: boolean) => {
    setNeteaseConnected(connected)
    const clearSession = connected
      ? Promise.resolve()
      : fetch(withBasePath('/api/system/music/settings/cookie'), { method: 'DELETE' }).then(() => undefined)

    clearSession
      .then(() => window.dispatchEvent(new Event('netease-cookie-updated')))
      .catch(console.error)
  }

  useEffect(() => {
    if (!autoHideDock) {
      setIsDockVisible(true)
      return
    }
    if (isHoveringDock) {
      setIsDockVisible(true)
      return
    }
    const timer = setTimeout(() => {
      setIsDockVisible(false)
    }, dockHideDelay * 1000)
    return () => clearTimeout(timer)
  }, [autoHideDock, isHoveringDock, dockHideDelay])
  const [miniStats, setMiniStats] = useState<MiniStats | null>(null)
  const handleMiniStatsUpdate = useCallback((cpu: number, mem: number) => {
    setMiniStats({ cpu, mem })
  }, [])
  const handleWidgetVisibilityChange = useCallback((widgetId: WidgetId, visible: boolean) => {
    setWidgetVisibility((current) => ({ ...current, [widgetId]: visible }))
  }, [])

  useEffect(() => {
    if (activeApp) {
      setLastActiveApp(activeApp)
      setOpenedApps(prev => {
        if (prev.has(activeApp)) return prev
        const newSet = new Set(prev)
        newSet.add(activeApp)
        return newSet
      })
      
      // Auto maximize if setting is enabled and app is not already opened and maximized
      if (defaultFullscreen) {
        setMaximizedApps(prev => {
          if (prev.has(activeApp)) return prev
          const next = new Set(prev)
          next.add(activeApp)
          return next
        })
      }
    }
  }, [activeApp, defaultFullscreen])

  useEffect(() => {
    const timer = setInterval(() => setTime(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  const handleClose = (e: React.MouseEvent) => {
    e.stopPropagation()
    setActiveApp(null) // 隐藏至后台，和最小化一致
  }

  const handleMinimize = (e: React.MouseEvent) => {
    e.stopPropagation()
    setActiveApp(null)
  }

  const handleMaximize = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (activeApp) {
      setMaximizedApps(prev => {
        const next = new Set(prev)
        if (next.has(activeApp)) {
          next.delete(activeApp)
        } else {
          next.add(activeApp)
        }
        return next
      })
    }
  }

  const handleDockAppClick = (appId: AppId) => {
    setActiveApp((current) => (current === appId ? null : appId))
  }

  const quitApp = (appId: AppId) => {
    if (activeApp === appId) setActiveApp(null)
    if (lastActiveApp === appId) setLastActiveApp(null)
    setOpenedApps(prev => {
      const next = new Set(prev)
      next.delete(appId)
      return next
    })
    setMaximizedApps(prev => {
      const next = new Set(prev)
      next.delete(appId)
      return next
    })
  }

  const handleToggleAppInstallation = async (appId: AppId) => {
    const isUninstalling = !uninstalledApps.includes(appId)
    const nextUninstalledApps = isUninstalling
      ? [...uninstalledApps, appId]
      : uninstalledApps.filter((id) => id !== appId)

    setSavingAppId(appId)
    setAppManagementError(null)

    try {
      const savedUi = await saveServerUiConfig({ uninstalledApps: nextUninstalledApps })
      setUninstalledApps(normalizeUninstalledApps(savedUi.uninstalledApps ?? nextUninstalledApps))
      if (isUninstalling) {
        quitApp(appId)
      }
    } catch (error) {
      console.error('Failed to update app installation state', error)
      setAppManagementError('应用装载状态保存失败，请检查网络后重试。')
    } finally {
      setSavingAppId(null)
    }
  }

  // Login handler
  const handleLogin = async (inputPassword: string) => {
    setLoginLoading(true)
    setLoginError(null)
    try {
      const session = await loginWithPassword(inputPassword)
      if (session.success && session.authenticated) {
        setIsAuthenticated(true)
        setSessionExpiresAt(session.expiresAt)
        setLoginError(null)
      } else {
        setLoginError('密码错误，请重试')
      }
    } catch {
      setLoginError('验证失败，请检查网络连接')
    } finally {
      setLoginLoading(false)
    }
  }

  const handleLogout = async () => {
    setLogoutLoading(true)
    try {
      await logoutAuthSession()
    } catch (error) {
      console.error('Failed to clear auth session', error)
    } finally {
      setIsAuthenticated(false)
      setSessionExpiresAt(null)
      setUiConfigReady(false)
      setShowSettings(false)
      setActiveApp(null)
      setLastActiveApp(null)
      setOpenedApps(new Set())
      setLogoutLoading(false)
    }
  }

  if (!authChecked) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900 text-sm text-white/60">
        正在恢复登录状态…
      </div>
    )
  }

  // Show login screen if not authenticated
  if (!isAuthenticated) {
    return <LoginScreen onLogin={handleLogin} error={loginError} loading={loginLoading} />
  }

  if (!uiConfigReady) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900 text-sm text-white/60">
        正在加载桌面设置…
      </div>
    )
  }

  const showBottomDock = !showMiniDock
  const uninstalledAppSet = new Set(uninstalledApps)
  const installedApps = APPS.filter((app) => !uninstalledAppSet.has(app.id))
  const unavailableWidgetIds = new Set<WidgetId>()
  if (uninstalledAppSet.has('dida')) unavailableWidgetIds.add('dida')
  if (uninstalledAppSet.has('downloads')) unavailableWidgetIds.add('downloads')
  if (uninstalledAppSet.has('music')) unavailableWidgetIds.add('music')

  const enabledWidgets = {
    dida: widgetVisibility.dida && !unavailableWidgetIds.has('dida'),
    weather: widgetVisibility.weather,
    system: widgetVisibility.system,
    downloads: widgetVisibility.downloads && !unavailableWidgetIds.has('downloads'),
    music: widgetVisibility.music && !unavailableWidgetIds.has('music'),
  }
  const showDesktopWidgets = showWidgets && Object.values(enabledWidgets).some(Boolean)

  const renderAppContent = (id: AppId) => (
    <Suspense fallback={<div className="flex items-center justify-center h-full text-sm text-slate-400">加载中…</div>}>
      {(() => { switch (id) {
        case 'aiquant': return <AIQuantApp isActive={activeApp === 'aiquant'} />
        case 'dashboard': return <Dashboard isActive={activeApp === 'dashboard'} />
        case 'monitor': return <ServiceMonitor isActive={activeApp === 'monitor'} />
        case 'files': return <IframeApp url={withBasePath('/proxy/filebrowser/')} title="FileBrowser" />
        case 'dsh': return <IframeApp url={withBasePath('/proxy/dsh/')} title="DSH Local Build" />
        case 'music': return <MusicApp isActive={activeApp === 'music'} />
        case 'downloads': return <DownloadApp isActive={activeApp === 'downloads'} />
        case 'notes': return <NotesApp />
        case 'calendar': return <CalendarApp isActive={activeApp === 'calendar'} />
        case 'dida': return <DidaApp />
        case 'quark': return <NetdiskApp brand="quark" isActive={activeApp === 'quark'} />
        default: return null
      }})()}
    </Suspense>
  )

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-slate-900 text-slate-800 font-sans select-none">
      {/* Wallpaper */}
      <div 
        className="absolute inset-0 bg-cover bg-center z-0 will-change-auto"
        style={{ backgroundImage: `url(${wallpaper})` }}
      />
      <div 
        className="absolute inset-0 z-[1] bg-black/20 transition-opacity duration-500 ease-out pointer-events-none"
        style={{ opacity: activeApp ? 1 : 0 }}
      />

      {/* Top Status Bar */}
      <div className="absolute top-0 left-0 right-0 h-8 bg-white/30 backdrop-blur-md border-b border-white/20 z-[999] flex justify-between items-center px-4 text-xs font-medium text-slate-700 shadow-sm pointer-events-auto">
        <div className="flex items-center space-x-3">
          <div 
            onClick={() => setShowSettings(true)}
            className="cursor-pointer hover:bg-white/40 p-1 rounded-md transition-colors flex items-center justify-center"
          >
            <Settings className="w-3.5 h-3.5 text-slate-700 drop-shadow-sm" />
          </div>
          <span className="font-bold text-slate-800 tracking-wide">ClawOS</span>
        </div>
        {showMiniDock && (
          <div className="absolute left-1/2 top-0 hidden h-full -translate-x-1/2 items-center md:flex">
            <div className="flex h-7 items-center gap-0.5 rounded-xl border border-white/30 bg-white/20 px-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.38)] backdrop-blur-xl">
            {installedApps.map((app) => (
              <ContextMenu.Root key={app.id}>
                <ContextMenu.Trigger asChild>
                  <button
                    onClick={() => handleDockAppClick(app.id)}
                    title={app.name}
                    className={`relative flex h-6 w-7 items-center justify-center rounded-lg transition-colors duration-150 ${activeApp === app.id ? 'bg-white/70 shadow-[0_1px_3px_rgba(15,23,42,0.12)]' : 'hover:bg-white/45'}`}
                  >
                    <app.icon className="h-3.5 w-3.5 drop-shadow-[0_1px_1px_rgba(15,23,42,0.18)]" />
                    {openedApps.has(app.id) && (
                      <span className={`absolute bottom-0.5 left-1/2 h-0.5 -translate-x-1/2 rounded-full ${activeApp === app.id ? 'w-3 bg-slate-700' : 'w-1.5 bg-slate-500/70'}`} />
                    )}
                  </button>
                </ContextMenu.Trigger>
                {openedApps.has(app.id) && (
                  <ContextMenu.Portal>
                    <ContextMenu.Content className="min-w-[140px] bg-white rounded-lg shadow-lg border border-slate-100 p-1 z-[9999] text-xs overflow-hidden animate-in fade-in zoom-in-95">
                      <ContextMenu.Item
                        className="flex items-center px-2.5 py-1.5 cursor-pointer outline-none hover:bg-red-50 hover:text-red-600 rounded text-slate-600 data-[highlighted]:bg-red-50 data-[highlighted]:text-red-600"
                        onSelect={() => quitApp(app.id)}
                      >
                        <LogOut className="w-3 h-3 mr-2" />
                        退出 {app.name}
                      </ContextMenu.Item>
                    </ContextMenu.Content>
                  </ContextMenu.Portal>
                )}
              </ContextMenu.Root>
            ))}
            </div>
          </div>
        )}
        <div className="flex items-center space-x-4">
          {miniStats && (
            <div className="flex items-center space-x-3 bg-white/40 px-2 py-0.5 rounded-full border border-white/30 shadow-inner">
              <div className="flex items-center space-x-1">
                <span className="text-[10px] text-slate-500 font-bold">C</span>
                <div className="w-8 h-1.5 bg-slate-200/50 rounded-full overflow-hidden">
                  <div className="bg-blue-500 h-full rounded-full transition-[width] duration-1000" style={{ width: `${miniStats.cpu}%` }} />
                </div>
              </div>
              <div className="flex items-center space-x-1">
                <span className="text-[10px] text-slate-500 font-bold">M</span>
                <div className="w-8 h-1.5 bg-slate-200/50 rounded-full overflow-hidden">
                  <div className="bg-purple-500 h-full rounded-full transition-[width] duration-1000" style={{ width: `${miniStats.mem}%` }} />
                </div>
              </div>
            </div>
          )}
          <span className="flex items-center">
            <div className={`mr-1.5 h-2 w-2 rounded-full ${remoteConnection.dotClass}`} />
            {remoteConnection.label}
          </span>
          <NotificationCenter enabled={authFetchReady} />
          <span>{time.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span>
        </div>
      </div>

      <ToastProvider />

      {/* Desktop Icons */}
      <AnimatePresence>
        {!activeApp && (
          <motion.div 
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            className="absolute inset-0 z-10 p-8 pt-16 pb-32 flex flex-col flex-wrap gap-6 content-start overflow-x-auto right-0"
          >
            {installedApps.map(app => (
              <div 
                key={app.id} 
                onClick={() => setActiveApp(app.id)}
                className="flex flex-col items-center justify-center w-24 h-28 rounded-xl hover:bg-white/20 transition-[background-color,transform] duration-200 cursor-pointer group active:scale-95"
              >
                <div className="w-16 h-16 rounded-2xl bg-white/40 backdrop-blur-lg border border-white/50 shadow-xl flex items-center justify-center group-hover:shadow-2xl group-hover:-translate-y-1 transition-[transform,box-shadow] duration-200">
                  <app.icon className={`w-8 h-8 ${app.color} drop-shadow-sm`} />
                </div>
                <span className="mt-2 text-xs font-medium text-slate-800 bg-white/40 px-3 py-1 rounded-full backdrop-blur-md border border-white/20 shadow-sm">{app.name}</span>
              </div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Desktop Widgets - Always keep in DOM, hide with CSS to preserve data */}
      <motion.div
        initial={{ opacity: 0, x: 50 }}
        animate={{ 
          opacity: !activeApp && showDesktopWidgets ? 1 : 0,
          x: !activeApp && showDesktopWidgets ? 0 : 50,
          pointerEvents: !activeApp && showDesktopWidgets ? 'auto' : 'none'
        }}
        transition={{ type: "spring", stiffness: 300, damping: 30 }}
        style={{ 
          position: 'absolute',
          right: 0,
          top: 32,
          bottom: 0,
          width: showDesktopWidgets ? 640 : 0,
          zIndex: 20
        }}
      >
        <DesktopWidgets
          authReady={authFetchReady && !activeApp && showDesktopWidgets}
          didaEnabled={enabledWidgets.dida}
          downloadsEnabled={enabledWidgets.downloads}
          musicEnabled={enabledWidgets.music}
          weatherEnabled={enabledWidgets.weather}
          systemEnabled={enabledWidgets.system}
          onOpenDownloads={() => {
            if (!uninstalledAppSet.has('downloads')) setActiveApp('downloads')
          }}
          onOpenDida={() => {
            if (!uninstalledAppSet.has('dida')) setActiveApp('dida')
          }}
          onHwStats={handleMiniStatsUpdate}
        />
      </motion.div>

      {/* Settings Panel */}
      <AnimatePresence>
        {showSettings && (
          <div className="absolute inset-0 z-[100] flex items-center justify-center bg-slate-900/20 backdrop-blur-sm" onClick={() => setShowSettings(false)}>
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white/80 backdrop-blur-2xl border border-white/50 shadow-2xl rounded-2xl w-[800px] h-[540px] max-w-[calc(100vw-32px)] max-h-[calc(100vh-48px)] flex overflow-hidden"
            >
              {/* Sidebar */}
              <div className="w-48 bg-slate-50/50 border-r border-slate-200/50 flex flex-col p-6">
                <h3 className="font-bold text-lg text-slate-800 mb-6">系统设置</h3>
                <div className="space-y-1">
                  {SETTINGS_TABS.map((tab) => (
                    <div 
                      key={tab.id}
                      onClick={() => setSettingsTab(tab.id)}
                      className={`px-4 py-2.5 rounded-xl cursor-pointer text-sm font-medium transition-colors ${settingsTab === tab.id ? "bg-white text-blue-600 shadow-sm border border-slate-100" : "text-slate-600 hover:bg-slate-200/50"}`}
                    >
                      {tab.label}
                    </div>
                  ))}
                </div>
              </div>
              {/* Main Content */}
              <div className="flex-1 flex flex-col relative">
                <div className="absolute top-4 right-4 z-10">
                  <div 
                    className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center cursor-pointer hover:bg-slate-200 transition-colors"
                    onClick={() => setShowSettings(false)}
                  >
                    <X className="w-4 h-4 text-slate-600" />
                  </div>
                </div>
                <div className="p-8 flex-1 overflow-y-auto">
                  {settingsTab === "personal" && (
                    <div className="space-y-8 animate-in fade-in duration-300">
                      <h4 className="text-lg font-bold text-slate-800 mb-6">个性化</h4>
                      <div className="space-y-6">
                        {/* Wallpaper Selector */}
                        <div>
                          <label className="text-sm font-medium text-slate-700 block mb-3">系统壁纸</label>
                          <div className="grid grid-cols-5 gap-3 max-h-[140px] overflow-y-auto pr-2 custom-scrollbar">
                            {WALLPAPERS.map((wp, idx) => (
                              <div 
                                key={idx}
                                onClick={() => setWallpaper(wp)}
                                className={`h-12 rounded-lg bg-cover bg-center cursor-pointer border-2 transition-all hover:opacity-90 ${wallpaper === wp ? 'border-blue-500 shadow-md scale-[0.92]' : 'border-transparent hover:border-slate-300'}`}
                                style={{ backgroundImage: `url(${wp})` }}
                              />
                            ))}
                          </div>
                        </div>
                        <div className="h-px bg-slate-200/60 my-2" />
                        
                        <div className="flex items-center justify-between">
                          <label className="text-sm font-medium text-slate-700">自动隐藏 Dock</label>
                          <label className="relative inline-flex items-center cursor-pointer">
                            <input 
                              type="checkbox" 
                              className="sr-only peer" 
                              checked={autoHideDock}
                              onChange={(e) => setAutoHideDock(e.target.checked)}
                            />
                            <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-500"></div>
                          </label>
                        </div>
                        <div className="flex items-center justify-between">
                          <label className="text-sm font-medium text-slate-700">显示顶部迷你 Dock</label>
                          <label className="relative inline-flex items-center cursor-pointer">
                            <input
                              type="checkbox"
                              className="sr-only peer"
                              checked={showMiniDock}
                              onChange={(e) => setShowMiniDock(e.target.checked)}
                            />
                            <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-500"></div>
                          </label>
                        </div>
                        <div className="flex items-center justify-between">
                          <div>
                            <label className="text-sm font-medium text-slate-700">通知常驻显示</label>
                            <p className="text-xs text-slate-500 mt-1">关闭后通知会自动消失；开启后需手动关闭。</p>
                          </div>
                          <label className="relative inline-flex items-center cursor-pointer">
                            <input
                              type="checkbox"
                              className="sr-only peer"
                              checked={stickyNotifications}
                              onChange={(e) => setStickyNotifications(e.target.checked)}
                            />
                            <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-500"></div>
                          </label>
                        </div>
                        {autoHideDock && (
                          <div className="animate-in fade-in slide-in-from-top-2 duration-300 pl-4 border-l-2 border-slate-200">
                            <div className="flex justify-between items-center mb-2">
                              <label className="text-sm font-medium text-slate-700">
                                隐藏延迟时间
                              </label>
                              <span className="text-xs text-slate-500 font-mono">{dockHideDelay}s</span>
                            </div>
                            <input 
                              type="range" 
                              min="1" 
                              max="10" 
                              step="1"
                              value={dockHideDelay}
                              onChange={(e) => setDockHideDelay(parseInt(e.target.value, 10))}
                              className="w-full accent-blue-500 h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer"
                            />
                          </div>
                        )}
                        <div>
                          <div className="flex justify-between items-center mb-2">
                            <label className="text-sm font-medium text-slate-700">
                              Dock 栏大小
                            </label>
                            <span className="text-xs text-slate-500 font-mono">{dockSize}px</span>
                          </div>
                          <input 
                            type="range" 
                            min="32" 
                            max="80" 
                            step="4"
                            value={dockSize}
                            onChange={(e) => setDockSize(parseInt(e.target.value, 10))}
                            className="w-full accent-blue-500 h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer"
                          />
                          <div className="flex justify-between text-[10px] text-slate-400 mt-1">
                            <span>小</span>
                            <span>大</span>
                          </div>
                        </div>
                        <div className="flex items-center justify-between">
                          <label className="text-sm font-medium text-slate-700">窗口默认全屏打开</label>
                          <label className="relative inline-flex items-center cursor-pointer">
                            <input 
                              type="checkbox" 
                              className="sr-only peer" 
                              checked={defaultFullscreen}
                              onChange={(e) => setDefaultFullscreen(e.target.checked)}
                            />
                            <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-500"></div>
                          </label>
                        </div>
                      </div>
                    </div>
                  )}
                  {settingsTab === "apps" && (
                    <AppManagementSettings
                      apps={APPS}
                      uninstalledApps={uninstalledAppSet}
                      savingAppId={savingAppId}
                      error={appManagementError}
                      onToggle={handleToggleAppInstallation}
                    />
                  )}
                  {settingsTab === "widgets" && (
                    <WidgetSettings
                      showWidgets={showWidgets}
                      widgetVisibility={widgetVisibility}
                      unavailableWidgetIds={unavailableWidgetIds}
                      onShowWidgetsChange={setShowWidgets}
                      onWidgetVisibilityChange={handleWidgetVisibilityChange}
                    />
                  )}
                  {settingsTab === "download" && (
                    <div className="space-y-6 animate-in fade-in duration-300">
                      <h4 className="text-lg font-bold text-slate-800 mb-6">下载设置</h4>
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-2">默认下载保存目录</label>
                        <input 
                          type="text" 
                          value={downloadDir}
                          onChange={(e) => setDownloadDir(e.target.value)}
                          onBlur={(e) => handleDownloadDirUpdate(e.target.value)}
                          placeholder="~/Downloads"
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-300 transition-shadow"
                        />
                        <p className="text-xs text-slate-500 mt-2">此设置将全局应用于音乐与网盘的默认下载路径。修改失去焦点后自动生效。</p>
                      </div>
                    </div>
                  )}
                  {settingsTab === "account" && (
                    <div className="space-y-6 animate-in fade-in duration-300">
                      <h4 className="text-lg font-bold text-slate-800 mb-6">账号授权</h4>
                      <div className="flex items-center justify-between gap-4 rounded-xl border border-emerald-100 bg-emerald-50/70 px-4 py-3">
                        <div>
                          <div className="text-sm font-semibold text-slate-700">ClawOS 登录会话</div>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {sessionExpiresAt
                              ? `本设备免密至 ${new Date(sessionExpiresAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`
                              : '当前环境无需密码验证'}
                          </p>
                        </div>
                        {sessionExpiresAt ? (
                          <button
                            type="button"
                            disabled={logoutLoading}
                            onClick={() => void handleLogout()}
                            className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-white px-3 text-xs font-semibold text-slate-600 shadow-sm transition-colors hover:bg-red-50 hover:text-red-600 disabled:cursor-wait disabled:opacity-50"
                          >
                            <LogOut className="h-3.5 w-3.5" />
                            {logoutLoading ? '退出中' : '退出登录'}
                          </button>
                        ) : null}
                      </div>
                      <NeteaseLogin connected={neteaseConnected} onConnectedChange={handleNeteaseConnectionChange} />
                      <div className="h-px bg-slate-200 my-4" />
                      <DidaLogin />
                    </div>
                  )}
                  {settingsTab === "about" && (
                    <div className="flex flex-col items-center justify-center h-full text-center space-y-4 animate-in fade-in duration-300 pt-8">
                      <img src={withBasePath("/favicon.svg")} className="w-20 h-20 mb-2 drop-shadow-md" />
                      <h2 className="text-3xl font-bold text-slate-800">ClawOS</h2>
                       <p className="text-slate-500 font-mono text-sm bg-slate-100 px-2 py-0.5 rounded">v1.30.1</p>
                      <div className="h-px w-16 bg-slate-200 my-4" />
                      <div className="text-sm text-slate-600 space-y-2">
                        <p>构建日期：2026-04-12</p>
                        <p>开发者：<span className="font-bold text-slate-800">gumustudio</span></p>
                      </div>
                      <p className="text-xs text-slate-400 mt-8">© 2026 ClawOS. Licensed under GPL-3.0.</p>
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Active App Window */}
      {(() => {
        const visualApp = activeApp || lastActiveApp
        const isMaximized = visualApp ? maximizedApps.has(visualApp) : false
        return (
        <div 
          className="absolute z-30 flex flex-col pointer-events-none"
          style={{ 
            top: isMaximized ? 32 : 48,
            left: isMaximized ? 0 : windowPadX,
            right: isMaximized ? 0 : windowPadX,
            bottom: isMaximized 
              ? (showBottomDock && isDockVisible ? dockSize + 40 : 0)
              : (showBottomDock && isDockVisible ? dockSize + 48 : 48),
            opacity: activeApp ? 1 : 0,
            transform: activeApp ? 'scale(1)' : 'scale(0.96)',
            pointerEvents: activeApp ? 'auto' : 'none',
            transition: 'opacity 0.25s cubic-bezier(0.4,0,0.2,1), transform 0.35s cubic-bezier(0.4,0,0.2,1), top 0.35s cubic-bezier(0.4,0,0.2,1), left 0.35s cubic-bezier(0.4,0,0.2,1), right 0.35s cubic-bezier(0.4,0,0.2,1), bottom 0.35s cubic-bezier(0.4,0,0.2,1)'
          }}
        >
        <div
          className={`w-full h-full bg-white/60 backdrop-blur-2xl shadow-[0_30px_60px_rgba(0,0,0,0.12)] overflow-hidden flex flex-col ${
            isMaximized ? 'border-0 border-transparent' : 'border border-white/50'
          } ${activeApp ? 'pointer-events-auto' : 'pointer-events-none'}`}
          style={{
            borderRadius: isMaximized ? 0 : 16,
            transition: 'border-radius 0.35s cubic-bezier(0.4,0,0.2,1), border-color 0.2s ease'
          }}
        >
          {/* Window Header - macOS Style */}
          <div className="h-8 bg-white/40 border-b border-white/50 flex items-center px-3 flex-shrink-0 select-none relative transition-colors duration-300" onDoubleClick={handleMaximize}>
            
            {/* Traffic Lights (macOS buttons) */}
            <div className="flex items-center space-x-1.5 z-10">
              <div 
                onClick={handleClose}
                className="w-3 h-3 rounded-full bg-[#ff5f56] border border-[#e0443e] cursor-pointer hover:bg-[#ff5f56]/80 flex items-center justify-center group"
              >
                <X className="w-2 h-2 text-black/50 opacity-0 group-hover:opacity-100 transition-opacity" />
              </div>
              <div 
                onClick={handleMinimize}
                className="w-3 h-3 rounded-full bg-[#ffbd2e] border border-[#dea123] cursor-pointer hover:bg-[#ffbd2e]/80 flex items-center justify-center group"
              >
                <Minus className="w-2 h-2 text-black/50 opacity-0 group-hover:opacity-100 transition-opacity" />
              </div>
              <div 
                onClick={handleMaximize}
                className="w-3 h-3 rounded-full bg-[#27c93f] border border-[#1aab29] cursor-pointer hover:bg-[#27c93f]/80 flex items-center justify-center group"
              >
                <Square className="w-1.5 h-1.5 text-black/50 opacity-0 group-hover:opacity-100 transition-opacity" />
              </div>
            </div>

            {/* Centered Title */}
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="flex items-center space-x-1.5">
                {(() => {
                  const currentApp = APPS.find(a => a.id === (activeApp || lastActiveApp))
                  const AppIcon = currentApp?.icon || DashboardIcon
                  return (
                    <>
                      <AppIcon className="w-3.5 h-3.5 text-slate-600 drop-shadow-sm" />
                      <div className="font-semibold text-xs text-slate-700 tracking-wide drop-shadow-sm">
                        {currentApp?.name}
                      </div>
                    </>
                  )
                })()}
              </div>
            </div>
            
          </div>
          {/* Window Content */}
          <div className="flex-1 overflow-hidden bg-white/40 relative">
            {Array.from(openedApps).map(id => (
              <div 
                key={id} 
                className="absolute inset-0 transition-opacity duration-200 overflow-auto"
                style={{ 
                  opacity: activeApp === id ? 1 : 0,
                  pointerEvents: activeApp === id ? 'auto' : 'none',
                  zIndex: activeApp === id ? 10 : 0
                }}
              >
                {renderAppContent(id)}
              </div>
            ))}
          </div>
        </div>
        </div>
        )
      })()}

      {/* Bottom edge trigger for auto-hide dock */}
      {showBottomDock && autoHideDock && !isDockVisible && (
        <div 
          className="absolute bottom-0 left-0 right-0 h-4 z-50 pointer-events-auto"
          onMouseEnter={() => setIsHoveringDock(true)}
        />
      )}

      {/* Bottom Dock */}
      {showBottomDock && (
        <div
          className={`absolute bottom-4 left-0 right-0 z-40 flex justify-center pointer-events-none transition-transform duration-500 ease-in-out ${autoHideDock && !isDockVisible ? 'translate-y-32' : 'translate-y-0'}`}
        >
          <div
            className="bg-white/30 backdrop-blur-2xl border border-white/40 p-2 rounded-3xl shadow-[0_20px_40px_rgba(0,0,0,0.1)] flex items-center space-x-2 pointer-events-auto"
            onMouseEnter={() => setIsHoveringDock(true)}
            onMouseLeave={() => setIsHoveringDock(false)}
          >
            {installedApps.map(app => (
              <ContextMenu.Root key={app.id}>
                <ContextMenu.Trigger asChild>
                  <div
                    onClick={(e) => {
                      e.stopPropagation()
                      handleDockAppClick(app.id)
                    }}
                    className="relative group cursor-pointer"
                  >
                    <div
                      className={`rounded-2xl flex items-center justify-center transition-[background-color,transform,box-shadow] duration-300 ${activeApp === app.id ? 'bg-white/80 scale-110 shadow-lg' : 'bg-white/30 hover:bg-white/60 hover:-translate-y-2 hover:shadow-xl'}`}
                      style={{ width: dockSize, height: dockSize }}
                    >
                      <app.icon className={`${app.color}`} style={{ width: dockSize / 2, height: dockSize / 2 }} />
                    </div>
                    {activeApp === app.id && (
                      <div className="absolute -bottom-1.5 left-1/2 transform -translate-x-1/2 w-1.5 h-1.5 bg-slate-600 rounded-full" />
                    )}
                    {activeApp !== app.id && openedApps.has(app.id) && (
                      <div className="absolute -bottom-1.5 left-1/2 transform -translate-x-1/2 w-1 h-1 bg-slate-400 rounded-full" />
                    )}
                  </div>
                </ContextMenu.Trigger>
                {openedApps.has(app.id) && (
                  <ContextMenu.Portal>
                    <ContextMenu.Content className="min-w-[140px] bg-white rounded-lg shadow-lg border border-slate-100 p-1 z-[9999] text-xs overflow-hidden animate-in fade-in zoom-in-95">
                      <ContextMenu.Item
                        className="flex items-center px-2.5 py-1.5 cursor-pointer outline-none hover:bg-red-50 hover:text-red-600 rounded text-slate-600 data-[highlighted]:bg-red-50 data-[highlighted]:text-red-600"
                        onSelect={() => quitApp(app.id)}
                      >
                        <LogOut className="w-3 h-3 mr-2" />
                        退出 {app.name}
                      </ContextMenu.Item>
                    </ContextMenu.Content>
                  </ContextMenu.Portal>
                )}
              </ContextMenu.Root>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export default App
