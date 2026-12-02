import test from 'node:test'
import assert from 'node:assert/strict'
import { expandCalendarEvents, viewRange } from './date'
import type { CalendarEvent } from './types'

const event: CalendarEvent = {
  id: 'weekly',
  title: '周会',
  start: '2026-08-03T02:00:00.000Z',
  end: '2026-08-03T03:00:00.000Z',
  allDay: false,
  calendarId: 'work',
  color: '#4f6ef7',
  recurrence: 'weekly',
  location: '',
  notes: '',
  createdAt: '2026-08-01T00:00:00.000Z',
  updatedAt: '2026-08-01T00:00:00.000Z',
}

test('month view range always starts Monday and ends Sunday', () => {
  const range = viewRange('month', new Date(2026, 7, 18))
  assert.equal(range.start.getDay(), 1)
  assert.equal(range.end.getDay(), 0)
  assert.equal(range.start.getDate(), 27)
  assert.equal(range.end.getDate(), 6)
})

test('recurring events expand into the requested range', () => {
  const result = expandCalendarEvents(
    [event],
    new Date('2026-08-01T00:00:00.000Z'),
    new Date('2026-08-31T23:59:59.999Z'),
  )
  assert.equal(result.length, 5)
  assert.equal(result[0].event.title, '周会')
})

test('hidden calendars are excluded from occurrences', () => {
  const result = expandCalendarEvents(
    [event],
    new Date('2026-08-01T00:00:00.000Z'),
    new Date('2026-08-31T23:59:59.999Z'),
    new Set(['personal']),
  )
  assert.deepEqual(result, [])
})
