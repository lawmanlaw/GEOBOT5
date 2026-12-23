-- GeoBots database (Cloudflare D1)
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, email TEXT UNIQUE, name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'member',
  plan TEXT NOT NULL DEFAULT 'motse', plan_until INTEGER, firm_id TEXT, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS users_firm ON users(firm_id);
CREATE TABLE IF NOT EXISTS passkeys (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  spki TEXT NOT NULL, alg INTEGER NOT NULL, counter INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS passkeys_user ON passkeys(user_id);
CREATE TABLE IF NOT EXISTS sessions (
  hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS codes (
  email TEXT PRIMARY KEY, hash TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS challenges (id TEXT PRIMARY KEY, kind TEXT NOT NULL, expires_at INTEGER NOT NULL);
-- A report belongs to an account or, for guests, to a random device code (stored hashed)
CREATE TABLE IF NOT EXISTS incidents (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id) ON DELETE CASCADE, device TEXT,
  type TEXT NOT NULL, reason TEXT, lat REAL NOT NULL, lng REAL NOT NULL, note TEXT NOT NULL DEFAULT '',
  happened_at INTEGER NOT NULL, created_at INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'live',
  confirms INTEGER NOT NULL DEFAULT 0, flags INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS incidents_live ON incidents(status, created_at);
CREATE INDEX IF NOT EXISTS incidents_user ON incidents(user_id);
CREATE INDEX IF NOT EXISTS incidents_device ON incidents(device);
CREATE TABLE IF NOT EXISTS votes (
  incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL,
  PRIMARY KEY (incident_id, user_id, kind));
CREATE TABLE IF NOT EXISTS contacts (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL, phone TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS contacts_user ON contacts(user_id);
CREATE TABLE IF NOT EXISTS alerts (
  id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  service TEXT NOT NULL, lat REAL, lng REAL, accuracy REAL,
  started_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, ended_at INTEGER, expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS alerts_user ON alerts(user_id);
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY, ref TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan TEXT NOT NULL, amount INTEGER NOT NULL, currency TEXT NOT NULL DEFAULT 'BWP', method TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting', created_at INTEGER NOT NULL, paid_at INTEGER);
CREATE UNIQUE INDEX IF NOT EXISTS orders_open ON orders(user_id) WHERE status = 'waiting';
-- Private security firms and their staff invites
CREATE TABLE IF NOT EXISTS firms (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS invites (
  hash TEXT PRIMARY KEY, firm_id TEXT NOT NULL REFERENCES firms(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL, used_at INTEGER);
-- details, medical, gate and face are AES-GCM encrypted by the Worker. The key is not in the database.
CREATE TABLE IF NOT EXISTS homes (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, firm_id TEXT REFERENCES firms(id),
  spot TEXT, details TEXT, medical TEXT, gate TEXT, face TEXT,
  consent_at INTEGER NOT NULL, medical_consent_at INTEGER, updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS homes_firm ON homes(firm_id);
CREATE TABLE IF NOT EXISTS alarms (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, firm_id TEXT NOT NULL REFERENCES firms(id),
  kind TEXT NOT NULL, test INTEGER NOT NULL DEFAULT 0, spot TEXT, status TEXT NOT NULL DEFAULT 'sent',
  responder_id TEXT, eta_at INTEGER, outcome TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, cancelled_at INTEGER, closed_at INTEGER);
CREATE INDEX IF NOT EXISTS alarms_firm ON alarms(firm_id, status, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS alarms_open ON alarms(user_id) WHERE status != 'closed' AND cancelled_at IS NULL;
-- Who opened a member's private details, and when. Shown to the member.
CREATE TABLE IF NOT EXISTS views (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, viewer TEXT NOT NULL, what TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS views_user ON views(user_id, at);
CREATE TABLE IF NOT EXISTS push (
  endpoint TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS push_user ON push(user_id);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS limits (key TEXT PRIMARY KEY, n INTEGER NOT NULL, reset_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS audit (
  id TEXT PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL, at INTEGER NOT NULL);
