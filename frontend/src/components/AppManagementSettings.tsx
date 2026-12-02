import { Check, Download, LoaderCircle, Trash2 } from 'lucide-react'

export interface ManagedDesktopApp<AppId extends string = string> {
  id: AppId
  name: string
  icon: React.ElementType
  color: string
}

interface AppManagementSettingsProps<AppId extends string> {
  apps: ManagedDesktopApp<AppId>[]
  uninstalledApps: ReadonlySet<AppId>
  savingAppId: AppId | null
  error: string | null
  onToggle: (appId: AppId) => void
}

export default function AppManagementSettings<AppId extends string>({
  apps,
  uninstalledApps,
  savingAppId,
  error,
  onToggle,
}: AppManagementSettingsProps<AppId>) {
  const installedCount = apps.length - uninstalledApps.size

  return (
    <div className="space-y-5 animate-in fade-in duration-300">
      <div>
        <div className="flex items-center justify-between gap-4 pr-10">
          <h4 className="text-lg font-bold text-slate-800">应用装载管理</h4>
          <span className="shrink-0 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-600">
            已安装 {installedCount}/{apps.length}
          </span>
        </div>
        <p className="mt-2 text-xs leading-5 text-slate-500">
          软卸载只会隐藏桌面和 Dock 入口，并停止装载前端应用；代码、数据和后台服务不会删除。
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-xs text-red-600" role="alert">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {apps.map((app) => {
          const isUninstalled = uninstalledApps.has(app.id)
          const isSaving = savingAppId === app.id
          const AppIcon = app.icon

          return (
            <div
              key={app.id}
              className={`flex items-center gap-3 rounded-xl border p-3 transition-colors ${
                isUninstalled
                  ? 'border-slate-200 bg-slate-50/70'
                  : 'border-white bg-white/80 shadow-sm'
              }`}
            >
              <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                isUninstalled ? 'border-slate-200 bg-slate-100 opacity-55' : 'border-white bg-white shadow-sm'
              }`}>
                <AppIcon className={`h-5 w-5 ${app.color}`} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-slate-700" title={app.name}>{app.name}</div>
                <div className={`mt-0.5 flex items-center gap-1 text-[11px] ${isUninstalled ? 'text-slate-400' : 'text-emerald-600'}`}>
                  {isUninstalled ? <Trash2 className="h-3 w-3" /> : <Check className="h-3 w-3" />}
                  {isUninstalled ? '已卸载' : '已安装'}
                </div>
              </div>
              <button
                type="button"
                disabled={savingAppId !== null}
                onClick={() => onToggle(app.id)}
                className={`flex h-8 min-w-[58px] shrink-0 items-center justify-center gap-1 rounded-lg px-2.5 text-xs font-semibold transition-colors disabled:cursor-wait disabled:opacity-50 ${
                  isUninstalled
                    ? 'bg-blue-500 text-white hover:bg-blue-600'
                    : 'bg-slate-100 text-slate-600 hover:bg-red-50 hover:text-red-600'
                }`}
                title={isUninstalled ? `重新安装 ${app.name}` : `软卸载 ${app.name}`}
              >
                {isSaving ? (
                  <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                ) : isUninstalled ? (
                  <Download className="h-3.5 w-3.5" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
                {isSaving ? '处理中' : isUninstalled ? '安装' : '卸载'}
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}
