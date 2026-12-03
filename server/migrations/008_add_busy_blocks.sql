-- Time the owner blocks off by hand. It shows on the week calendar and is
-- removed from the shared availability page.
CREATE TABLE IF NOT EXISTS jobs.busy_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  title text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS busy_blocks_starts_at_idx ON jobs.busy_blocks (starts_at);
