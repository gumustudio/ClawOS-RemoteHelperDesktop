export type CalendarView = 'month' | 'week' | 'day' | 'year' | 'agenda'
export type CalendarRecurrence = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly'

export interface CalendarEvent {
  id: string
  title: string
  start: string
  end: string
  allDay: boolean
  calendarId: string
  color: string
  recurrence: CalendarRecurrence
  location: string
  notes: string
  createdAt: string
  updatedAt: string
}

export type CalendarEventInput = Omit<CalendarEvent, 'id' | 'createdAt' | 'updatedAt'>

export interface CalendarOccurrence {
  key: string
  event: CalendarEvent
  start: Date
  end: Date
}

export interface CalendarDefinition {
  id: string
  name: string
  color: string
}

export type OfficialHolidayKind = 'holiday' | 'workday'

export interface OfficialHolidayDay {
  date: string
  name: string
  kind: OfficialHolidayKind
}

export interface OfficialHolidaySource {
  year: number
  authority: '国务院办公厅'
  documentNumber: string
  publishedAt: string
  title: string
  url: string
}

export interface OfficialHolidayPayload {
  years: OfficialHolidaySource[]
  days: OfficialHolidayDay[]
}

export const CALENDARS: CalendarDefinition[] = [
  { id: 'work', name: '工作', color: '#4f6ef7' },
  { id: 'personal', name: '个人', color: '#7c5ce7' },
  { id: 'life', name: '生活', color: '#2aa876' },
  { id: 'family', name: '家庭', color: '#ea8b2d' },
]
