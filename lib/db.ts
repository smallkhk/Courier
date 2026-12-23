import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  credit_micros INTEGER NOT NULL DEFAULT 0,
  agent_id TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

-- Who the AI speaks as: the account owner.
CREATE TABLE IF NOT EXISTS profiles (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL DEFAULT '',
  nickname TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  about TEXT NOT NULL DEFAULT '',
  speaking_style TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);

-- People the owner calls.
CREATE TABLE IF NOT EXISTS callers (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  relationship TEXT NOT NULL DEFAULT '',
  about TEXT NOT NULL DEFAULT '',
  how_we_talk TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  timezone TEXT NOT NULL DEFAULT 'Africa/Lagos',
  language TEXT NOT NULL DEFAULT 'en',
  voice_id TEXT NOT NULL,
  opening TEXT NOT NULL DEFAULT 'wait',
  custom_opening TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  about_you TEXT NOT NULL DEFAULT '',
  dynamic TEXT NOT NULL DEFAULT '',
  caller_location TEXT NOT NULL DEFAULT '',
  caller_timezone TEXT NOT NULL DEFAULT 'Africa/Lagos',
  owner_location TEXT NOT NULL DEFAULT '',
  owner_timezone TEXT NOT NULL DEFAULT 'Africa/Lagos',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS callers_account ON callers(account_id);

-- One row per started call. conversation_id is filled in when ElevenLabs
-- reports the finished conversation; its uniqueness stops double billing.
CREATE TABLE IF NOT EXISTS calls (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  caller_id TEXT,
  topics TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  language TEXT NOT NULL DEFAULT 'en',
  status TEXT NOT NULL,
  conversation_id TEXT UNIQUE,
  duration_secs INTEGER NOT NULL DEFAULT 0,
  charged_micros INTEGER NOT NULL DEFAULT 0,
  transcript TEXT NOT NULL DEFAULT '[]',
  summary TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  ended_at INTEGER
);
CREATE INDEX IF NOT EXISTS calls_account ON calls(account_id, created_at);
CREATE INDEX IF NOT EXISTS calls_caller ON calls(account_id, caller_id, created_at);

-- Voices an account has saved from the ElevenLabs library or cloned.
CREATE TABLE IF NOT EXISTS voices (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  voice_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  preview_url TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (account_id, voice_id)
);

-- A request to top up: the customer must send exactly amount_micros USDT on
-- network to our address before expires_at.
CREATE TABLE IF NOT EXISTS deposits (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  network TEXT NOT NULL,
  amount_micros INTEGER NOT NULL,
  status TEXT NOT NULL,
  tx_hash TEXT,
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  credited_at INTEGER
);
CREATE INDEX IF NOT EXISTS deposits_pending ON deposits(network, status, amount_micros);
CREATE INDEX IF NOT EXISTS deposits_account ON deposits(account_id, created_at);

-- Every incoming USDT transfer we have used. A hash can be credited once.
CREATE TABLE IF NOT EXISTS chain_transfers (
  tx_hash TEXT PRIMARY KEY,
  network TEXT NOT NULL,
  deposit_id TEXT,
  amount_micros INTEGER NOT NULL,
  from_address TEXT NOT NULL,
  seen_at INTEGER NOT NULL
);

-- Ledger of every credit change.
CREATE TABLE IF NOT EXISTS usage_events (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  detail TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  amount_micros INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS usage_events_account ON usage_events(account_id, created_at);

-- Live voice changer sessions. Fast mode prepays time in blocks
-- (paid_until_ms); natural mode is billed per converted phrase.
CREATE TABLE IF NOT EXISTS changer_sessions (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  mode TEXT NOT NULL,
  voice_id TEXT NOT NULL,
  ticket_hash TEXT UNIQUE,
  ticket_expires INTEGER NOT NULL,
  started_at INTEGER,
  ended_at INTEGER,
  billed_ms INTEGER NOT NULL DEFAULT 0,
  charged_micros INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS changer_sessions_account ON changer_sessions(account_id, created_at);

-- Everything an admin does, for accountability.
CREATE TABLE IF NOT EXISTS admin_log (
  id TEXT PRIMARY KEY,
  admin_email TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  detail TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS admin_log_time ON admin_log(created_at);

-- Extra things the AI knows about the account owner: notes kept here, and
-- websites/files stored in the ElevenLabs knowledge base (el_doc_id).
CREATE TABLE IF NOT EXISTS knowledge (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  el_doc_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS knowledge_account ON knowledge(account_id);

CREATE TABLE IF NOT EXISTS kv (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

// Columns added after the first release. Each runs once on older databases.
const MIGRATIONS: { table: string; column: string; ddl: string }[] = [
  { table: "users", column: "is_admin", ddl: "ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0" },
  { table: "accounts", column: "blocked_at", ddl: "ALTER TABLE accounts ADD COLUMN blocked_at INTEGER" },
  { table: "changer_sessions", column: "started_ms", ddl: "ALTER TABLE changer_sessions ADD COLUMN started_ms INTEGER" },
  { table: "changer_sessions", column: "paid_until_ms", ddl: "ALTER TABLE changer_sessions ADD COLUMN paid_until_ms INTEGER" },
  { table: "changer_sessions", column: "last_active", ddl: "ALTER TABLE changer_sessions ADD COLUMN last_active INTEGER" },
  { table: "accounts", column: "block_reason", ddl: "ALTER TABLE accounts ADD COLUMN block_reason TEXT NOT NULL DEFAULT ''" },
  { table: "callers", column: "kind", ddl: "ALTER TABLE callers ADD COLUMN kind TEXT NOT NULL DEFAULT 'personal'" },
  { table: "callers", column: "company", ddl: "ALTER TABLE callers ADD COLUMN company TEXT NOT NULL DEFAULT ''" },
  { table: "callers", column: "project", ddl: "ALTER TABLE callers ADD COLUMN project TEXT NOT NULL DEFAULT ''" },
  { table: "callers", column: "budget", ddl: "ALTER TABLE callers ADD COLUMN budget TEXT NOT NULL DEFAULT ''" },
  { table: "callers", column: "stage", ddl: "ALTER TABLE callers ADD COLUMN stage TEXT NOT NULL DEFAULT ''" },
  { table: "profiles", column: "voice_speed", ddl: "ALTER TABLE profiles ADD COLUMN voice_speed REAL NOT NULL DEFAULT 1" },
  { table: "profiles", column: "voice_stability", ddl: "ALTER TABLE profiles ADD COLUMN voice_stability REAL NOT NULL DEFAULT 0.5" },
  { table: "profiles", column: "voice_similarity", ddl: "ALTER TABLE profiles ADD COLUMN voice_similarity REAL NOT NULL DEFAULT 0.8" },
  { table: "profiles", column: "turn_eagerness", ddl: "ALTER TABLE profiles ADD COLUMN turn_eagerness TEXT NOT NULL DEFAULT 'normal'" },
  { table: "profiles", column: "turn_timeout", ddl: "ALTER TABLE profiles ADD COLUMN turn_timeout INTEGER NOT NULL DEFAULT 7" },
  { table: "profiles", column: "auto_hangup", ddl: "ALTER TABLE profiles ADD COLUMN auto_hangup INTEGER NOT NULL DEFAULT 1" },
  { table: "calls", column: "action_items", ddl: "ALTER TABLE calls ADD COLUMN action_items TEXT NOT NULL DEFAULT ''" },
  { table: "callers", column: "title", ddl: "ALTER TABLE callers ADD COLUMN title TEXT NOT NULL DEFAULT ''" },
  { table: "callers", column: "about_you", ddl: "ALTER TABLE callers ADD COLUMN about_you TEXT NOT NULL DEFAULT ''" },
  { table: "callers", column: "dynamic", ddl: "ALTER TABLE callers ADD COLUMN dynamic TEXT NOT NULL DEFAULT ''" },
  { table: "callers", column: "caller_location", ddl: "ALTER TABLE callers ADD COLUMN caller_location TEXT NOT NULL DEFAULT ''" },
  { table: "callers", column: "caller_timezone", ddl: "ALTER TABLE callers ADD COLUMN caller_timezone TEXT NOT NULL DEFAULT 'Africa/Lagos'" },
  { table: "callers", column: "owner_location", ddl: "ALTER TABLE callers ADD COLUMN owner_location TEXT NOT NULL DEFAULT ''" },
  { table: "callers", column: "owner_timezone", ddl: "ALTER TABLE callers ADD COLUMN owner_timezone TEXT NOT NULL DEFAULT 'Africa/Lagos'" },
  { table: "calls", column: "title", ddl: "ALTER TABLE calls ADD COLUMN title TEXT NOT NULL DEFAULT ''" },
  { table: "calls", column: "language", ddl: "ALTER TABLE calls ADD COLUMN language TEXT NOT NULL DEFAULT 'en'" },
];

function migrate(conn: DatabaseSync): void {
  for (const m of MIGRATIONS) {
    const columns = conn.prepare(`PRAGMA table_info(${m.table})`).all() as { name: string }[];
    if (columns.some((c) => c.name === m.column)) continue;
    try {
      conn.exec(m.ddl);
    } catch (error) {
      // Next can initialize the same fresh database from multiple workers.
      // Another worker may add this column after our PRAGMA check.
      const current = conn.prepare(`PRAGMA table_info(${m.table})`).all() as { name: string }[];
      if (!current.some((c) => c.name === m.column)) throw error;
    }
  }
}

const DATABASE_PATH = process.env.DATABASE_PATH || "./data/app.db";

let db: DatabaseSync | undefined;

export function getDb(): DatabaseSync {
  if (!db) {
    if (DATABASE_PATH !== ":memory:") {
      mkdirSync(dirname(DATABASE_PATH), { recursive: true });
    }
    db = new DatabaseSync(DATABASE_PATH);
    db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    db.exec(SCHEMA);
    migrate(db);
  }
  return db;
}

let depth = 0;

// Runs fn in a transaction. Nested calls join the outer transaction.
export function transaction<T>(fn: () => T): T {
  const conn = getDb();
  if (depth > 0) return fn();
  conn.exec("BEGIN IMMEDIATE");
  depth++;
  try {
    const result = fn();
    conn.exec("COMMIT");
    return result;
  } catch (err) {
    conn.exec("ROLLBACK");
    throw err;
  } finally {
    depth--;
  }
}

export function now(): number {
  return Math.floor(Date.now() / 1000);
}

export function kvGet(key: string): string | undefined {
  const row = getDb().prepare("SELECT value FROM kv WHERE key = ?").get(key) as { value: string } | undefined;
  return row?.value;
}

export function kvSet(key: string, value: string): void {
  getDb()
    .prepare("INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(key, value);
}
