-- One row per sync agent run, reported by the agent when it finishes.
-- Rows older than 90 days are pruned by the API.
CREATE TABLE agent_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_id TEXT NOT NULL REFERENCES agent_tokens (id) ON DELETE CASCADE,
  started_at INTEGER NOT NULL,
  finished_at INTEGER NOT NULL,
  saved INTEGER NOT NULL,
  failed INTEGER NOT NULL,
  error TEXT,
  -- JSON array of { photoId, message }
  failures TEXT NOT NULL DEFAULT '[]',
  received_at INTEGER NOT NULL
);

CREATE INDEX agent_runs_received_at ON agent_runs (received_at);

UPDATE app_meta SET value = '4' WHERE key = 'schema_version';
