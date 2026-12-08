import crypto from 'node:crypto';
import express from 'express';
import pool from '../db.js';
import { availabilitySettings, busyIntervals } from '../availability.js';
import { homeTimeZone } from '../settings.js';

// The shared page lives at /availability/<AVAILABILITY_SHARE_TOKEN>. Without a
// token set, the page is off. Changing the token revokes every link handed out.
const shareToken = () => process.env.AVAILABILITY_SHARE_TOKEN?.trim() || '';

const tokenMatches = (given) => {
  const expected = shareToken();
  if (!expected || typeof given !== 'string') return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

// Shown on the page as "<name>'s availability": AVAILABILITY_NAME, else the
// signed-in account's name
const ownerName = async () => {
  if (process.env.AVAILABILITY_NAME) return process.env.AVAILABILITY_NAME;
  const { rows } = await pool.query('SELECT name FROM "user" ORDER BY "createdAt" LIMIT 1');
  return rows[0]?.name ?? '';
};

const iso = ({ start, end }) => ({
  start: new Date(start).toISOString(),
  end: new Date(end).toISOString(),
});

// --- Public routes: no sign-in, only the share token ---
export const publicRouter = express.Router();

publicRouter.use('/availability/:token', (req, res, next) => {
  if (!tokenMatches(req.params.token)) return res.status(404).json({ error: 'This link is not valid' });
  // Never cache: free time changes as the calendar does
  res.set('Cache-Control', 'no-store');
  next();
});

// GET /api/public/availability/:token: busy time, without any event details
publicRouter.get('/availability/:token', async (req, res) => {
  try {
    const zone = await homeTimeZone();
    const [{ from, to, busy }, name] = await Promise.all([busyIntervals(zone), ownerName()]);
    res.json({
      name,
      ...availabilitySettings(zone),
      from: new Date(from).toISOString(),
      to: new Date(to).toISOString(),
      busy: busy.map(iso),
    });
  } catch (err) {
    console.error(err);
    res.status(502).json({ error: 'Could not load availability right now' });
  }
});

// --- Owner routes (mounted behind requireSession) ---
export const ownerRouter = express.Router();

// GET /api/availability/share: the shareable link's path, if the page is on
ownerRouter.get('/availability/share', (req, res) => {
  const token = shareToken();
  res.json({ enabled: !!token, path: token ? `/availability/${encodeURIComponent(token)}` : null });
});

// GET /api/bookings: upcoming and recent meetings booked through the page (the
// page no longer takes bookings; these are the ones made before)
ownerRouter.get('/bookings', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT * FROM jobs.bookings
        WHERE cancelled_at IS NULL AND starts_at > now() - interval '30 days'
        ORDER BY starts_at`,
    );
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database server error occurred' });
  }
});

// POST /api/bookings/:id/cancel: free the slot again. Any Google Calendar event
// made for the booking stays; delete it (and tell the guest) in Google Calendar.
ownerRouter.post('/bookings/:id/cancel', async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return res.status(404).json({ error: 'Booking not found' });
  try {
    const { rows } = await pool.query(
      `UPDATE jobs.bookings SET cancelled_at = now() WHERE id = $1 AND cancelled_at IS NULL
       RETURNING id`,
      [req.params.id],
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Booking not found' });
    res.json({ message: 'Booking cancelled' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database server error occurred' });
  }
});
