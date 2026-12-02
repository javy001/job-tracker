-- The Google Calendar event (with its Meet link) created for each booking
ALTER TABLE jobs.bookings
  ADD COLUMN IF NOT EXISTS google_event_id text,
  ADD COLUMN IF NOT EXISTS meet_url text;
