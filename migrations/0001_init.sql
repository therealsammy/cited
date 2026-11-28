-- Trackers: one domain, a few questions, a set of engines.
CREATE TABLE trackers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  domain TEXT NOT NULL,
  brands TEXT NOT NULL DEFAULT '[]',   -- JSON array of names that count as a mention
  engines TEXT NOT NULL DEFAULT '[]',  -- JSON array of engine ids
  is_public INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tracker_id INTEGER NOT NULL REFERENCES trackers(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX questions_tracker ON questions(tracker_id);

-- One row per question, engine and UTC day. Errors are retried up to 3 times.
CREATE TABLE runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tracker_id INTEGER NOT NULL REFERENCES trackers(id) ON DELETE CASCADE,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  engine TEXT NOT NULL,
  day TEXT NOT NULL,                   -- YYYY-MM-DD, UTC
  status TEXT NOT NULL,                -- 'ok' | 'error'
  attempts INTEGER NOT NULL DEFAULT 1,
  mentioned INTEGER NOT NULL DEFAULT 0,
  cited INTEGER NOT NULL DEFAULT 0,
  position INTEGER,                    -- 1-based rank of the first source on the domain
  sources TEXT NOT NULL DEFAULT '[]',  -- JSON [{url,title,host}]
  excerpt TEXT NOT NULL DEFAULT '',
  error TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (question_id, engine, day)
);
CREATE INDEX runs_tracker_day ON runs(tracker_id, day);
