import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { randomUUID } from 'crypto';
import { CALENDAR_RECURRENCES, type CalendarEvent, type CalendarEventInput } from './types';

const EVENT_COLORS = /^#[0-9a-f]{6}$/i;
const writeQueues = new Map<string, Promise<void>>();

export function getCalendarFilePath(): string {
  const homeDir = process.env.HOME?.trim() || os.homedir();
  return path.join(homeDir, '.clawos', 'calendar-events.json');
}

function optionalText(value: unknown, maxLength: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function parseIsoDate(value: unknown, field: string): string {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) {
    throw new Error(`${field} 必须是有效日期`);
  }
  return new Date(value).toISOString();
}

export function normalizeCalendarEventInput(raw: unknown): CalendarEventInput {
  if (!raw || typeof raw !== 'object') {
    throw new Error('日程内容无效');
  }

  const value = raw as Record<string, unknown>;
  const title = optionalText(value.title, 120);
  if (!title) {
    throw new Error('标题不能为空');
  }

  const start = parseIsoDate(value.start, '开始时间');
  const end = parseIsoDate(value.end, '结束时间');
  if (Date.parse(end) <= Date.parse(start)) {
    throw new Error('结束时间必须晚于开始时间');
  }

  const recurrence = CALENDAR_RECURRENCES.includes(value.recurrence as never)
    ? value.recurrence as CalendarEventInput['recurrence']
    : 'none';
  const color = typeof value.color === 'string' && EVENT_COLORS.test(value.color) ? value.color : '#4f6ef7';

  return {
    title,
    start,
    end,
    allDay: value.allDay === true,
    calendarId: optionalText(value.calendarId, 40) || 'personal',
    color,
    recurrence,
    location: optionalText(value.location, 160),
    notes: optionalText(value.notes, 2000),
  };
}

function normalizeStoredEvent(raw: unknown): CalendarEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  if (typeof value.id !== 'string') return null;

  try {
    const input = normalizeCalendarEventInput(value);
    const now = new Date().toISOString();
    return {
      id: value.id,
      ...input,
      createdAt: typeof value.createdAt === 'string' ? value.createdAt : now,
      updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : now,
    };
  } catch {
    return null;
  }
}

export async function readCalendarEvents(filePath = getCalendarFilePath()): Promise<CalendarEvent[]> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeStoredEvent)
      .filter((event): event is CalendarEvent => event !== null)
      .sort((left, right) => Date.parse(left.start) - Date.parse(right.start));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

async function writeCalendarEvents(filePath: string, events: CalendarEvent[]): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const temporaryPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(temporaryPath, `${JSON.stringify(events, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  await fs.rename(temporaryPath, filePath);
}

async function updateCalendarEvents<T>(filePath: string, update: (events: CalendarEvent[]) => T | Promise<T>): Promise<T> {
  const previous = writeQueues.get(filePath) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => { release = resolve; });
  writeQueues.set(filePath, current);
  await previous;

  try {
    const events = await readCalendarEvents(filePath);
    const result = await update(events);
    await writeCalendarEvents(filePath, events);
    return result;
  } finally {
    if (writeQueues.get(filePath) === current) writeQueues.delete(filePath);
    release();
  }
}

export function createCalendarEvent(raw: unknown, filePath = getCalendarFilePath()): Promise<CalendarEvent> {
  return updateCalendarEvents(filePath, (events) => {
    const now = new Date().toISOString();
    const event: CalendarEvent = {
      id: randomUUID(),
      ...normalizeCalendarEventInput(raw),
      createdAt: now,
      updatedAt: now,
    };
    events.push(event);
    events.sort((left, right) => Date.parse(left.start) - Date.parse(right.start));
    return event;
  });
}

export function updateCalendarEvent(id: string, raw: unknown, filePath = getCalendarFilePath()): Promise<CalendarEvent | null> {
  return updateCalendarEvents(filePath, (events) => {
    const index = events.findIndex((event) => event.id === id);
    if (index < 0) return null;
    const next: CalendarEvent = {
      ...events[index],
      ...normalizeCalendarEventInput(raw),
      updatedAt: new Date().toISOString(),
    };
    events[index] = next;
    events.sort((left, right) => Date.parse(left.start) - Date.parse(right.start));
    return next;
  });
}

export function deleteCalendarEvent(id: string, filePath = getCalendarFilePath()): Promise<boolean> {
  return updateCalendarEvents(filePath, (events) => {
    const index = events.findIndex((event) => event.id === id);
    if (index < 0) return false;
    events.splice(index, 1);
    return true;
  });
}
