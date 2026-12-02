import { withBasePath } from '../../lib/basePath'
import type { CalendarEvent, CalendarEventInput, OfficialHolidayPayload } from './types'

interface ApiResponse<T> {
  success: boolean
  data: T
  error?: string | null
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(withBasePath(url), {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json', ...init.headers } : init?.headers,
  })
  const body = await response.json() as ApiResponse<T>
  if (!response.ok || !body.success) {
    throw new Error(body.error || '日历请求失败')
  }
  return body.data
}

export const calendarApi = {
  list: () => request<CalendarEvent[]>('/api/system/calendar/events'),
  listOfficialHolidays: () => request<OfficialHolidayPayload>('/api/system/calendar/holidays'),
  create: (event: CalendarEventInput) => request<CalendarEvent>('/api/system/calendar/events', {
    method: 'POST',
    body: JSON.stringify(event),
  }),
  update: (id: string, event: CalendarEventInput) => request<CalendarEvent>(`/api/system/calendar/events/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(event),
  }),
  remove: (id: string) => request<null>(`/api/system/calendar/events/${encodeURIComponent(id)}`, { method: 'DELETE' }),
}
