// Free time for the shared availability page: working hours in APP_TIME_ZONE,
// minus everything on the calendar feeds, the tracker's own timed events, time
// blocked off by hand, and meetings already booked through the page.
import ical from 'node-ical';
import pool from './db.js';

export const APP_TIME_ZONE = process.env.APP_TIME_ZONE || 'America/Los_Angeles';

// Meeting lengths a recruiter can book, in minutes; start times fall on this step
export const BOOKING_DURATIONS = [15, 30, 45, 60];
export const SLOT_STEP = 15;

// Working hours offered, e.g. AVAILABILITY_HOURS=09:00-17:00, and weekdays
// (0 = Sunday), e.g. AVAILABILITY_DAYS=1,2,3,4,5
const parseHours = (s) => {
  const m = /^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/.exec(s ?? '');
  if (!m) return { start: 9 * 60, end: 17 * 60 };
  return { start: +m[1] * 60 + +m[2], end: +m[3] * 60 + +m[4] };
};
const HOURS = parseHours(process.env.AVAILABILITY_HOURS);
const DAYS = new Set(
  (process.env.AVAILABILITY_DAYS ?? '1,2,3,4,5').split(',').map((d) => Number(d.trim())),
);
// How far ahead the page shows, and how much notice a booking needs
const WEEKS_AHEAD = Number(process.env.AVAILABILITY_WEEKS) || 3;
const MIN_NOTICE_HOURS = Number(process.env.AVAILABILITY_MIN_NOTICE_HOURS ?? 12);

