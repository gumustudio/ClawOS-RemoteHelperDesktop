import { useEffect, useRef } from 'react'
import { differenceInMinutes, format, isSameDay, startOfDay } from 'date-fns'
import type { CalendarOccurrence, OfficialHolidayDay } from '../types'
import { occurrencesOnDay } from '../date'

const START_HOUR = 0
const END_HOUR = 24
const HOUR_HEIGHT = 56
const HOURS = Array.from({ length: END_HOUR - START_HOUR }, (_, index) => START_HOUR + index)

interface TimeGridViewProps {
  days: Date[]
  occurrences: CalendarOccurrence[]
  officialHolidays: OfficialHolidayDay[]
  onCreate: (date: Date) => void
  onEdit: (occurrence: CalendarOccurrence) => void
}

export default function TimeGridView({ days, occurrences, officialHolidays, onCreate, onEdit }: TimeGridViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const allDayEvents = days.map((day) => occurrencesOnDay(occurrences, day).filter((occurrence) => occurrence.event.allDay))
  const timedEvents = days.map((day) => occurrencesOnDay(occurrences, day).filter((occurrence) => !occurrence.event.allDay))
  const now = new Date()
  const holidayByDate = new Map(officialHolidays.map((day) => [day.date, day]))

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 7 * HOUR_HEIGHT
  }, [days.length])

  return (
    <div data-testid={days.length === 1 ? 'calendar-day-view' : 'calendar-week-view'} className="flex h-full min-h-0 flex-col bg-white">
      <div className="grid shrink-0 border-b border-slate-200 bg-[#fbfcfe]" style={{ gridTemplateColumns: `54px repeat(${days.length}, minmax(104px, 1fr))` }}>
        <div className="border-r border-slate-200" />
        {days.map((day) => {
          const officialHoliday = holidayByDate.get(format(day, 'yyyy-MM-dd'))
          return (
            <button key={day.toISOString()} type="button" onClick={() => onCreate(day)} className="flex h-12 items-center justify-center gap-1.5 border-r border-slate-200 px-1 text-center transition hover:bg-white">
              <span className="text-[10px] font-semibold text-slate-400">{format(day, 'EEE')}</span>
              <span className={`flex size-7 items-center justify-center rounded-lg text-sm font-semibold ${isSameDay(day, now) ? 'bg-[#f16f5d] text-white shadow-sm' : 'text-slate-700'}`}>{format(day, 'd')}</span>
              {officialHoliday ? <span className={`truncate rounded px-1 py-0.5 text-[9px] font-bold ${officialHoliday.kind === 'holiday' ? 'bg-rose-50 text-rose-500' : 'bg-amber-50 text-amber-600'}`}>{officialHoliday.kind === 'holiday' ? '休' : '班'} {officialHoliday.name}</span> : null}
            </button>
          )
        })}
      </div>

      {allDayEvents.some((items) => items.length > 0) || officialHolidays.length > 0 ? (
        <div className="grid shrink-0 border-b border-slate-200" style={{ gridTemplateColumns: `54px repeat(${days.length}, minmax(104px, 1fr))` }}>
          <div className="flex items-center justify-end border-r border-slate-200 px-2 text-[9px] text-slate-400">全天</div>
          {allDayEvents.map((items, index) => {
            const dateKey = format(days[index], 'yyyy-MM-dd')
            const officialHoliday = holidayByDate.get(dateKey)
            return (
              <div key={days[index].toISOString()} className="flex min-h-9 flex-col gap-1 border-r border-slate-200 p-1">
                {officialHoliday ? (
                  <span data-testid={`official-holiday-${officialHoliday.date}`} className={`truncate rounded px-1.5 py-0.5 text-[10px] font-semibold ${officialHoliday.kind === 'holiday' ? 'bg-rose-50 text-rose-600' : 'bg-amber-50 text-amber-700'}`}>
                    {officialHoliday.kind === 'holiday' ? '休' : '班'} · {officialHoliday.name}{officialHoliday.kind === 'workday' ? '调休上班' : ''}
                  </span>
                ) : null}
                {items.slice(0, officialHoliday ? 1 : 2).map((occurrence) => (
                  <button key={occurrence.key} type="button" onClick={() => onEdit(occurrence)} className="truncate rounded px-1.5 py-0.5 text-left text-[10px] font-medium" style={{ color: occurrence.event.color, backgroundColor: `${occurrence.event.color}14` }}>
                    {occurrence.event.title}
                  </button>
                ))}
              </div>
            )
          })}
        </div>
      ) : null}

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto [scrollbar-width:thin]">
        <div className="relative grid min-w-max" style={{ gridTemplateColumns: `54px repeat(${days.length}, minmax(104px, 1fr))`, height: HOURS.length * HOUR_HEIGHT }}>
          <div className="relative border-r border-slate-200 bg-[#fbfcfe]">
            {HOURS.map((hour, index) => (
              <span key={hour} className="absolute right-2 -translate-y-1/2 text-[9px] tabular-nums text-slate-400" style={{ top: index * HOUR_HEIGHT }}>
                {String(hour).padStart(2, '0')}:00
              </span>
            ))}
          </div>
          {days.map((day, dayIndex) => {
            const currentDay = isSameDay(day, now)
            const minutesNow = now.getHours() * 60 + now.getMinutes() - START_HOUR * 60
            return (
              <div key={day.toISOString()} className={`relative border-r border-slate-200 ${currentDay ? 'bg-indigo-50/15' : 'bg-white'}`}>
                {HOURS.map((hour, index) => (
                  <button
                    key={hour}
                    type="button"
                    aria-label={`${format(day, 'M月d日')} ${hour}点新建日程`}
                    onClick={() => {
                      const target = new Date(day)
                      target.setHours(hour, 0, 0, 0)
                      onCreate(target)
                    }}
                    className="absolute left-0 right-0 border-t border-slate-200/75 transition hover:bg-indigo-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-300"
                    style={{ top: index * HOUR_HEIGHT, height: HOUR_HEIGHT }}
                  />
                ))}
                {currentDay && minutesNow >= 0 && minutesNow <= HOURS.length * 60 ? (
                  <div className="pointer-events-none absolute left-0 right-0 z-20 border-t border-[#f16f5d]" style={{ top: (minutesNow / 60) * HOUR_HEIGHT }}>
                    <span className="absolute -left-1 -top-1 size-2 rounded-full bg-[#f16f5d]" />
                  </div>
                ) : null}
                {timedEvents[dayIndex].map((occurrence) => {
                  const dayStart = startOfDay(day)
                  const startMinutes = Math.max(START_HOUR * 60, differenceInMinutes(occurrence.start, dayStart))
                  const endMinutes = Math.min(END_HOUR * 60, differenceInMinutes(occurrence.end, dayStart))
                  const top = ((startMinutes - START_HOUR * 60) / 60) * HOUR_HEIGHT
                  const height = Math.max(26, ((endMinutes - startMinutes) / 60) * HOUR_HEIGHT)
                  return (
                    <button
                      key={occurrence.key}
                      type="button"
                      onClick={() => onEdit(occurrence)}
                      className="absolute left-1 right-1 z-10 overflow-hidden rounded-md border-l-[3px] px-2 py-1 text-left shadow-[0_2px_6px_rgba(15,23,42,0.06)] transition hover:brightness-95"
                      style={{ top, height, borderColor: occurrence.event.color, backgroundColor: `${occurrence.event.color}18` }}
                    >
                      <span className="block truncate text-[10px] font-semibold text-slate-700">{occurrence.event.title}</span>
                      <span className="block text-[9px] tabular-nums text-slate-500">{format(occurrence.start, 'HH:mm')}–{format(occurrence.end, 'HH:mm')}</span>
                    </button>
                  )
                })}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
