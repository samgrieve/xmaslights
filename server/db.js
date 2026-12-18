import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

// Each entry upgrades the schema by one version. Never edit a migration that
// has shipped: add a new one to the end instead.
export const MIGRATIONS = [
  `
  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    avatar TEXT NOT NULL DEFAULT '🎅',
    color TEXT NOT NULL DEFAULT '#e63946',
    secret_hash TEXT NOT NULL,
    is_admin INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT NOT NULL
  );

  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT
  );

  CREATE TABLE tours (
    id INTEGER PRIMARY KEY,
    year INTEGER NOT NULL,
    name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'planning',
    source_url TEXT,
    notes TEXT,
    geo_hint TEXT,
    categories TEXT NOT NULL,
    bingo_items TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE tour_participants (
    tour_id INTEGER NOT NULL REFERENCES tours(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (tour_id, user_id)
  );

  -- A place is a house or street that can appear on the tour in many years.
  CREATE TABLE places (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    address TEXT,
    address_key TEXT,
    lat REAL,
    lng REAL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX places_address_key ON places(address_key);

  -- A stop is one place on one year's tour.
  CREATE TABLE stops (
    id INTEGER PRIMARY KEY,
    tour_id INTEGER NOT NULL REFERENCES tours(id) ON DELETE CASCADE,
    place_id INTEGER NOT NULL REFERENCES places(id),
    position INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'todo',
    blurb TEXT,
    revealed INTEGER NOT NULL DEFAULT 0,
    arrived_at TEXT,
    UNIQUE (tour_id, place_id)
  );
  CREATE INDEX stops_tour ON stops(tour_id, position);

  CREATE TABLE ratings (
    stop_id INTEGER NOT NULL REFERENCES stops(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    scores TEXT NOT NULL,
    overall REAL NOT NULL,
    comment TEXT,
    golden INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (stop_id, user_id)
  );

  CREATE TABLE photos (
    id INTEGER PRIMARY KEY,
    tour_id INTEGER NOT NULL REFERENCES tours(id) ON DELETE CASCADE,
    stop_id INTEGER REFERENCES stops(id) ON DELETE SET NULL,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    filename TEXT NOT NULL,
    mime TEXT NOT NULL,
    caption TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE bingo_cards (
    tour_id INTEGER NOT NULL REFERENCES tours(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    cells TEXT NOT NULL,
    marked TEXT NOT NULL,
    lines INTEGER NOT NULL DEFAULT 0,
    blackout INTEGER NOT NULL DEFAULT 0,
    first_line_at TEXT,
    PRIMARY KEY (tour_id, user_id)
  );

  CREATE TABLE challenges (
    id INTEGER PRIMARY KEY,
    stop_id INTEGER NOT NULL REFERENCES stops(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    prompt TEXT NOT NULL,
    answer REAL,
    status TEXT NOT NULL DEFAULT 'open',
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE challenge_entries (
    challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    done INTEGER NOT NULL DEFAULT 0,
    guess REAL,
    PRIMARY KEY (challenge_id, user_id)
  );

  CREATE TABLE trivia_answers (
    tour_id INTEGER NOT NULL REFERENCES tours(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    question_id TEXT NOT NULL,
    choice TEXT,
    correct INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (tour_id, user_id, question_id)
  );

  CREATE TABLE spots (
    tour_id INTEGER NOT NULL REFERENCES tours(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    item TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (tour_id, user_id, item)
  );

  CREATE TABLE bonus_points (
    id INTEGER PRIMARY KEY,
    tour_id INTEGER NOT NULL REFERENCES tours(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    amount INTEGER NOT NULL,
    reason TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  `,
  // v2: Golden Baubles get their own table and a secret ceremony per tour.
  `
  CREATE TABLE golden_baubles (
    tour_id INTEGER NOT NULL REFERENCES tours(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    stop_id INTEGER NOT NULL REFERENCES stops(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (tour_id, user_id)
  );
  INSERT OR IGNORE INTO golden_baubles (tour_id, user_id, stop_id)
    SELECT s.tour_id, r.user_id, r.stop_id FROM ratings r JOIN stops s ON s.id = r.stop_id WHERE r.golden = 1;
  ALTER TABLE tours ADD COLUMN baubles_revealed INTEGER NOT NULL DEFAULT 0;
  UPDATE tours SET baubles_revealed = 1 WHERE status = 'finished';
  ALTER TABLE ratings DROP COLUMN golden;
  `,
  // v3: a child's PIN is optional, switched on per child by an admin. Children
  // who already have one keep needing it. Grown-ups always need a password.
  // An empty secret_hash means no PIN has been set.
  `
  ALTER TABLE users ADD COLUMN pin_required INTEGER NOT NULL DEFAULT 1;
  `,
];

function cleanParams(params) {
  return params.map((p) => {
    if (p === undefined) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p;
  });
}

export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  if (file !== ':memory:') raw.exec('PRAGMA journal_mode = WAL;');

  const cache = new Map();
  const prepare = (sql) => {
    let stmt = cache.get(sql);
    if (!stmt) {
      stmt = raw.prepare(sql);
      cache.set(sql, stmt);
    }
    return stmt;
  };

  let depth = 0;
  const db = {
    raw,
    get: (sql, params = []) => prepare(sql).get(...cleanParams(params)) ?? null,
    all: (sql, params = []) => prepare(sql).all(...cleanParams(params)),
    run: (sql, params = []) => prepare(sql).run(...cleanParams(params)),
    exec: (sql) => raw.exec(sql),
    // Runs fn inside a transaction (nested calls join the outer one).
    tx(fn) {
      if (depth > 0) return fn();
      depth++;
      raw.exec('BEGIN IMMEDIATE');
      try {
        const result = fn();
        raw.exec('COMMIT');
        return result;
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      } finally {
        depth--;
      }
    },
    getSetting(key, fallback = null) {
      const row = db.get('SELECT value FROM settings WHERE key = ?', [key]);
      return row ? row.value : fallback;
    },
    setSetting(key, value) {
      db.run(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        [key, value == null ? null : String(value)],
      );
    },
    close: () => raw.close(),
  };

  const { user_version: version } = db.get('PRAGMA user_version');
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.tx(() => {
      raw.exec(MIGRATIONS[v]);
      raw.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
  return db;
}
