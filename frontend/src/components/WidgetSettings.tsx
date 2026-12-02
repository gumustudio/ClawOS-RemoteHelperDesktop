import { CloudSun, Download, Gauge, LayoutDashboard, ListTodo, Music2 } from 'lucide-react'

import type { WidgetId, WidgetVisibilityConfig } from '../lib/serverUiConfig'

interface WidgetOption {
  id: WidgetId
  name: string
  description: string
  icon: React.ElementType
}

const WIDGET_OPTIONS: WidgetOption[] = [
  { id: 'dida', name: '滴答收集箱', description: '查看、添加并完成待办任务', icon: ListTodo },
  { id: 'weather', name: '日期与天气', description: '显示时间、日期与示例城市天气', icon: CloudSun },
  { id: 'system', name: '系统与网络', description: '显示 CPU、内存、存储和网速', icon: Gauge },
  { id: 'downloads', name: '下载队列', description: '查看下载进度与任务状态', icon: Download },
  { id: 'music', name: '音乐播放', description: '显示歌曲信息与播放控制', icon: Music2 },
]

interface ToggleSwitchProps {
  checked: boolean
  disabled?: boolean
  label: string
  onChange: (checked: boolean) => void
}

function ToggleSwitch({ checked, disabled = false, label, onChange }: ToggleSwitchProps) {
  return (
    <label className={`relative inline-flex items-center ${disabled ? 'cursor-not-allowed opacity-45' : 'cursor-pointer'}`}>
      <span className="sr-only">{label}</span>
      <input
        type="checkbox"
        className="sr-only peer"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="h-5 w-9 rounded-full bg-slate-200 transition-colors peer-checked:bg-blue-500 peer-focus-visible:ring-2 peer-focus-visible:ring-blue-300 peer-disabled:peer-checked:bg-slate-300 after:absolute after:left-[2px] after:top-[2px] after:h-4 after:w-4 after:rounded-full after:border after:border-slate-300 after:bg-white after:transition-transform after:content-[''] peer-checked:after:translate-x-full peer-checked:after:border-white" />
    </label>
  )
}

interface WidgetSettingsProps {
  showWidgets: boolean
  widgetVisibility: WidgetVisibilityConfig
  unavailableWidgetIds: ReadonlySet<WidgetId>
  onShowWidgetsChange: (visible: boolean) => void
  onWidgetVisibilityChange: (widgetId: WidgetId, visible: boolean) => void
}

export default function WidgetSettings({
  showWidgets,
  widgetVisibility,
  unavailableWidgetIds,
  onShowWidgetsChange,
  onWidgetVisibilityChange,
}: WidgetSettingsProps) {
  const enabledCount = WIDGET_OPTIONS.filter(({ id }) => widgetVisibility[id] && !unavailableWidgetIds.has(id)).length

  return (
    <div className="space-y-5 animate-in fade-in duration-300">
      <div>
        <div className="flex items-center justify-between gap-4 pr-10">
          <div className="flex items-center gap-2.5">
            <LayoutDashboard className="h-5 w-5 text-blue-500" />
            <h4 className="text-lg font-bold text-slate-800">桌面小组件</h4>
          </div>
          <span className="shrink-0 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-600">
            {showWidgets ? `已启用 ${enabledCount}/${WIDGET_OPTIONS.length}` : '已全部隐藏'}
          </span>
        </div>
        <p className="mt-2 text-xs leading-5 text-slate-500">
          关闭的小组件会立即从桌面隐藏，并停止组件专属的数据请求；总开关关闭后仍会保留各项配置。
        </p>
      </div>

      <div className="flex items-center justify-between rounded-xl border border-white bg-white/80 px-4 py-3 shadow-sm">
        <div>
          <div className="text-sm font-semibold text-slate-700">显示桌面小组件</div>
          <div className="mt-0.5 text-[11px] text-slate-500">统一控制右侧全部小组件</div>
        </div>
        <ToggleSwitch
          checked={showWidgets}
          label="显示桌面小组件"
          onChange={onShowWidgetsChange}
        />
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {WIDGET_OPTIONS.map((widget) => {
          const isAvailable = !unavailableWidgetIds.has(widget.id)
          const isVisible = widgetVisibility[widget.id]
          const WidgetIcon = widget.icon

          return (
            <div
              key={widget.id}
              className={`flex items-center gap-3 rounded-xl border p-3 transition-colors ${
                isAvailable && isVisible
                  ? 'border-white bg-white/80 shadow-sm'
                  : 'border-slate-200 bg-slate-50/70'
              }`}
            >
              <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                isAvailable && isVisible
                  ? 'border-white bg-white text-blue-500 shadow-sm'
                  : 'border-slate-200 bg-slate-100 text-slate-400'
              }`}>
                <WidgetIcon className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-slate-700" title={widget.name}>{widget.name}</div>
                <div className="mt-0.5 truncate text-[11px] text-slate-500" title={widget.description}>
                  {isAvailable ? widget.description : '对应桌面应用未安装'}
                </div>
              </div>
              <ToggleSwitch
                checked={isVisible && isAvailable}
                disabled={!isAvailable}
                label={`显示${widget.name}`}
                onChange={(visible) => onWidgetVisibilityChange(widget.id, visible)}
              />
            </div>
          )
        })}
      </div>
    </div>
  )
}
