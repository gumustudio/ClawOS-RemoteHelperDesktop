import { useCallback, useEffect, useMemo, useState } from 'react'
import { addDays, addYears, eachDayOfInterval, format, startOfWeek } from 'date-fns'
import { CloudOff, LoaderCircle, Plus } from 'lucide-react'
import CalendarHeader from './CalendarHeader'
import EventDialog from './EventDialog'
import Sidebar from './Sidebar'
import AgendaView from './views/AgendaView'
import MonthView from './views/MonthView'
import TimeGridView from './views/TimeGridView'
import YearView from './views/YearView'
import { calendarApi } from './api'
import { eventInputDates, expandCalendarEvents, viewRange } from './date'
import { CALENDARS, type CalendarEvent, type CalendarEventInput, type CalendarOccurrence, type CalendarView, type OfficialHolidayPayload } from './types'

const EMPTY_OFFICIAL_HOLIDAYS: OfficialHolidayPayload = { years: [], days: [] }

interface CalendarAppProps {
  isActive?: boolean
}

interface DialogState {
  event: CalendarEvent | null
  start: Date
  end: Date
}

export default function CalendarApp({ isActive = true }: CalendarAppProps) {
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [view, setView] = useState<CalendarView>('month')
  const [anchor, setAnchor] = useState(() => new Date())
  const [search, setSearch] = useState('')
  const [visibleCalendars, setVisibleCalendars] = useState<Set<string>>(() => new Set(CALENDARS.map((calendar) => calendar.id)))
  const [officialHolidays, setOfficialHolidays] = useState<OfficialHolidayPayload>(EMPTY_OFFICIAL_HOLIDAYS)
  const [officialHolidaysVisible, setOfficialHolidaysVisible] = useState(true)
  const [dialog, setDialog] = useState<DialogState | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [holidayError, setHolidayError] = useState('')
  const [refreshToken, setRefreshToken] = useState(0)

  useEffect(() => {
    if (!isActive) return

    let cancelled = false
    const loadCalendar = async () => {
      const [eventsResult, holidaysResult] = await Promise.allSettled([
        calendarApi.list(),
        calendarApi.listOfficialHolidays(),
      ])
      if (cancelled) return

      if (eventsResult.status === 'fulfilled') {
        setEvents(eventsResult.value)
        setError('')
      } else {
        setError(eventsResult.reason instanceof Error ? eventsResult.reason.message : '日程读取失败')
      }
      if (holidaysResult.status === 'fulfilled') {
        setOfficialHolidays(holidaysResult.value)
        setHolidayError('')
      } else {
        setHolidayError(holidaysResult.reason instanceof Error ? holidaysResult.reason.message : '官方节假日读取失败')
      }
      setLoading(false)
    }

    void loadCalendar()
    return () => {
      cancelled = true
    }
  }, [isActive, refreshToken])

  const retryLoad = useCallback(() => {
    setLoading(true)
    setError('')
    setHolidayError('')
    setRefreshToken((current) => current + 1)
  }, [])

  const filteredEvents = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('zh-CN')
    if (!query) return events
    return events.filter((event) => `${event.title} ${event.location} ${event.notes}`.toLocaleLowerCase('zh-CN').includes(query))
  }, [events, search])

  const range = useMemo(() => viewRange(view, anchor), [anchor, view])
  const filteredOfficialHolidays = useMemo(() => {
    if (!officialHolidaysVisible) return []
    const query = search.trim().toLocaleLowerCase('zh-CN')
    const rangeStart = format(range.start, 'yyyy-MM-dd')
    const rangeEnd = format(range.end, 'yyyy-MM-dd')
    return officialHolidays.days.filter((day) => {
      if (day.date < rangeStart || day.date > rangeEnd) return false
      if (!query) return true
      const kindLabel = day.kind === 'holiday' ? '放假 休' : '调休上班 班'
      return `${day.name} ${kindLabel}`.toLocaleLowerCase('zh-CN').includes(query)
    })
  }, [officialHolidays.days, officialHolidaysVisible, range.end, range.start, search])
  const officialSource = officialHolidays.years.find((source) => source.year === anchor.getFullYear())
  const occurrences = useMemo(
    () => expandCalendarEvents(filteredEvents, range.start, range.end, visibleCalendars),
    [filteredEvents, range.end, range.start, visibleCalendars],
  )
  const upcoming = useMemo(() => {
    const now = new Date()
    return expandCalendarEvents(filteredEvents, now, addYears(now, 1), visibleCalendars).filter((occurrence) => occurrence.end >= now)
  }, [filteredEvents, visibleCalendars])

  const openCreate = useCallback((date = anchor) => {
    const hour = date.getHours() > 0 ? date.getHours() : 9
    const dates = eventInputDates(date, hour)
    setDialog({ event: null, ...dates })
  }, [anchor])

  const openEdit = useCallback((occurrence: CalendarOccurrence) => {
    setDialog({ event: occurrence.event, start: occurrence.start, end: occurrence.end })
  }, [])

  const saveEvent = useCallback(async (input: CalendarEventInput, id?: string) => {
    const saved = id ? await calendarApi.update(id, input) : await calendarApi.create(input)
    setEvents((current) => id
      ? current.map((event) => event.id === id ? saved : event)
      : [...current, saved])
    setAnchor(new Date(saved.start))
    setDialog(null)
  }, [])

  const deleteEvent = useCallback(async (id: string) => {
    await calendarApi.remove(id)
    setEvents((current) => current.filter((event) => event.id !== id))
    setDialog(null)
  }, [])

  const toggleCalendar = useCallback((id: string) => {
    setVisibleCalendars((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const handleOpenMonth = useCallback((date: Date) => {
    setAnchor(date)
    setView('month')
  }, [])

  const weekDays = useMemo(() => eachDayOfInterval({
    start: startOfWeek(anchor, { weekStartsOn: 1 }),
    end: addDays(startOfWeek(anchor, { weekStartsOn: 1 }), 6),
  }), [anchor])

  return (
    <div data-testid="calendar-app" className="relative flex h-full min-h-[420px] w-full overflow-hidden bg-[#fbfcfe] text-slate-800">
      <Sidebar
        anchor={anchor}
        search={search}
        upcoming={upcoming}
        visibleCalendars={visibleCalendars}
        officialHolidaysVisible={officialHolidaysVisible}
        officialSource={officialSource}
        onAnchorChange={setAnchor}
        onCreate={() => openCreate(new Date())}
        onSearchChange={setSearch}
        onToggleCalendar={toggleCalendar}
        onToggleOfficialHolidays={() => setOfficialHolidaysVisible((current) => !current)}
        onEditEvent={openEdit}
      />

      <main className="flex min-w-0 flex-1 flex-col">
        <CalendarHeader
          view={view}
          anchor={anchor}
          search={search}
          onAnchorChange={setAnchor}
          onSearchChange={setSearch}
          onViewChange={setView}
        />

        <div className="relative min-h-0 flex-1">
          {loading ? (
            <div className="flex h-full items-center justify-center bg-white text-xs text-slate-400">
              <LoaderCircle className="mr-2 size-4 animate-spin text-[#4f6ef7]" />读取日程…
            </div>
          ) : error ? (
            <div className="flex h-full flex-col items-center justify-center bg-white px-6 text-center">
              <div className="flex size-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-500"><CloudOff className="size-5" /></div>
              <h2 className="mt-3 text-sm font-semibold text-slate-800">暂时无法读取日历</h2>
              <p className="mt-1 max-w-sm text-xs leading-5 text-slate-400">{error}</p>
              <button type="button" onClick={retryLoad} className="mt-4 h-8 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50">重试</button>
            </div>
          ) : view === 'month' ? (
            <MonthView anchor={anchor} rangeStart={range.start} rangeEnd={range.end} occurrences={occurrences} officialHolidays={filteredOfficialHolidays} onCreate={openCreate} onEdit={openEdit} />
          ) : view === 'week' ? (
            <TimeGridView days={weekDays} occurrences={occurrences} officialHolidays={filteredOfficialHolidays} onCreate={openCreate} onEdit={openEdit} />
          ) : view === 'day' ? (
            <TimeGridView days={[anchor]} occurrences={occurrences} officialHolidays={filteredOfficialHolidays} onCreate={openCreate} onEdit={openEdit} />
          ) : view === 'year' ? (
            <YearView anchor={anchor} occurrences={occurrences} officialHolidays={filteredOfficialHolidays} onOpenMonth={handleOpenMonth} />
          ) : (
            <AgendaView occurrences={occurrences} officialHolidays={filteredOfficialHolidays} officialSource={officialSource} onCreate={() => openCreate(new Date())} onEdit={openEdit} />
          )}
        </div>
      </main>

      {holidayError ? (
        <div role="status" className="absolute bottom-4 left-1/2 z-30 -translate-x-1/2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-700 shadow-sm">
          官方节假日暂未加载：{holidayError}
        </div>
      ) : null}

      <button
        type="button"
        aria-label="新建日程"
        onClick={() => openCreate(new Date())}
        className="absolute bottom-4 right-4 flex size-11 items-center justify-center rounded-xl bg-[#4f6ef7] text-white shadow-[0_8px_24px_rgba(79,110,247,0.3)] transition hover:-translate-y-0.5 hover:bg-[#405fe7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 xl:hidden"
      >
        <Plus className="size-5" />
      </button>

      {dialog ? (
        <EventDialog
          key={dialog.event?.id ?? `${dialog.start.toISOString()}-new`}
          event={dialog.event}
          initialStart={dialog.start}
          initialEnd={dialog.end}
          onClose={() => setDialog(null)}
          onSave={saveEvent}
          onDelete={deleteEvent}
        />
      ) : null}
    </div>
  )
}
