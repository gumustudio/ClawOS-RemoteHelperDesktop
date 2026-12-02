export const CALENDAR_RECURRENCES = ['none', 'daily', 'weekly', 'monthly', 'yearly'] as const;

export type CalendarRecurrence = typeof CALENDAR_RECURRENCES[number];

export interface CalendarEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  calendarId: string;
  color: string;
  recurrence: CalendarRecurrence;
  location: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export type CalendarEventInput = Omit<CalendarEvent, 'id' | 'createdAt' | 'updatedAt'>;
