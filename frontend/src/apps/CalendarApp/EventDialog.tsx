import { useEffect, useState } from 'react'
import { addDays, format, subDays } from 'date-fns'
import { CalendarDays, Clock3, MapPin, Repeat2, Trash2, X } from 'lucide-react'
import { CALENDARS, type CalendarEvent, type CalendarEventInput, type CalendarRecurrence } from './types'

const RECURRENCES: { value: CalendarRecurrence; label: string }[] = [
  { value: 'none', label: '不重复' },
  { value: 'daily', label: '每天' },
  { value: 'weekly', label: '每周' },
  { value: 'monthly', label: '每月' },
  { value: 'yearly', label: '每年' },
]

function dateValue(date: Date): string {
  return format(date, 'yyyy-MM-dd')
}

function timeValue(date: Date): string {
  return format(date, 'HH:mm')
}

function parseLocal(date: string, time: string): Date {
  return new Date(`${date}T${time}:00`)
}

interface EventDialogProps {
  event: CalendarEvent | null
  initialStart: Date
  initialEnd: Date
  onClose: () => void
  onDelete: (id: string) => Promise<void>
  onSave: (input: CalendarEventInput, id?: string) => Promise<void>
}

export default function EventDialog({ event, initialStart, initialEnd, onClose, onDelete, onSave }: EventDialogProps) {
  const eventStart = event ? new Date(event.start) : initialStart
  const eventEnd = event ? new Date(event.end) : initialEnd
  const initialAllDayEnd = event?.allDay ? subDays(eventEnd, 1) : eventEnd
  const initialCalendar = CALENDARS.find((calendar) => calendar.id === event?.calendarId) ?? CALENDARS[0]

  const [title, setTitle] = useState(event?.title ?? '')
  const [allDay, setAllDay] = useState(event?.allDay ?? false)
  const [startDate, setStartDate] = useState(dateValue(eventStart))
  const [startTime, setStartTime] = useState(timeValue(eventStart))
  const [endDate, setEndDate] = useState(dateValue(initialAllDayEnd))
  const [endTime, setEndTime] = useState(timeValue(eventEnd))
  const [recurrence, setRecurrence] = useState<CalendarRecurrence>(event?.recurrence ?? 'none')
  const [calendarId, setCalendarId] = useState(initialCalendar.id)
  const [location, setLocation] = useState(event?.location ?? '')
  const [notes, setNotes] = useState(event?.notes ?? '')
  const [saving, setSaving] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const handleKeyDown = (keyboardEvent: KeyboardEvent) => {
      if (keyboardEvent.key === 'Escape' && !saving) onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose, saving])

  const handleSubmit = async (formEvent: React.FormEvent) => {
    formEvent.preventDefault()
    const trimmedTitle = title.trim()
    if (!trimmedTitle) {
      setError('请填写日程标题')
      return
    }

    const start = allDay ? parseLocal(startDate, '00:00') : parseLocal(startDate, startTime)
    const end = allDay ? addDays(parseLocal(endDate, '00:00'), 1) : parseLocal(endDate, endTime)
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) {
      setError('结束时间必须晚于开始时间')
      return
    }

    const calendar = CALENDARS.find((item) => item.id === calendarId) ?? CALENDARS[0]
    setSaving(true)
    setError('')
    try {
      await onSave({
        title: trimmedTitle,
        start: start.toISOString(),
        end: end.toISOString(),
        allDay,
        calendarId: calendar.id,
        color: calendar.color,
        recurrence,
        location: location.trim(),
        notes: notes.trim(),
      }, event?.id)
    } catch (saveError) {
      setError((saveError as Error).message)
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!event) return
    setSaving(true)
    setError('')
    try {
      await onDelete(event.id)
    } catch (deleteError) {
      setError((deleteError as Error).message)
      setSaving(false)
    }
  }

  const labelClass = 'flex items-center gap-2 text-xs font-medium text-slate-600'
  const inputClass = 'h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none transition placeholder:text-slate-300 focus:border-indigo-300 focus:ring-2 focus:ring-indigo-100'

  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-900/20 px-4 py-5 backdrop-blur-[1px]" onMouseDown={(mouseEvent) => {
      if (mouseEvent.target === mouseEvent.currentTarget && !saving) onClose()
    }}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="calendar-dialog-title"
        data-testid="calendar-event-dialog"
        className="flex max-h-full w-full max-w-[560px] flex-col overflow-hidden rounded-2xl border border-white bg-white shadow-[0_24px_80px_rgba(15,23,42,0.24)]"
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div>
            <h2 id="calendar-dialog-title" className="text-lg font-semibold tracking-tight text-slate-900">{event ? '编辑日程' : '新建日程'}</h2>
            <p className="mt-0.5 text-[11px] text-slate-400">所有修改会保存到 ClawOS</p>
          </div>
          <button type="button" aria-label="关闭" disabled={saving} onClick={onClose} className="flex size-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40">
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="min-h-0 overflow-y-auto px-6 py-5 [scrollbar-width:thin]">
          <div className="flex flex-col gap-4">
            <label className="grid grid-cols-[76px_1fr] items-center gap-3">
              <span className={labelClass}>标题</span>
              <input autoFocus value={title} maxLength={120} onChange={(inputEvent) => setTitle(inputEvent.target.value)} placeholder="添加标题" className={inputClass} />
            </label>

            <div className="grid grid-cols-[76px_1fr] items-center gap-3">
              <span className={labelClass}>全天</span>
              <button
                type="button"
                role="switch"
                aria-checked={allDay}
                onClick={() => setAllDay((current) => !current)}
                className={`relative h-5 w-9 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${allDay ? 'bg-[#4f6ef7]' : 'bg-slate-200'}`}
              >
                <span className={`absolute top-0.5 size-4 rounded-full bg-white shadow-sm transition-transform ${allDay ? 'translate-x-[18px]' : 'translate-x-0.5'}`} />
              </button>
            </div>

            <div className="grid grid-cols-[76px_1fr] items-center gap-3">
              <span className={labelClass}><CalendarDays className="size-3.5 text-slate-400" />开始</span>
              <div className="grid grid-cols-[minmax(0,1fr)_104px] gap-2">
                <input type="date" value={startDate} onChange={(inputEvent) => setStartDate(inputEvent.target.value)} className={inputClass} />
                {allDay ? <div /> : <input type="time" value={startTime} onChange={(inputEvent) => setStartTime(inputEvent.target.value)} className={inputClass} />}
              </div>
            </div>

            <div className="grid grid-cols-[76px_1fr] items-center gap-3">
              <span className={labelClass}><Clock3 className="size-3.5 text-slate-400" />结束</span>
              <div className="grid grid-cols-[minmax(0,1fr)_104px] gap-2">
                <input type="date" value={endDate} min={startDate} onChange={(inputEvent) => setEndDate(inputEvent.target.value)} className={inputClass} />
                {allDay ? <div /> : <input type="time" value={endTime} onChange={(inputEvent) => setEndTime(inputEvent.target.value)} className={inputClass} />}
              </div>
            </div>

            <label className="grid grid-cols-[76px_1fr] items-center gap-3">
              <span className={labelClass}><Repeat2 className="size-3.5 text-slate-400" />重复</span>
              <select value={recurrence} onChange={(selectEvent) => setRecurrence(selectEvent.target.value as CalendarRecurrence)} className={inputClass}>
                {RECURRENCES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>

            <label className="grid grid-cols-[76px_1fr] items-center gap-3">
              <span className={labelClass}>日历</span>
              <select value={calendarId} onChange={(selectEvent) => setCalendarId(selectEvent.target.value)} className={inputClass}>
                {CALENDARS.map((calendar) => <option key={calendar.id} value={calendar.id}>{calendar.name}</option>)}
              </select>
            </label>

            <label className="grid grid-cols-[76px_1fr] items-center gap-3">
              <span className={labelClass}><MapPin className="size-3.5 text-slate-400" />地点</span>
              <input value={location} maxLength={160} onChange={(inputEvent) => setLocation(inputEvent.target.value)} placeholder="添加地点" className={inputClass} />
            </label>

            <label className="grid grid-cols-[76px_1fr] items-start gap-3">
              <span className={`${labelClass} pt-2`}>备注</span>
              <textarea value={notes} maxLength={2000} onChange={(inputEvent) => setNotes(inputEvent.target.value)} placeholder="添加备注" rows={3} className="w-full resize-none rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm leading-5 text-slate-800 outline-none transition placeholder:text-slate-300 focus:border-indigo-300 focus:ring-2 focus:ring-indigo-100" />
            </label>
          </div>

          {error ? <p role="alert" className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-600">{error}</p> : null}

          <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4">
            <div>
              {event ? (
                confirmingDelete ? (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-rose-600">确定删除？</span>
                    <button type="button" disabled={saving} onClick={() => void handleDelete()} className="h-8 rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50">删除</button>
                    <button type="button" disabled={saving} onClick={() => setConfirmingDelete(false)} className="h-8 px-2 text-xs text-slate-500 hover:text-slate-800">保留</button>
                  </div>
                ) : (
                  <button type="button" disabled={saving} onClick={() => setConfirmingDelete(true)} className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50">
                    <Trash2 className="size-3.5" />删除
                  </button>
                )
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <button type="button" disabled={saving} onClick={onClose} className="h-9 rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50">取消</button>
              <button type="submit" disabled={saving} className="h-9 min-w-[72px] rounded-lg bg-[#4f6ef7] px-4 text-xs font-semibold text-white shadow-sm transition hover:bg-[#405fe7] disabled:cursor-wait disabled:opacity-60">{saving ? '保存中…' : '保存'}</button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}
