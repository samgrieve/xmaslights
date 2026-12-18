import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS, openDb } from '../server/db.js';
import { peoplesChoice } from '../server/logic.js';

test('upgrading keeps Golden Baubles given before the ceremony existed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lights-db-'));
  const file = path.join(dir, 'lights.db');
  try {
    // Build a database as the first version of the app left it.
    const old = new DatabaseSync(file);
    old.exec(MIGRATIONS[0]);
    old.exec('PRAGMA user_version = 1');
    old.exec(`
      INSERT INTO users (id, name, secret_hash) VALUES (1, 'Dad', 'x'), (2, 'Ellie', 'x');
      INSERT INTO tours (id, year, name, status, categories, bingo_items)
        VALUES (1, 2025, 'Last Year', 'finished', '[]', '[]'), (2, 2026, 'This Year', 'active', '[]', '[]');
      INSERT INTO places (id, name) VALUES (1, 'Holly House'), (2, 'Frost Family');
      INSERT INTO stops (id, tour_id, place_id) VALUES (1, 1, 1), (2, 1, 2), (3, 2, 1);
      INSERT INTO ratings (stop_id, user_id, scores, overall, golden) VALUES
        (1, 1, '{}', 8, 1), (2, 1, '{}', 6, 0), (2, 2, '{}', 9, 1), (3, 2, '{}', 7, 1);
    `);
    old.close();

    const db = openDb(file);
    assert.equal(db.get('PRAGMA user_version').user_version, MIGRATIONS.length);
    assert.deepEqual(
      db.all('SELECT tour_id, user_id, stop_id FROM golden_baubles ORDER BY tour_id, user_id').map((r) => ({ ...r })),
      [
        { tour_id: 1, user_id: 1, stop_id: 1 },
        { tour_id: 1, user_id: 2, stop_id: 2 },
        { tour_id: 2, user_id: 2, stop_id: 3 },
      ],
    );
    assert.ok(!db.all('PRAGMA table_info(ratings)').some((c) => c.name === 'golden'), 'old column removed');
    const revealed = Object.fromEntries(db.all('SELECT id, baubles_revealed FROM tours').map((t) => [t.id, t.baubles_revealed]));
    assert.deepEqual(revealed, { 1: 1, 2: 0 }, 'finished tours are already revealed; the current one gets a ceremony');
    assert.ok(db.all('SELECT pin_required FROM users').every((u) => u.pin_required === 1), 'existing PINs stay switched on');
    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('People\'s Choice: level scores in a tie mean joint winners', () => {
  const db = openDb(':memory:');
  db.exec(`
    INSERT INTO users (id, name, secret_hash) VALUES (1, 'A', 'x'), (2, 'B', 'x'), (3, 'C', 'x'), (4, 'D', 'x');
    INSERT INTO tours (id, year, name, categories, bingo_items) VALUES (1, 2026, 'T', '[]', '[]');
    INSERT INTO places (id, name) VALUES (1, 'North'), (2, 'South'), (3, 'East');
    INSERT INTO stops (id, tour_id, place_id, revealed) VALUES (1, 1, 1, 1), (2, 1, 2, 1), (3, 1, 3, 1);
    INSERT INTO ratings (stop_id, user_id, scores, overall) VALUES
      (1, 1, '{}', 8), (1, 2, '{}', 7), (2, 1, '{}', 9), (2, 2, '{}', 6), (3, 1, '{}', 9), (3, 2, '{}', 9);
    INSERT INTO golden_baubles (tour_id, user_id, stop_id) VALUES (1, 1, 1), (1, 2, 2), (1, 3, 1), (1, 4, 2);
  `);
  let r = peoplesChoice(db, 1);
  assert.equal(r.tie.outcome, 'level', 'North and South both average 7.5');
  assert.deepEqual(r.winners.map((w) => w.name).sort(), ['North', 'South']);

  // East scored higher but has fewer baubles: scores only settle ties.
  db.run('UPDATE golden_baubles SET stop_id = 3 WHERE user_id = 4');
  r = peoplesChoice(db, 1);
  assert.equal(r.tie, null);
  assert.deepEqual(r.winners.map((w) => w.name), ['North']);
  db.close();
});
