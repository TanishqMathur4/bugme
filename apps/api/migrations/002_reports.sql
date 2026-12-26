CREATE TABLE reports (
  id text PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
  idempotency_key text NOT NULL,
  message text NOT NULL,
  context jsonb,
  -- pending: not on GitHub yet. open and closed follow the issue.
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'open', 'closed')),
  issue_number integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, idempotency_key)
);
CREATE INDEX reports_issue ON reports (issue_number);

-- One row per report still to be filed. The worker deletes it when the issue exists.
CREATE TABLE jobs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  report_id text NOT NULL UNIQUE REFERENCES reports ON DELETE CASCADE,
  attempts integer NOT NULL DEFAULT 0,
  run_at timestamptz NOT NULL DEFAULT now(),
  last_error text
);
CREATE INDEX jobs_run_at ON jobs (run_at);

CREATE TABLE webhook_deliveries (
  delivery_id text PRIMARY KEY,
  received_at timestamptz NOT NULL DEFAULT now()
);
