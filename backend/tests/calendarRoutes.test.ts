import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import express from 'express';
import request from 'supertest';
import { createCalendarRouter } from '../src/routes/calendar';

async function withCalendarApp(run: (app: express.Express) => Promise<void>) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'clawos-calendar-'));
  const app = express();
  app.use(express.json());
  app.use('/calendar', createCalendarRouter(path.join(directory, 'events.json')));
  try {
    await run(app);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}

const validEvent = {
  title: '项目复盘',
  start: '2026-08-31T06:00:00.000Z',
  end: '2026-08-31T07:00:00.000Z',
  allDay: false,
  calendarId: 'work',
  color: '#4f6ef7',
  recurrence: 'none',
  location: '会议室',
  notes: '',
};

test('calendar routes create, update, list and delete events', async () => {
  await withCalendarApp(async (app) => {
    const created = await request(app).post('/calendar/events').send(validEvent).expect(201);
    assert.equal(created.body.data.title, '项目复盘');
    const id = created.body.data.id as string;

    const listed = await request(app).get('/calendar/events').expect(200);
    assert.equal(listed.body.data.length, 1);

    const updated = await request(app)
      .put(`/calendar/events/${id}`)
      .send({ ...validEvent, title: '项目终审', recurrence: 'weekly' })
      .expect(200);
    assert.equal(updated.body.data.title, '项目终审');
    assert.equal(updated.body.data.recurrence, 'weekly');

    await request(app).delete(`/calendar/events/${id}`).expect(200);
    const empty = await request(app).get('/calendar/events').expect(200);
    assert.deepEqual(empty.body.data, []);
  });
});

test('calendar routes reject invalid time ranges', async () => {
  await withCalendarApp(async (app) => {
    const response = await request(app)
      .post('/calendar/events')
      .send({ ...validEvent, end: validEvent.start })
      .expect(400);
    assert.match(response.body.error, /结束时间/);
  });
});

test('calendar routes expose official holiday sources and shifted workdays', async () => {
  await withCalendarApp(async (app) => {
    const response = await request(app).get('/calendar/holidays').expect(200);
    assert.equal(response.body.data.years.at(-1).year, 2026);
    assert.ok(response.body.data.years.at(-1).url.startsWith('https://www.gov.cn/'));
    assert.ok(response.body.data.days.some((day: { date: string; kind: string }) => day.date === '2026-09-20' && day.kind === 'workday'));
  });
});
