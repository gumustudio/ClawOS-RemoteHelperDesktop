import { format, parseISO } from 'date-fns'
import { CalendarX2, Clock3, ExternalLink, Landmark, MapPin, Repeat2 } from 'lucide-react'
import type { CalendarOccurrence, OfficialHolidayDay, OfficialHolidaySource } from '../types'

interface AgendaViewProps {
  occurrences: CalendarOccurrence[]
  officialHolidays: OfficialHolidayDay[]
  officialSource?: OfficialHolidaySource
  onCreate: () => void
  onEdit: (occurrence: CalendarOccurrence) => void
}

interface AgendaGroup {
  date: Date
  occurrences: CalendarOccurrence[]
  officialHoliday?: OfficialHolidayDay
}

export default function AgendaView({ occurrences, officialHolidays, officialSource, onCreate, onEdit }: AgendaViewProps) {
  const groupsByDate = new Map<string, AgendaGroup>()
  for (const holiday of officialHolidays) {
    groupsByDate.set(holiday.date, { date: parseISO(holiday.date), occurrences: [], officialHoliday: holiday })
  }
  for (const occurrence of occurrences) {
    const key = format(occurrence.start, 'yyyy-MM-dd')
    const group = groupsByDate.get(key) ?? { date: occurrence.start, occurrences: [] }
    group.occurrences.push(occurrence)
    groupsByDate.set(key, group)
  }
  const groups = [...groupsByDate.values()].sort((left, right) => left.date.getTime() - right.date.getTime())

  if (groups.length === 0) {
    return (
      <div data-testid="calendar-agenda-view" className="flex h-full flex-col items-center justify-center bg-[#fbfcfe] px-6 text-center">
        <div className="flex size-14 items-center justify-center rounded-2xl bg-indigo-50 text-[#4f6ef7]"><CalendarX2 className="size-6" /></div>
        <h2 className="mt-4 text-base font-semibold text-slate-800">日程表还是空的</h2>
        <p className="mt-1 max-w-xs text-xs leading-5 text-slate-400">创建第一个日程，工作、生活和重要约定就能清晰排在一起。</p>
        <button type="button" onClick={onCreate} className="mt-4 h-9 rounded-lg bg-[#4f6ef7] px-4 text-xs font-semibold text-white shadow-sm hover:bg-[#405fe7]">新建日程</button>
      </div>
    )
  }

  return (
    <div data-testid="calendar-agenda-view" className="h-full overflow-y-auto bg-[#fbfcfe] px-4 py-5 [scrollbar-width:thin] sm:px-8">
      <div className="mx-auto flex max-w-3xl flex-col gap-6">
        {officialSource ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-100 bg-rose-50/70 px-4 py-3 text-xs text-rose-700">
            <span className="flex items-center gap-2 font-medium"><Landmark className="size-4" />法定节假日来自{officialSource.authority}正式通知</span>
            <a href={officialSource.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[11px] font-medium text-rose-500 hover:text-rose-700">
              {officialSource.documentNumber}<ExternalLink className="size-3" />
            </a>
          </div>
        ) : null}
        {groups.map((group) => (
          <section key={format(group.date, 'yyyy-MM-dd')} className="grid grid-cols-[70px_minmax(0,1fr)] gap-4 sm:grid-cols-[104px_minmax(0,1fr)]">
            <div className="pt-2 text-right">
              <div className="text-sm font-semibold text-slate-800">{format(group.date, 'M月d日')}</div>
              <div className="mt-0.5 text-[10px] text-slate-400">{format(group.date, 'EEEE')}</div>
            </div>
            <div className="flex flex-col gap-2 border-l border-slate-200 pl-4">
              {group.officialHoliday ? (
                <div
                  data-testid={`official-holiday-${group.officialHoliday.date}`}
                  className={`relative rounded-xl border px-4 py-3 ${group.officialHoliday.kind === 'holiday' ? 'border-rose-100 bg-rose-50/75' : 'border-amber-100 bg-amber-50/80'}`}
                >
                  <span className={`absolute inset-y-3 left-0 w-0.5 rounded-r ${group.officialHoliday.kind === 'holiday' ? 'bg-rose-400' : 'bg-amber-400'}`} />
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className={`flex size-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${group.officialHoliday.kind === 'holiday' ? 'bg-rose-100 text-rose-600' : 'bg-amber-100 text-amber-700'}`}>
                        {group.officialHoliday.kind === 'holiday' ? '休' : '班'}
                      </span>
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-semibold text-slate-800">{group.officialHoliday.name}</h3>
                        <p className={`mt-0.5 text-[10px] ${group.officialHoliday.kind === 'holiday' ? 'text-rose-500' : 'text-amber-600'}`}>
                          {group.officialHoliday.kind === 'holiday' ? '国家法定放假安排' : '法定节假日调休上班'}
                        </p>
                      </div>
                    </div>
                    <Landmark className={`size-4 shrink-0 ${group.officialHoliday.kind === 'holiday' ? 'text-rose-300' : 'text-amber-400'}`} />
                  </div>
                </div>
              ) : null}
              {group.occurrences.map((occurrence) => (
                <button
                  key={occurrence.key}
                  type="button"
                  onClick={() => onEdit(occurrence)}
                  className="group relative rounded-xl border border-slate-200 bg-white px-4 py-3 text-left shadow-[0_3px_12px_rgba(15,23,42,0.035)] transition hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-[0_8px_20px_rgba(15,23,42,0.06)]"
                >
                  <span className="absolute inset-y-3 left-0 w-0.5 rounded-r" style={{ backgroundColor: occurrence.event.color }} />
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-semibold text-slate-800 group-hover:text-slate-950">{occurrence.event.title}</h3>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-400">
                        <span className="flex items-center gap-1"><Clock3 className="size-3" />{occurrence.event.allDay ? '全天' : `${format(occurrence.start, 'HH:mm')}–${format(occurrence.end, 'HH:mm')}`}</span>
                        {occurrence.event.location ? <span className="flex items-center gap-1"><MapPin className="size-3" />{occurrence.event.location}</span> : null}
                        {occurrence.event.recurrence !== 'none' ? <span className="flex items-center gap-1"><Repeat2 className="size-3" />重复日程</span> : null}
                      </div>
                    </div>
                    <span className="mt-1 size-2 shrink-0 rounded-full" style={{ backgroundColor: occurrence.event.color }} />
                  </div>
                  {occurrence.event.notes ? <p className="mt-2 line-clamp-2 text-xs leading-5 text-slate-500">{occurrence.event.notes}</p> : null}
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}
