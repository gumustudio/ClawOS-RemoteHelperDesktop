import {
  addDays,
  addMonths,
  addWeeks,
  addYears,
  endOfDay,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isWithinInterval,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from 'date-fns'
import type { CalendarEvent, CalendarOccurrence, CalendarRecurrence, CalendarView } from './types'

export const WEEK_STARTS_ON = 1 as const

export function viewRange(view: CalendarView, anchor: Date): { start: Date; end: Date } {
  if (view === 'day') return { start: startOfDay(anchor), end: endOfDay(anchor) }
  if (view === 'week') {
    return {
      start: startOfWeek(anchor, { weekStartsOn: WEEK_STARTS_ON }),
      end: endOfWeek(anchor, { weekStartsOn: WEEK_STARTS_ON }),
    }
  }
  if (view === 'year') {
    return { start: new Date(anchor.getFullYear(), 0, 1), end: new Date(anchor.getFullYear(), 11, 31, 23, 59, 59, 999) }
  }
  if (view === 'agenda') {
    return { start: addMonths(startOfDay(anchor), -1), end: addYears(endOfDay(anchor), 1) }
  }
  return {
    start: startOfWeek(startOfMonth(anchor), { weekStartsOn: WEEK_STARTS_ON }),
    end: endOfWeek(endOfMonth(anchor), { weekStartsOn: WEEK_STARTS_ON }),
  }
}

function advance(date: Date, recurrence: CalendarRecurrence, amount: number): Date {
  if (recurrence === 'daily') return addDays(date, amount)
  if (recurrence === 'weekly') return addWeeks(date, amount)
  if (recurrence === 'monthly') return addMonths(date, amount)
  if (recurrence === 'yearly') return addYears(date, amount)
  return date
}

export function expandCalendarEvents(
  events: CalendarEvent[],
  rangeStart: Date,
  rangeEnd: Date,
  visibleCalendarIds?: ReadonlySet<string>,
): CalendarOccurrence[] {
  const occurrences: CalendarOccurrence[] = []

  for (const event of events) {
    if (visibleCalendarIds && !visibleCalendarIds.has(event.calendarId)) continue
    const originalStart = new Date(event.start)
    const originalEnd = new Date(event.end)
    if (!Number.isFinite(originalStart.getTime()) || !Number.isFinite(originalEnd.getTime())) continue
    const duration = originalEnd.getTime() - originalStart.getTime()

    if (event.recurrence === 'none') {
      if (originalStart <= rangeEnd && originalEnd > rangeStart) {
        occurrences.push({ key: event.id, event, start: originalStart, end: originalEnd })
      }
      continue
    }

    let current = originalStart
    let iteration = 0
    while (current <= rangeEnd && iteration < 5000) {
      const currentEnd = new Date(current.getTime() + duration)
      if (currentEnd > rangeStart) {
        occurrences.push({
          key: `${event.id}-${current.toISOString()}`,
          event,
          start: current,
          end: currentEnd,
        })
      }
      iteration += 1
      current = advance(originalStart, event.recurrence, iteration)
    }
  }

  return occurrences.sort((left, right) => left.start.getTime() - right.start.getTime())
}

export function occurrencesOnDay(occurrences: CalendarOccurrence[], day: Date): CalendarOccurrence[] {
  const dayStart = startOfDay(day)
  const dayEnd = endOfDay(day)
  return occurrences.filter((occurrence) => occurrence.start <= dayEnd && occurrence.end > dayStart)
}

export function formatEventTime(occurrence: CalendarOccurrence): string {
  if (occurrence.event.allDay) return '全天'
  return format(occurrence.start, 'HH:mm')
}

export function eventInputDates(day: Date, hour = 9): { start: Date; end: Date } {
  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, 0, 0, 0)
  return { start, end: new Date(start.getTime() + 60 * 60 * 1000) }
}

export function isOccurrenceActiveOnDay(occurrence: CalendarOccurrence, day: Date): boolean {
  return isSameDay(occurrence.start, day) || isWithinInterval(day, {
    start: startOfDay(occurrence.start),
    end: endOfDay(occurrence.end),
  })
}
