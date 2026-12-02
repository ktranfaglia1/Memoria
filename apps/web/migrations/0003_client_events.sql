-- Problems reported automatically by browsers (stalled or failed uploads),
-- kept for diagnosis. Rows older than 90 days are pruned by the API.
CREATE TABLE client_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  photo_id TEXT,
  message TEXT NOT NULL,
  -- JSON: attempt, bytesSent, fileSize, contentType, online
  detail TEXT NOT NULL DEFAULT '{}',
  user_agent TEXT,
  occurred_at INTEGER NOT NULL,
  received_at INTEGER NOT NULL
);

CREATE INDEX client_events_received_at ON client_events (received_at);

UPDATE app_meta SET value = '3' WHERE key = 'schema_version';
