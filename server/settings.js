import pool from './db.js';

// Interview times are saved as clock times ("10:00") in this zone. It's fixed:
// changing it would move every saved interview, so the home zone below is a
// separate setting.
export const EVENT_TIME_ZONE = process.env.APP_TIME_ZONE || 'America/Los_Angeles';

export const isTimeZone = (zone) => {
  if (typeof zone !== 'string' || !zone) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};

// The owner's home zone: working hours on the shared page are in it. Falls back
// to APP_TIME_ZONE when unset, or when the settings table isn't there yet.
export const homeTimeZone = async () => {
  try {
    const { rows } = await pool.query('SELECT time_zone FROM jobs.settings WHERE id = 1');
    const zone = rows[0]?.time_zone;
    return isTimeZone(zone) ? zone : EVENT_TIME_ZONE;
  } catch (err) {
    if (err.code !== '42P01') throw err; // undefined_table: migration 009 not run
    return EVENT_TIME_ZONE;
  }
};

export const setHomeTimeZone = async (zone) => {
  await pool.query(
    `INSERT INTO jobs.settings (id, time_zone) VALUES (1, $1)
     ON CONFLICT (id) DO UPDATE SET time_zone = EXCLUDED.time_zone`,
    [zone],
  );
};
