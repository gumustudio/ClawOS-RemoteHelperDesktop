import test from 'node:test';
import assert from 'node:assert/strict';
import { getOfficialHolidayPayload, OFFICIAL_HOLIDAY_YEARS } from '../src/services/calendar/officialHolidays';

test('official holiday data covers published 2024-2026 State Council notices', () => {
  assert.deepEqual(OFFICIAL_HOLIDAY_YEARS.map((item) => item.year), [2024, 2025, 2026]);
  assert.ok(OFFICIAL_HOLIDAY_YEARS.every((item) => item.authority === '国务院办公厅'));
  assert.ok(OFFICIAL_HOLIDAY_YEARS.every((item) => item.url.startsWith('https://www.gov.cn/')));
});

test('2026 Spring Festival and shifted workdays match the official notice', () => {
  const days = getOfficialHolidayPayload().days;
  const springFestival = days.filter((day) => day.name === '春节' && day.date.startsWith('2026-'));
  assert.equal(springFestival.filter((day) => day.kind === 'holiday').length, 9);
  assert.deepEqual(
    springFestival.filter((day) => day.kind === 'workday').map((day) => day.date),
    ['2026-02-14', '2026-02-28'],
  );
});

test('2026 National Day shifted workdays are preserved as workdays', () => {
  const days = getOfficialHolidayPayload().days;
  const nationalDayWorkdays = days
    .filter((day) => day.name === '国庆节' && day.kind === 'workday' && day.date.startsWith('2026-'))
    .map((day) => day.date);
  assert.deepEqual(nationalDayWorkdays, ['2026-09-20', '2026-10-10']);
});
