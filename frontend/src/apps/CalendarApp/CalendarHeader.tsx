import { addDays, addMonths, addWeeks, addYears, format } from 'date-fns'
import { ChevronLeft, ChevronRight, Search } from 'lucide-react'
import type { CalendarView } from './types'

const VIEW_OPTIONS: { id: CalendarView; label: string }[] = [
  { id: 'month', label: '月' },
  { id: 'week', label: '周' },
  { id: 'day', label: '日' },
  { id: 'year', label: '年' },
  { id: 'agenda', label: '日程' },
]

function titleForView(view: CalendarView, anchor: Date): string {
  if (view === 'day') return format(anchor, 'yyyy年M月d日')
  if (view === 'year') return format(anchor, 'yyyy年')
  return format(anchor, 'yyyy年M月')
}

function moveAnchor(view: CalendarView, anchor: Date, amount: number): Date {
  if (view === 'day') return addDays(anchor, amount)
  if (view === 'week') return addWeeks(anchor, amount)
  if (view === 'year') return addYears(anchor, amount)
  return addMonths(anchor, amount)
}

interface CalendarHeaderProps {
  view: CalendarView
  anchor: Date
  search: string
  onAnchorChange: (date: Date) => void
  onSearchChange: (value: string) => void
  onViewChange: (view: CalendarView) => void
}

export default function CalendarHeader({
  view,
  anchor,
  search,
  onAnchorChange,
  onSearchChange,
  onViewChange,
}: CalendarHeaderProps) {
  return (
    <header className="flex min-h-[68px] flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 bg-white px-4 py-3 sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <h1 className="min-w-[112px] truncate text-xl font-semibold tracking-[-0.03em] text-slate-900 sm:text-2xl">
          {titleForView(view, anchor)}
        </h1>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="上一段时间"
            onClick={() => onAnchorChange(moveAnchor(view, anchor, -1))}
            className="flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          >
            <ChevronLeft className="size-4" />
          </button>
          <button
            type="button"
            aria-label="下一段时间"
            onClick={() => onAnchorChange(moveAnchor(view, anchor, 1))}
            className="flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          >
            <ChevronRight className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => onAnchorChange(new Date())}
            className="ml-1 h-8 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          >
            今天
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <label className="relative hidden lg:block">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
          <span className="sr-only">搜索日程</span>
          <input
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="搜索日程"
            className="h-8 w-36 rounded-lg border border-slate-200 bg-slate-50/70 pl-8 pr-3 text-xs text-slate-700 outline-none transition focus:border-indigo-300 focus:bg-white focus:ring-2 focus:ring-indigo-100"
          />
        </label>
        <div className="flex overflow-hidden rounded-lg border border-slate-200 bg-slate-50 p-0.5" role="tablist" aria-label="日历视图">
          {VIEW_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              role="tab"
              aria-selected={view === option.id}
              onClick={() => onViewChange(option.id)}
              className={`h-7 min-w-9 rounded-md px-2 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                view === option.id
                  ? 'bg-[#4f6ef7] text-white shadow-sm'
                  : 'text-slate-500 hover:bg-white hover:text-slate-800'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
    </header>
  )
}
