import { useMemo } from 'react'
import { eachDayOfInterval, format, isSameDay, isSameMonth } from 'date-fns'
import type { CalendarOccurrence, OfficialHolidayDay } from '../types'
import { formatEventTime, occurrencesOnDay } from '../date'

const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']

interface MonthViewProps {
  anchor: Date
  rangeStart: Date
  rangeEnd: Date
  occurrences: CalendarOccurrence[]
  officialHolidays: OfficialHolidayDay[]
  onCreate: (date: Date) => void
  onEdit: (occurrence: CalendarOccurrence) => void
}

export default function MonthView({ anchor, rangeStart, rangeEnd, occurrences, officialHolidays, onCreate, onEdit }: MonthViewProps) {
  const days = eachDayOfInterval({ start: rangeStart, end: rangeEnd })
  const rows = Math.ceil(days.length / 7)
  const holidayByDate = useMemo(() => new Map(officialHolidays.map((day) => [day.date, day])), [officialHolidays])

  return (
    <div data-testid="calendar-month-view" className="flex h-full min-h-0 flex-col bg-white">
      <div className="grid h-9 shrink-0 grid-cols-7 border-b border-slate-200/80 bg-white">
        {WEEKDAYS.map((label, index) => (
          <div key={label} className={`flex items-center justify-center text-[10px] font-semibold tracking-wide ${index > 4 ? 'text-slate-400' : 'text-slate-500'}`}>
            {label}
          </div>
        ))}
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-7 overflow-hidden" style={{ gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}>
        {days.map((day, index) => {
          const dayOccurrences = occurrencesOnDay(occurrences, day)
          const currentDay = isSameDay(day, new Date())
          const inMonth = isSameMonth(day, anchor)
          const weekend = index % 7 > 4
          const officialHoliday = holidayByDate.get(format(day, 'yyyy-MM-dd'))
          const visibleEventCount = officialHoliday ? 2 : 3
          return (
            <div
              key={day.toISOString()}
              onClick={() => onCreate(day)}
              className={`group min-h-0 cursor-pointer border-b border-r border-slate-200/75 p-1.5 text-left transition-colors hover:bg-indigo-50/30 sm:p-2 ${
                currentDay ? 'bg-[#fff9f7]' : inMonth ? 'bg-white' : 'bg-slate-50/55'
              }`}
            >
              <div className="mb-1 flex h-5 items-center justify-between">
                <button
                  type="button"
                  aria-label={`${format(day, 'M月d日')}新建日程`}
                  onClick={(mouseEvent) => {
                    mouseEvent.stopPropagation()
                    onCreate(day)
                  }}
                  className={`flex size-5 items-center justify-center rounded-md text-[11px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300 ${
                  currentDay
                    ? 'bg-[#f16f5d] font-semibold text-white shadow-sm'
                    : inMonth
                      ? weekend ? 'text-slate-500' : 'text-slate-700'
                      : 'text-slate-300'
                }`}>
                  {format(day, 'd')}
                </button>
                <div className="flex items-center gap-1">
                  {officialHoliday ? (
                    <span
                      title={`${officialHoliday.name}${officialHoliday.kind === 'holiday' ? '放假' : '调休上班'}`}
                      className={`flex size-5 items-center justify-center rounded-md border text-[9px] font-bold ${officialHoliday.kind === 'holiday' ? 'border-rose-100 bg-rose-50 text-rose-500' : 'border-amber-100 bg-amber-50 text-amber-600'}`}
                    >
                      {officialHoliday.kind === 'holiday' ? '休' : '班'}
                    </span>
                  ) : null}
                  {dayOccurrences.length > visibleEventCount ? <span className="text-[9px] font-medium text-slate-400">+{dayOccurrences.length - visibleEventCount}</span> : null}
                </div>
              </div>
              <div className="flex min-h-0 flex-col gap-1 overflow-hidden">
                {officialHoliday ? (
                  <span
                    data-testid={`official-holiday-${officialHoliday.date}`}
                    title={`${officialHoliday.name}${officialHoliday.kind === 'holiday' ? '放假' : '调休上班'}`}
                    className={`flex h-[19px] items-center gap-1 truncate rounded-md px-1.5 text-[10px] font-semibold ${officialHoliday.kind === 'holiday' ? 'bg-rose-50 text-rose-600' : 'bg-amber-50 text-amber-700'}`}
                  >
                    <span className="shrink-0">{officialHoliday.kind === 'holiday' ? '休' : '班'}</span>
                    <span className="truncate">{officialHoliday.name}{officialHoliday.kind === 'workday' ? '调休' : ''}</span>
                  </span>
                ) : null}
                {dayOccurrences.slice(0, visibleEventCount).map((occurrence) => (
                  <button
                    key={occurrence.key}
                    type="button"
                    onClick={(mouseEvent) => {
                      mouseEvent.stopPropagation()
                      onEdit(occurrence)
                    }}
                    className="flex h-[19px] items-center gap-1.5 truncate rounded-md px-1.5 text-[10px] font-medium text-slate-700 transition hover:brightness-95"
                    style={{ backgroundColor: `${occurrence.event.color}14`, borderLeft: `2px solid ${occurrence.event.color}` }}
                    title={`${formatEventTime(occurrence)} ${occurrence.event.title}`}
                  >
                    <span className="hidden shrink-0 text-[9px] font-normal text-slate-500 2xl:inline">{formatEventTime(occurrence)}</span>
                    <span className="truncate">{occurrence.event.title}</span>
                  </button>
                ))}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
