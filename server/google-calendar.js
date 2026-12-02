import pool from './db.js';
import { auth } from './auth.js';

// Creates and removes Google Calendar events for booked meetings, using the
// owner's Google sign-in. Each event gets a Google Meet link, and Google emails
// the invite (and any cancellation) to the person who booked.

const API = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

// A fresh access token for the owner's Google account, refreshed by Better Auth
// when it has expired. The stored "scope" column isn't checked: Better Auth
// doesn't update it on later sign-ins, so a missing Calendar grant shows up as
// a 403 from Google instead (logged by the caller, booking still saved).
const ownerAccessToken = async () => {
  const { rows } = await pool.query(
    `SELECT a.id, a."userId"
       FROM account a JOIN "user" u ON u.id = a."userId"
      WHERE a."providerId" = 'google'
      ORDER BY u."createdAt" LIMIT 1`,
  );
  const account = rows[0];
  if (!account) return null;
  const { accessToken } = await auth.api.getAccessToken({
    body: { accountId: account.id, userId: account.userId },
  });
  return accessToken ?? null;
};

const google = async (token, url, init = {}) => {
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...init.headers },
  });
  if (!res.ok && res.status !== 410) {
    throw new Error(`Google Calendar ${init.method ?? 'GET'} failed: ${res.status} ${await res.text()}`);
  }
  return res.status === 204 || res.status === 410 ? null : res.json();
};

// Returns { eventId, meetUrl }, or null when Calendar access isn't granted
export const createMeetEvent = async (booking, ownerName) => {
  const token = await ownerAccessToken();
  if (!token) return null;
  const start = new Date(booking.starts_at);
  const end = new Date(start.getTime() + booking.duration * 60000);
  const who = booking.company ? `${booking.name} (${booking.company})` : booking.name;
  const event = await google(token, `${API}?conferenceDataVersion=1&sendUpdates=all`, {
    method: 'POST',
    body: JSON.stringify({
      summary: ownerName ? `${who} / ${ownerName}` : who,
      description: booking.notes || undefined,
      start: { dateTime: start.toISOString() },
      end: { dateTime: end.toISOString() },
      attendees: [{ email: booking.email, displayName: booking.name }],
      conferenceData: {
        createRequest: { requestId: booking.id, conferenceSolutionKey: { type: 'hangoutsMeet' } },
      },
    }),
  });
  const meetUrl =
    event.hangoutLink ??
    event.conferenceData?.entryPoints?.find((p) => p.entryPointType === 'video')?.uri ??
    null;
  return { eventId: event.id, meetUrl };
};

// Deletes the event and emails the guest a cancellation
export const deleteEvent = async (eventId) => {
  const token = await ownerAccessToken();
  if (!token) return;
  await google(token, `${API}/${encodeURIComponent(eventId)}?sendUpdates=all`, { method: 'DELETE' });
};
