import { Router } from 'express';
import { logger } from '../utils/logger';
import {
  createCalendarEvent,
  deleteCalendarEvent,
  getCalendarFilePath,
  readCalendarEvents,
  updateCalendarEvent,
} from '../services/calendar/store';
import { getOfficialHolidayPayload } from '../services/calendar/officialHolidays';

export function createCalendarRouter(filePath = getCalendarFilePath()): Router {
  const router = Router();

  router.get('/holidays', (_req, res) => {
    res.json({ success: true, data: getOfficialHolidayPayload(), error: null });
  });

  router.get('/events', async (_req, res) => {
    try {
      res.json({ success: true, data: await readCalendarEvents(filePath), error: null });
    } catch (error) {
      const message = (error as Error).message;
      logger.error(`Calendar Read Error: ${message}`, { module: 'Calendar' });
      res.status(500).json({ success: false, data: null, error: message });
    }
  });

  router.post('/events', async (req, res) => {
    try {
      const event = await createCalendarEvent(req.body, filePath);
      res.status(201).json({ success: true, data: event, error: null });
    } catch (error) {
      res.status(400).json({ success: false, data: null, error: (error as Error).message });
    }
  });

  router.put('/events/:id', async (req, res) => {
    try {
      const event = await updateCalendarEvent(req.params.id, req.body, filePath);
      if (!event) return res.status(404).json({ success: false, data: null, error: '日程不存在' });
      res.json({ success: true, data: event, error: null });
    } catch (error) {
      res.status(400).json({ success: false, data: null, error: (error as Error).message });
    }
  });

  router.delete('/events/:id', async (req, res) => {
    try {
      const deleted = await deleteCalendarEvent(req.params.id, filePath);
      if (!deleted) return res.status(404).json({ success: false, data: null, error: '日程不存在' });
      res.json({ success: true, data: null, error: null });
    } catch (error) {
      res.status(500).json({ success: false, data: null, error: (error as Error).message });
    }
  });

  return router;
}

export default createCalendarRouter();
