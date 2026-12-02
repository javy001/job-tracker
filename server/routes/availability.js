import crypto from 'node:crypto';
import express from 'express';
import pool from '../db.js';
import {
  BOOKING_DURATIONS,
  availabilitySettings,
  bookingBusy,
  fitsFree,
  freeIntervals,
} from '../availability.js';
import { createMeetEvent, deleteEvent } from '../google-calendar.js';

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

// Shown on the page as "Book time with <name>": AVAILABILITY_NAME, else the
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

// GET /api/public/availability/:token: free time, without any event details
publicRouter.get('/availability/:token', async (req, res) => {
  try {
    const [free, name] = await Promise.all([freeIntervals(), ownerName()]);
    res.json({ name, ...availabilitySettings(), free: free.map(iso) });
  } catch (err) {
    console.error(err);
    res.status(502).json({ error: 'Could not load availability right now' });
  }
});

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// POST /api/public/availability/:token/bookings: book a meeting in free time
publicRouter.post('/availability/:token/bookings', async (req, res) => {
  const body = req.body ?? {};
  const start = Date.parse(body.start);
  const duration = Number(body.duration);
  const name = clean(body.name, 100);
  const email = clean(body.email, 200).toLowerCase();
  const company = clean(body.company, 100);
  const notes = clean(body.notes, 1000);

  if (!Number.isFinite(start) || !BOOKING_DURATIONS.includes(duration)) {
    return res.status(400).json({ error: 'Pick a time and a meeting length' });
  }
  if (!name || !EMAIL.test(email)) {
    return res.status(400).json({ error: 'Your name and a valid email are required' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // One booking at a time, so two people can't take the same slot
    await client.query("SELECT pg_advisory_xact_lock(hashtext('jobs.bookings'))");
    const free = await freeIntervals({ bookings: bookingBusy(client) });
    if (!fitsFree(free, start, duration)) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'That time was just taken. Please pick another.' });
    }
    const { rows } = await client.query(
      `INSERT INTO jobs.bookings (starts_at, duration, name, email, company, notes)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, starts_at, duration, name, email, company, notes`,
      [new Date(start), duration, name, email, company, notes],
    );
    await client.query('COMMIT');
    const booking = { ...rows[0], meet_url: null };
    // Calendar event + Meet link. The booking stands even if Google fails.
    try {
      const event = await createMeetEvent(booking, await ownerName());
      if (event) {
        booking.meet_url = event.meetUrl;
        await client.query(
          'UPDATE jobs.bookings SET google_event_id = $1, meet_url = $2 WHERE id = $3',
          [event.eventId, event.meetUrl, booking.id],
        );
      }
    } catch (err) {
      console.error('Could not create the Google Calendar event:', err);
    }
    const { id, starts_at, meet_url } = booking;
    res.status(201).json({ booking: { id, starts_at, duration, meet_url } });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error(err);
    res.status(500).json({ error: 'Could not book that time. Please try again.' });
  } finally {
    client.release();
  }
});

// --- Owner routes (mounted behind requireSession) ---
export const ownerRouter = express.Router();

// GET /api/availability/share: the shareable link's path, if the page is on
ownerRouter.get('/availability/share', (req, res) => {
  const token = shareToken();
  res.json({ enabled: !!token, path: token ? `/availability/${encodeURIComponent(token)}` : null });
});

// GET /api/bookings: upcoming and recent meetings booked through the page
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

// POST /api/bookings/:id/cancel: free the slot again
ownerRouter.post('/bookings/:id/cancel', async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return res.status(404).json({ error: 'Booking not found' });
  try {
    const { rows } = await pool.query(
      `UPDATE jobs.bookings SET cancelled_at = now() WHERE id = $1 AND cancelled_at IS NULL
       RETURNING google_event_id`,
      [req.params.id],
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Booking not found' });
    if (rows[0].google_event_id) {
      await deleteEvent(rows[0].google_event_id).catch((err) =>
        console.error('Could not delete the Google Calendar event:', err),
      );
    }
    res.json({ message: 'Booking cancelled' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database server error occurred' });
  }
});
