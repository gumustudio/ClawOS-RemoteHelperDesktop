import { addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameDay, isSameMonth, startOfMonth, startOfWeek, subMonths } from 'date-fns'
import { CalendarDays, ChevronLeft, ChevronRight, ExternalLink, Eye, EyeOff, Landmark, Plus, Search } from 'lucide-react'
import { CALENDARS, type CalendarOccurrence, type OfficialHolidaySource } from './types'
import { formatEventTime } from './date'

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日']

interface SidebarProps {
  anchor: Date
  search: string
  upcoming: CalendarOccurrence[]
  visibleCalendars: ReadonlySet<string>
  officialHolidaysVisible: boolean
  officialSource?: OfficialHolidaySource
  onAnchorChange: (date: Date) => void
  onCreate: () => void
  onSearchChange: (value: string) => void
  onToggleCalendar: (id: string) => void
  onToggleOfficialHolidays: () => void
  onEditEvent: (occurrence: CalendarOccurrence) => void
}

export default function Sidebar({
  anchor,
  search,
  upcoming,
  visibleCalendars,
  officialHolidaysVisible,
  officialSource,
  onAnchorChange,
  onCreate,
  onSearchChange,
  onToggleCalendar,
  onToggleOfficialHolidays,
  onEditEvent,
}: SidebarProps) {
  const monthStart = startOfMonth(anchor)
  const days = eachDayOfInterval({
    start: startOfWeek(monthStart, { weekStartsOn: 1 }),
    end: endOfWeek(endOfMonth(monthStart), { weekStartsOn: 1 }),
  })

  return (
    <aside className="hidden w-[236px] shrink-0 flex-col border-r border-slate-200/80 bg-[#f6f7fa] xl:flex">
      <div className="border-b border-slate-200/70 px-4 pb-4 pt-5">
        <div className="mb-4 flex items-center gap-2 px-1 text-slate-900">
          <CalendarDays className="size-5 text-[#4f6ef7]" />
          <span className="text-base font-semibold tracking-tight">日历</span>
        </div>
        <button
          type="button"
          onClick={onCreate}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#4f6ef7] text-sm font-semibold text-white shadow-[0_5px_14px_rgba(79,110,247,0.18)] transition hover:bg-[#405fe7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2"
        >
          <Plus className="size-4" />
          新建日程
        </button>
        <label className="relative mt-3 block">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
          <span className="sr-only">搜索日程</span>
          <input
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="搜索日程"
            className="h-9 w-full rounded-lg border border-slate-200 bg-white/70 pl-9 pr-3 text-xs text-slate-700 outline-none transition focus:border-indigo-300 focus:bg-white focus:ring-2 focus:ring-indigo-100"
          />
        </label>
      </div>

      <div className="px-4 py-4">
        <div className="mb-3 flex items-center justify-between px-1">
          <button type="button" aria-label="上个月" onClick={() => onAnchorChange(subMonths(anchor, 1))} className="rounded-md p-1 text-slate-400 hover:bg-white hover:text-slate-700">
            <ChevronLeft className="size-4" />
          </button>
          <span className="text-xs font-semibold text-slate-700">{format(anchor, 'yyyy年M月')}</span>
          <button type="button" aria-label="下个月" onClick={() => onAnchorChange(addMonths(anchor, 1))} className="rounded-md p-1 text-slate-400 hover:bg-white hover:text-slate-700">
            <ChevronRight className="size-4" />
          </button>
        </div>
        <div className="grid grid-cols-7 text-center text-[10px] font-medium text-slate-400">
          {WEEKDAYS.map((label) => <span key={label} className="py-1">{label}</span>)}
          {days.map((day) => {
            const current = isSameDay(day, new Date())
            return (
              <button
                key={day.toISOString()}
                type="button"
                onClick={() => onAnchorChange(day)}
                className={`mx-auto flex size-6 items-center justify-center rounded-md text-[10px] transition ${
                  current
                    ? 'bg-[#4f6ef7] font-semibold text-white shadow-sm'
                    : isSameMonth(day, anchor)
                      ? 'text-slate-700 hover:bg-white'
                      : 'text-slate-300 hover:bg-white'
                }`}
              >
                {format(day, 'd')}
              </button>
            )
          })}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto border-t border-slate-200/70 px-4 py-4 [scrollbar-width:thin]">
        <h2 className="mb-3 px-1 text-xs font-semibold text-slate-800">接下来</h2>
        <div className="flex flex-col gap-1.5">
          {upcoming.length > 0 ? upcoming.slice(0, 3).map((occurrence) => (
            <button
              key={occurrence.key}
              type="button"
              onClick={() => onEditEvent(occurrence)}
              className="group flex items-start gap-2 rounded-lg px-1.5 py-1.5 text-left transition hover:bg-white"
            >
              <span className="mt-1.5 size-2 shrink-0 rounded-full" style={{ backgroundColor: occurrence.event.color }} />
              <span className="min-w-0">
                <span className="block truncate text-xs font-medium text-slate-700 group-hover:text-slate-950">{occurrence.event.title}</span>
                <span className="mt-0.5 block text-[10px] text-slate-400">{format(occurrence.start, 'M月d日')} · {formatEventTime(occurrence)}</span>
              </span>
            </button>
          )) : <p className="px-1 text-[11px] leading-5 text-slate-400">未来暂时没有日程</p>}
        </div>

        <div className="my-4 h-px bg-slate-200/70" />
        <h2 className="mb-2 px-1 text-xs font-semibold text-slate-800">我的日历</h2>
        <div className="flex flex-col gap-0.5">
          <button
            type="button"
            onClick={onToggleOfficialHolidays}
            className="group flex min-h-8 items-center gap-2 rounded-lg px-1.5 text-left text-xs text-slate-600 transition hover:bg-white hover:text-slate-900"
          >
            <span className={`flex size-3 items-center justify-center rounded-[4px] border-2 border-rose-400 ${officialHolidaysVisible ? 'bg-rose-400' : 'bg-transparent'}`} />
            <Landmark className="size-3.5 text-rose-400" />
            <span className="flex-1">法定节假日</span>
            {officialHolidaysVisible ? <Eye className="size-3.5 text-slate-300 group-hover:text-slate-500" /> : <EyeOff className="size-3.5 text-slate-300" />}
          </button>
          {CALENDARS.map((calendar) => {
            const visible = visibleCalendars.has(calendar.id)
            return (
              <button
                key={calendar.id}
                type="button"
                onClick={() => onToggleCalendar(calendar.id)}
                className="group flex h-8 items-center gap-2 rounded-lg px-1.5 text-left text-xs text-slate-600 transition hover:bg-white hover:text-slate-900"
              >
                <span className="size-3 rounded-[4px] border-2" style={{ borderColor: calendar.color, backgroundColor: visible ? calendar.color : 'transparent' }} />
                <span className="flex-1">{calendar.name}</span>
                {visible ? <Eye className="size-3.5 text-slate-300 group-hover:text-slate-500" /> : <EyeOff className="size-3.5 text-slate-300" />}
              </button>
            )
          })}
        </div>
        {officialSource ? (
          <a
            href={officialSource.url}
            target="_blank"
            rel="noreferrer"
            title={officialSource.title}
            className="mt-2 flex items-center gap-1 px-1.5 text-[10px] text-slate-400 transition hover:text-[#4f6ef7]"
          >
            {officialSource.authority} · {officialSource.documentNumber}
            <ExternalLink className="size-2.5" />
          </a>
        ) : <p className="mt-2 px-1.5 text-[10px] leading-4 text-slate-400">该年份的官方安排尚未发布</p>}
      </div>
    </aside>
  )
}
