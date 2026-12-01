-- Meetings recruiters book from the shared availability page. A booking blocks
-- its time on the page until it's cancelled.
CREATE TABLE IF NOT EXISTS jobs.bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  starts_at timestamptz NOT NULL,
  duration integer NOT NULL CHECK (duration BETWEEN 15 AND 60),
  name text NOT NULL,
  email text NOT NULL,
  company text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz
);

CREATE INDEX IF NOT EXISTS bookings_starts_at_idx ON jobs.bookings (starts_at);
