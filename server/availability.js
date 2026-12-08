// Busy time for the shared availability page: everything on the calendar feeds,
// the tracker's own timed events, time blocked off by hand, and booked meetings,
// merged into plain intervals so no event details reach the page.
import ical from 'node-ical';
import pool from './db.js';
import { EVENT_TIME_ZONE, homeTimeZone } from './settings.js';

// Working hours, e.g. AVAILABILITY_HOURS=09:00-17:00, and weekdays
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
// How many weeks after the current one the page shows
const WEEKS_AHEAD = Number(process.env.AVAILABILITY_WEEKS) || 3;

const feedUrls = () =>
  (process.env.CALENDAR_ICS_URLS ?? '')
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean)
    .map((u) => u.replace(/^webcal:\/\//i, 'https://'));

// --- Time zone arithmetic ---

// One formatter per zone, made on first use
const formatters = new Map();
const formatterFor = (zone) => {
  if (!formatters.has(zone)) {
    formatters.set(zone, new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
      weekday: 'short',
      hourCycle: 'h23',
    }));
  }
  return formatters.get(zone);
};
const partsOf = (ms, zone) =>
  Object.fromEntries(formatterFor(zone).formatToParts(new Date(ms)).map(({ type, value }) => [type, value]));

// How far `zone`'s wall clock is ahead of UTC at an instant
const zoneOffset = (ms, zone) => {
  const p = partsOf(ms, zone);
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
};

// The instant (ms) when `zone`'s clock reads `date` at `minutes` past midnight
export const zonedToUtc = (date, minutes, zone) => {
  const [y, m, d] = date.split('-').map(Number);
  const wall = Date.UTC(y, m - 1, d, 0, minutes);
  const guess = wall - zoneOffset(wall, zone);
  // Second pass corrects guesses that land on the other side of a DST change
  return wall - zoneOffset(guess, zone);
};

// 'YYYY-MM-DD' in `zone` for an instant
const zonedDate = (ms, zone) => {
  const p = partsOf(ms, zone);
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
// zone; read them back that way and treat them as wall times in the home zone
const serverLocalDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const reinterpret = (d, zone) => zonedToUtc(serverLocalDate(d), d.getHours() * 60 + d.getMinutes(), zone);

// Busy intervals from one event occurrence, or null if it doesn't block time.
// All-day events (birthdays, holidays, reminders) only block when explicitly
// marked busy; timed events block unless marked free.
const occurrenceBusy = (ev, start, end, allDay, zone) => {
  if (text(ev.status).toUpperCase() === 'CANCELLED') return null;
  const transp = text(ev.transparency).toUpperCase();
  if (allDay) {
    if (transp !== 'OPAQUE') return null;
    const first = serverLocalDate(start);
    const last = end ? serverLocalDate(end) : addDays(first, 1);
    return { start: zonedToUtc(first, 0, zone), end: zonedToUtc(last === first ? addDays(first, 1) : last, 0, zone) };
  }
  if (transp === 'TRANSPARENT') return null;
  const floating = !ev.start?.tz;
  const s = floating ? reinterpret(start, zone) : start.getTime();
  const e = end ? (floating ? reinterpret(end, zone) : end.getTime()) : s + 60 * 60000;
  return e > s ? { start: s, end: e } : null;
};

const feedBusy = async (from, to, zone) => {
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
          const b = occurrenceBusy(inst.event, new Date(inst.start), inst.end && new Date(inst.end), inst.isFullDay, zone);
          if (b) busy.push(b);
        }
      } else {
        const b = occurrenceBusy(ev, new Date(ev.start), ev.end && new Date(ev.end), allDay, zone);
        if (b) busy.push(b);
      }
    }
  }
  return busy;
};

// Feeds are slow to fetch; reuse them briefly across requests
const FEED_TTL_MS = 2 * 60 * 1000;
let feedCache = null;
const cachedFeedBusy = async (from, to, zone) => {
  if (feedCache && Date.now() - feedCache.at < FEED_TTL_MS && feedCache.to >= to && feedCache.zone === zone) {
    return feedCache.busy;
  }
  // Fetch a little past `to` so the cache covers requests made a bit later
  const busy = await feedBusy(from - 864e5, to + 864e5, zone);
  feedCache = { at: Date.now(), to: to + 864e5, zone, busy };
  return busy;
};

// The tracker's own timed interview events (wall times in EVENT_TIME_ZONE)
const applicationBusy = async () => {
  const { rows } = await pool.query('SELECT events FROM jobs.applications');
  const busy = [];
  for (const { events } of rows) {
    for (const e of events ?? []) {
      // Offers, rejections and withdrawals mark a date, not a meeting
      if (!e.time || ['offer', 'rejected', 'withdrawn'].includes(e.type)) continue;
      const [h, m] = e.time.split(':').map(Number);
      const start = zonedToUtc(e.date, h * 60 + m, EVENT_TIME_ZONE);
      busy.push({ start, end: start + (e.duration ?? 60) * 60000 });
    }
  }
  return busy;
};

// Time blocked off by hand from the week calendar
const blockBusy = async () => {
  const { rows } = await pool.query(
    `SELECT starts_at, ends_at FROM jobs.busy_blocks WHERE ends_at > now() - interval '8 days'`,
  );
  return rows.map((r) => ({ start: new Date(r.starts_at).getTime(), end: new Date(r.ends_at).getTime() }));
};

const bookingBusy = async () => {
  const { rows } = await pool.query(
    `SELECT starts_at, duration FROM jobs.bookings
      WHERE cancelled_at IS NULL AND starts_at > now() - interval '8 days'`,
  );
  return rows.map((r) => {
    const start = new Date(r.starts_at).getTime();
    return { start, end: start + r.duration * 60000 };
  });
};

// Sorted, non-overlapping intervals clipped to [from, to)
const merge = (intervals, from, to) => {
  const merged = [];
  for (const { start, end } of [...intervals].sort((a, b) => a.start - b.start)) {
    const s = Math.max(start, from);
    const e = Math.min(end, to);
    if (e <= s) continue;
    const last = merged[merged.length - 1];
    if (last && s <= last.end) last.end = Math.max(last.end, e);
    else merged.push({ start: s, end: e });
  }
  return merged;
};

// The range the page covers: Monday of the current week (in the home zone)
// through the end of the week WEEKS_AHEAD from now
export const pageRange = (zone, now = Date.now()) => {
  const today = zonedDate(now, zone);
  const weekday = WEEKDAY[partsOf(zonedToUtc(today, 12 * 60, zone), zone).weekday];
  const monday = addDays(today, -((weekday + 6) % 7));
  return {
    from: zonedToUtc(monday, 0, zone),
    to: zonedToUtc(addDays(monday, (WEEKS_AHEAD + 1) * 7), 0, zone),
  };
};

// Busy intervals, as ms timestamps, over the page's range in the home zone
export const busyIntervals = async (zone) => {
  const { from, to } = pageRange(zone);
  const [feed, apps, blocks, booked] = await Promise.all([
    cachedFeedBusy(from, to, zone),
    applicationBusy(),
    blockBusy(),
    bookingBusy(),
  ]);
  return { from, to, busy: merge([...feed, ...apps, ...blocks, ...booked], from, to) };
};

// What the shared page needs to draw working hours, in the home zone
export const availabilitySettings = (zone) => ({
  timeZone: zone,
  hours: HOURS,
  days: [...DAYS],
});
