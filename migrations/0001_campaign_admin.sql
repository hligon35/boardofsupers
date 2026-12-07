CREATE TABLE IF NOT EXISTS subscribers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  subscribed_at TEXT NOT NULL,
  consent_version TEXT NOT NULL DEFAULT 'campaign-updates-v1',
  source TEXT NOT NULL DEFAULT 'campaign-contact'
);
CREATE INDEX IF NOT EXISTS subscribers_date ON subscribers(subscribed_at DESC, id DESC);
CREATE TABLE IF NOT EXISTS page_views (
  day TEXT NOT NULL,
  path TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, path)
);
