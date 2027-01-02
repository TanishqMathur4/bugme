-- What a secret key may do, such as reports:read. Public keys have none.
ALTER TABLE api_keys ADD COLUMN scopes text[] NOT NULL DEFAULT '{}';

-- Lists one project's reports, newest first.
CREATE INDEX reports_newest ON reports (project_id, created_at DESC, id DESC);
