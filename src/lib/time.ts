import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';

dayjs.extend(utc);
dayjs.extend(timezone);

// Interview times are saved as clock times ("10:00") in this zone, whatever zone
// the browser is in. The server reports it (GET /api/settings); until then,
// assume the default. It never changes once saved data exists.
let eventTimeZone = 'America/Los_Angeles';
export const setEventTimeZone = (zone: string) => {
  eventTimeZone = zone;
};

// The zone this device is in right now
export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

// "Eastern Standard Time" for "America/New_York"
export const zoneName = (timeZone: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'long' })
    .formatToParts(new Date())
    .find((p) => p.type === 'timeZoneName')?.value ?? timeZone;

interface Slot {
  date: string; // YYYY-MM-DD
  time?: string | null; // HH:mm
}

// When a saved event starts, in this device's zone, or null without a time
export const eventStart = (slot: Slot) =>
  slot.time ? dayjs.tz(`${slot.date}T${slot.time}`, eventTimeZone).local() : null;

// A saved slot as the date and time this device shows. Untimed events keep their date.
export const toLocalSlot = <T extends Slot>(slot: T): T => {
  const start = eventStart(slot);
  return start ? { ...slot, date: start.format('YYYY-MM-DD'), time: start.format('HH:mm') } : slot;
};

// The reverse: a date and time typed on this device, as it's saved
export const toStoredSlot = <T extends Slot>(slot: T): T => {
  if (!slot.time) return slot;
  const stored = dayjs(`${slot.date}T${slot.time}`).tz(eventTimeZone);
  return { ...slot, date: stored.format('YYYY-MM-DD'), time: stored.format('HH:mm') };
};
