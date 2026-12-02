import { eachDayOfInterval, endOfMonth, endOfWeek, format, isSameDay, isSameMonth, startOfMonth, startOfWeek } from 'date-fns'
import type { CalendarOccurrence, OfficialHolidayDay } from '../types'
import { occurrencesOnDay } from '../date'

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日']

interface YearViewProps {
  anchor: Date
  occurrences: CalendarOccurrence[]
  officialHolidays: OfficialHolidayDay[]
  onOpenMonth: (date: Date) => void
}

export default function YearView({ anchor, occurrences, officialHolidays, onOpenMonth }: YearViewProps) {
  const months = Array.from({ length: 12 }, (_, month) => new Date(anchor.getFullYear(), month, 1))
  const holidayByDate = new Map(officialHolidays.map((day) => [day.date, day]))

  return (
    <div data-testid="calendar-year-view" className="h-full overflow-y-auto bg-[#fbfcfe] p-4 [scrollbar-width:thin] sm:p-5">
      <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {months.map((month) => {
          const days = eachDayOfInterval({
            start: startOfWeek(startOfMonth(month), { weekStartsOn: 1 }),
            end: endOfWeek(endOfMonth(month), { weekStartsOn: 1 }),
          })
          return (
            <section key={month.toISOString()} className="rounded-xl border border-slate-200/80 bg-white px-3 pb-3 pt-2.5 shadow-[0_3px_12px_rgba(15,23,42,0.035)]">
              <button type="button" onClick={() => onOpenMonth(month)} className="mb-2 text-sm font-semibold text-slate-800 hover:text-[#4f6ef7]">{format(month, 'M月')}</button>
              <div className="grid grid-cols-7 text-center text-[9px] font-medium text-slate-400">
                {WEEKDAYS.map((day) => <span key={day} className="py-0.5">{day}</span>)}
                {days.map((day) => {
                  const hasEvents = occurrencesOnDay(occurrences, day).length > 0
                  const current = isSameDay(day, new Date())
                  const inMonth = isSameMonth(day, month)
                  const officialHoliday = inMonth ? holidayByDate.get(format(day, 'yyyy-MM-dd')) : undefined
                  return (
                    <button
                      key={day.toISOString()}
                      type="button"
                      data-testid={officialHoliday ? `official-holiday-${officialHoliday.date}` : undefined}
                      onClick={() => onOpenMonth(day)}
                      title={officialHoliday ? `${officialHoliday.name}${officialHoliday.kind === 'holiday' ? '放假' : '调休上班'}` : undefined}
                      className={`relative mx-auto flex size-6 items-center justify-center rounded-md text-[9px] transition hover:bg-indigo-50 ${
                        current ? 'bg-[#f16f5d] font-semibold text-white hover:bg-[#f16f5d]' : officialHoliday?.kind === 'holiday' ? 'bg-rose-50 font-semibold text-rose-600' : officialHoliday?.kind === 'workday' ? 'bg-amber-50 font-semibold text-amber-700' : inMonth ? 'text-slate-700' : 'text-slate-300'
                      }`}
                    >
                      {format(day, 'd')}
                      {officialHoliday && !current ? <span className={`absolute right-0 top-0 text-[6px] font-black ${officialHoliday.kind === 'holiday' ? 'text-rose-500' : 'text-amber-600'}`}>{officialHoliday.kind === 'holiday' ? '休' : '班'}</span> : null}
                      {hasEvents && !current ? <span className="absolute bottom-0.5 size-0.5 rounded-full bg-[#4f6ef7]" /> : null}
                    </button>
                  )
                })}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}
