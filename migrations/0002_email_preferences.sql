ALTER TABLE subscribers ADD COLUMN unsubscribed_at TEXT;
CREATE TABLE IF NOT EXISTS unsubscribe_tokens (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS unsubscribe_email ON unsubscribe_tokens(email);
CREATE TABLE IF NOT EXISTS contact_quotas (
  key TEXT PRIMARY KEY,
  used INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS contact_quotas_expiry ON contact_quotas(expires_at);
