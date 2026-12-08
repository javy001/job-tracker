import express from 'express';
import { EVENT_TIME_ZONE, homeTimeZone, isTimeZone, setHomeTimeZone } from '../settings.js';

const router = express.Router();

// GET /api/settings: the home zone, and the zone saved interview times are in
router.get('/settings', async (req, res) => {
  try {
    res.json({ timeZone: await homeTimeZone(), eventTimeZone: EVENT_TIME_ZONE });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database server error occurred' });
  }
});

// PUT /api/settings { timeZone }
router.put('/settings', async (req, res) => {
  const zone = req.body?.timeZone;
  if (!isTimeZone(zone)) return res.status(400).json({ error: 'Unknown time zone' });
  try {
    await setHomeTimeZone(zone);
    res.json({ timeZone: zone, eventTimeZone: EVENT_TIME_ZONE });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database server error occurred' });
  }
});

export default router;
