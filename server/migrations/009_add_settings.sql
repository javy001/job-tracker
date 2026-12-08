-- App-wide settings, one row. time_zone is the owner's home zone: their working
-- hours on the shared availability page are in it. Empty falls back to
-- APP_TIME_ZONE.
CREATE TABLE IF NOT EXISTS jobs.settings (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  time_zone text
);

INSERT INTO jobs.settings (id) VALUES (1) ON CONFLICT DO NOTHING;