const feedUrls = () =>
  (process.env.CALENDAR_ICS_URLS ?? '')
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean)
    .map((u) => u.replace(/^webcal:\/\//i, 'https://'));

// --- Time zone arithmetic ---

const zoneParts = new Intl.DateTimeFormat('en-US', {
  timeZone: APP_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  weekday: 'short',
  hourCycle: 'h23',
});
const partsOf = (ms) =>
  Object.fromEntries(zoneParts.formatToParts(new Date(ms)).map(({ type, value }) => [type, value]));

// How far APP_TIME_ZONE's wall clock is ahead of UTC at an instant
const zoneOffset = (ms) => {
  const p = partsOf(ms);
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
};

// The instant (ms) when APP_TIME_ZONE's clock reads `date` at `minutes` past midnight
export const zonedToUtc = (date, minutes) => {
  const [y, m, d] = date.split('-').map(Number);
  const wall = Date.UTC(y, m - 1, d, 0, minutes);
  const guess = wall - zoneOffset(wall);
  // Second pass corrects guesses that land on the other side of a DST change
  return wall - zoneOffset(guess);
};

// 'YYYY-MM-DD' in APP_TIME_ZONE for an instant
const zonedDate = (ms) => {
  const p = partsOf(ms);
  return `${p.year}-${p.month}-${p.day}`;
};
const WEEKDAY = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const addDays = (date, n) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

// --- Busy time ---

const text = (v) => (v == null ? '' : typeof v === 'string' ? v : String(v.val ?? ''));
const pad = (n) => String(n).padStart(2, '0');
// node-ical builds all-day and floating (no time zone) times in the server's own
// zone; read them back that way and treat them as APP_TIME_ZONE wall times
const serverLocalDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const reinterpret = (d) => zonedToUtc(serverLocalDate(d), d.getHours() * 60 + d.getMinutes());

// Busy intervals from one event occurrence, or null if it doesn't block time.
// All-day events (birthdays, holidays, reminders) only block when explicitly
// marked busy; timed events block unless marked free.
const occurrenceBusy = (ev, start, end, allDay) => {
  if (text(ev.status).toUpperCase() === 'CANCELLED') return null;
  const transp = text(ev.transparency).toUpperCase();
  if (allDay) {
    if (transp !== 'OPAQUE') return null;
    const first = serverLocalDate(start);
    const last = end ? serverLocalDate(end) : addDays(first, 1);
    return { start: zonedToUtc(first, 0), end: zonedToUtc(last === first ? addDays(first, 1) : last, 0) };
  }
  if (transp === 'TRANSPARENT') return null;
  const floating = !ev.start?.tz;
  const s = floating ? reinterpret(start) : start.getTime();
  const e = end ? (floating ? reinterpret(end) : end.getTime()) : s + 60 * 60000;
  return e > s ? { start: s, end: e } : null;
};

const feedBusy = async (from, to) => {
  const busy = [];
  for (const url of feedUrls()) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Calendar feed returned ${res.status}`);
    const parsed = ical.sync.parseICS(await res.text());
    for (const ev of Object.values(parsed)) {
      if (ev.type !== 'VEVENT' || !ev.start || ev.recurrenceid) continue;
      const allDay = ev.datetype === 'date' || ev.start.dateOnly === true;
      if (ev.rrule) {
        // A day of slack on each side so all-day and floating times aren't clipped
        const instances = ical.expandRecurringEvent(ev, {
          from: new Date(from - 864e5),
          to: new Date(to + 864e5),
          expandOngoing: true,
        });
        for (const inst of instances) {
          const b = occurrenceBusy(inst.event, new Date(inst.start), inst.end && new Date(inst.end), inst.isFullDay);
          if (b) busy.push(b);
        }
      } else {
        const b = occurrenceBusy(ev, new Date(ev.start), ev.end && new Date(ev.end), allDay);
        if (b) busy.push(b);
      }
    }
  }
  return busy;
};

// Feeds are slow to fetch; reuse them briefly across requests
const FEED_TTL_MS = 2 * 60 * 1000;
let feedCache = null;
const cachedFeedBusy = async (from, to) => {
  if (feedCache && Date.now() - feedCache.at < FEED_TTL_MS && feedCache.to >= to) {
    return feedCache.busy;
  }
  // Fetch a little past `to` so the cache covers requests made a bit later
  const busy = await feedBusy(from - 864e5, to + 864e5);
  feedCache = { at: Date.now(), to: to + 864e5, busy };
  return busy;
};

// The tracker's own timed interview events (APP_TIME_ZONE wall times)
const applicationBusy = async () => {
  const { rows } = await pool.query('SELECT events FROM jobs.applications');
  const busy = [];
  for (const { events } of rows) {
    for (const e of events ?? []) {
      // Offers, rejections and withdrawals mark a date, not a meeting
      if (!e.time || ['offer', 'rejected', 'withdrawn'].includes(e.type)) continue;
      const [h, m] = e.time.split(':').map(Number);
      const start = zonedToUtc(e.date, h * 60 + m);
      busy.push({ start, end: start + (e.duration ?? 60) * 60000 });
    }
  }
  return busy;
};

// Time blocked off by hand from the week calendar
const blockBusy = async () => {
  const { rows } = await pool.query(
    `SELECT starts_at, ends_at FROM jobs.busy_blocks WHERE ends_at > now() - interval '1 day'`,
  );
  return rows.map((r) => ({ start: new Date(r.starts_at).getTime(), end: new Date(r.ends_at).getTime() }));
};

export const bookingBusy = async (db = pool) => {
  const { rows } = await db.query(
    `SELECT starts_at, duration FROM jobs.bookings
      WHERE cancelled_at IS NULL AND starts_at > now() - interval '1 day'`,
  );
  return rows.map((r) => {
    const start = new Date(r.starts_at).getTime();
    return { start, end: start + r.duration * 60000 };
  });
};

// --- Free time ---

// Working-hour windows from the earliest bookable moment through WEEKS_AHEAD
const workingWindows = (now) => {
  const earliest = now + MIN_NOTICE_HOURS * 3600e3;
  const windows = [];
  const today = zonedDate(now);
  for (let i = 0; i <= WEEKS_AHEAD * 7; i++) {
    const date = addDays(today, i);
    const noon = zonedToUtc(date, 12 * 60);
    if (!DAYS.has(WEEKDAY[partsOf(noon).weekday])) continue;
    const start = Math.max(zonedToUtc(date, HOURS.start), earliest);
    const end = zonedToUtc(date, HOURS.end);
    if (end > start) windows.push({ start, end });
  }
  return windows;
};

// Remove busy intervals from windows; starts are rounded up to the slot step
const subtract = (windows, busy) => {
  const sorted = [...busy].sort((a, b) => a.start - b.start);
  const free = [];
  for (const w of windows) {
    let cursor = w.start;
    for (const b of sorted) {
      if (b.end <= cursor || b.start >= w.end) continue;
      if (b.start > cursor) free.push({ start: cursor, end: b.start });
      cursor = Math.max(cursor, b.end);
    }
    if (cursor < w.end) free.push({ start: cursor, end: w.end });
  }
  const step = SLOT_STEP * 60000;
  return free
    .map((f) => ({ start: Math.ceil(f.start / step) * step, end: f.end }))
    .filter((f) => f.end - f.start >= BOOKING_DURATIONS[0] * 60000);
};

// Free intervals, as ms timestamps, from now through WEEKS_AHEAD. Pass
// `bookings` to use a fresh read of booked time (inside a booking transaction).
export const freeIntervals = async ({ bookings } = {}) => {
  const now = Date.now();
  const windows = workingWindows(now);
  if (windows.length === 0) return [];
  const from = windows[0].start;
  const to = windows[windows.length - 1].end;
  const [feed, apps, blocks, booked] = await Promise.all([
    cachedFeedBusy(from, to),
    applicationBusy(),
    blockBusy(),
    bookings ?? bookingBusy(),
  ]);
  return subtract(windows, [...feed, ...apps, ...blocks, ...booked]);
};

// Whether a meeting from `start` (ms) lasting `duration` minutes fits in free time
export const fitsFree = (free, start, duration) =>
  start % (SLOT_STEP * 60000) === 0 &&
  free.some((f) => start >= f.start && start + duration * 60000 <= f.end);

export const availabilitySettings = () => ({
  timeZone: APP_TIME_ZONE,
  durations: BOOKING_DURATIONS,
  slotStep: SLOT_STEP,
  hours: HOURS,
});
