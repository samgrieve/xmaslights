import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { POINTS } from '../server/content/defaults.js';
import { TRIVIA } from '../server/content/trivia.js';

let server;
let base;
let tmp;

class Client {
  constructor() {
    this.cookie = '';
  }
  async req(method, url, body, headers = {}) {
    const isRaw = Buffer.isBuffer(body);
    const res = await fetch(`${base}/api${url}`, {
      method,
      headers: {
        ...(body !== undefined && !isRaw ? { 'content-type': 'application/json' } : {}),
        ...(this.cookie ? { cookie: this.cookie } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : isRaw ? body : JSON.stringify(body),
    });
    for (const c of res.headers.getSetCookie()) {
      const [kv] = c.split(';');
      this.cookie = kv.endsWith('=') ? '' : kv;
    }
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : await res.arrayBuffer();
    return { status: res.status, data, headers: res.headers };
  }
  get(url) {
    return this.req('GET', url);
  }
  post(url, body = {}) {
    return this.req('POST', url, body);
  }
  put(url, body = {}) {
    return this.req('PUT', url, body);
  }
  del(url, body) {
    return this.req('DELETE', url, body);
  }
}

const ok = (r, status = 200) => {
  assert.equal(r.status, status, JSON.stringify(r.data));
  return r.data;
};

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lights-test-'));
  const db = openDb(':memory:');
  const app = createApp({ db, uploadsDir: path.join(tmp, 'uploads') });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const dad = new Client();
const ellie = new Client();
const sam = new Client();
const ids = {};

describe('first run and people', () => {
  test('setup creates the first admin once', async () => {
    const anon = new Client();
    assert.equal(ok(await anon.get('/bootstrap')).needsSetup, true);
    assert.equal((await dad.post('/setup', { name: 'Dad', password: 'short' })).status, 400);
    const { user } = ok(await dad.post('/setup', { name: 'Dad', password: 'reindeer1', appName: 'Test Tour' }), 201);
    ids.dad = user.id;
    assert.equal(user.is_admin, true);
    assert.equal((await anon.post('/setup', { name: 'Imposter', password: 'reindeer1' })).status, 409);
    assert.equal(ok(await anon.get('/bootstrap')).appName, 'Test Tour');
  });

  test('admins add people; PINs must be digits', async () => {
    assert.equal((await dad.post('/users', { name: 'Ellie', secret: 'abcd', pin_required: true })).status, 400);
    assert.equal((await dad.post('/users', { name: 'Ellie', pin_required: true })).status, 400, 'PIN switched on needs a PIN');
    ids.ellie = ok(await dad.post('/users', { name: 'Ellie', secret: '1234', pin_required: true, avatar: '🦄' }), 201).user.id;
    ids.sam = ok(await dad.post('/users', { name: 'Sam', secret: '4321', pin_required: true }), 201).user.id;
  });

  test('kids log in with a PIN and cannot manage people', async () => {
    assert.equal((await ellie.post('/login', { userId: ids.ellie, secret: '0000' })).status, 401);
    ok(await ellie.post('/login', { userId: ids.ellie, secret: '1234' }));
    ok(await sam.post('/login', { userId: ids.sam, secret: '4321' }));
    assert.equal((await ellie.post('/users', { name: 'Hacker', secret: '1111' })).status, 403);
    assert.equal(ok(await ellie.get('/me')).user.name, 'Ellie');
  });

  test('too many wrong PINs locks that player out for a while', async () => {
    const guesser = new Client();
    for (let i = 0; i < 6; i++) await guesser.post('/login', { userId: ids.sam, secret: '9999' });
    const r = await guesser.post('/login', { userId: ids.sam, secret: '4321' });
    assert.equal(r.status, 429);
  });

  test('there is always at least one admin', async () => {
    assert.equal((await dad.put(`/users/${ids.dad}`, { is_admin: false })).status, 400);
    assert.equal((await dad.put(`/users/${ids.ellie}`, { is_admin: true })).status, 400, 'promotion needs a password');
  });

  test('cross-site writes are blocked', async () => {
    const r = await dad.req('POST', '/users', { name: 'X', secret: '1234' }, { origin: 'https://evil.example' });
    assert.equal(r.status, 403);
  });
});

describe('tours and stops', () => {
  test('creating a tour adds everyone and makes it current', async () => {
    const { tour } = ok(await dad.post('/tours', { year: 2025, name: 'Last Year' }), 201);
    ids.tour2025 = tour.id;
    assert.equal(tour.participants, 3);
    assert.equal(ok(await dad.get('/bootstrap')).activeTourId, tour.id);
  });

  test('importing a list, then recognising houses in a later year', async () => {
    const r = ok(
      await dad.post(`/tours/${ids.tour2025}/stops/import`, {
        rows: [
          { name: 'Holly House', address: '12 Holly Street', blurb: 'Music show' },
          { name: 'Frost Family', address: '8 Snowy Lane' },
        ],
      }),
    );
    assert.deepEqual(r, { added: 2, matched: 0, duplicates: 0 });

    const { tour } = ok(await dad.post('/tours', { year: 2026 }), 201);
    ids.tour = tour.id;
    ok(await dad.post(`/tours/${tour.id}/activate`));
    const r2 = ok(
      await dad.post(`/tours/${tour.id}/stops/import`, {
        rows: [
          { name: 'Holly House', address: '12 holly st.' },
          { name: 'Elf Road', address: '3 Elf Road' },
          { name: 'Elf Road again', address: '3 Elf Rd' },
        ],
      }),
    );
    assert.deepEqual(r2, { added: 1, matched: 1, duplicates: 1 });
    const { stops } = ok(await dad.get(`/tours/${tour.id}/stops`));
    assert.equal(stops.length, 2);
    ids.holly = stops[0].id;
    ids.elf = stops[1].id;
    assert.equal(stops[0].past_visits, 1);
  });

  test('copying stops from another year skips ones already there', async () => {
    const r = ok(await dad.post(`/tours/${ids.tour}/stops/copy`, { fromTourId: ids.tour2025 }));
    assert.equal(r.added, 1);
    ids.frost = ok(await dad.get(`/tours/${ids.tour}/stops`)).stops[2].id;
  });

  test('only admins edit stops', async () => {
    assert.equal((await ellie.put(`/stops/${ids.holly}`, { name: 'Mine now' })).status, 403);
    ok(await dad.put(`/stops/${ids.holly}`, { lat: 40.1, lng: -75.2 }));
  });
});

describe('scoring', () => {
  const scores = (n) => ({ sparkle: n, creativity: n, wow: n, festive: n });

  test('scores are secret until revealed', async () => {
    ok(await ellie.put(`/stops/${ids.holly}/rating`, { scores: scores(9), comment: 'Wow' }));
    let d = ok(await sam.get(`/stops/${ids.holly}`));
    assert.deepEqual(d.voted, [ids.ellie]);
    assert.equal(d.ratings.length, 0, "Sam can't see Ellie's score");
    assert.equal(d.summary, null);
    assert.equal(d.stop.status, 'visited', 'scoring marks the stop visited');

    const board = ok(await sam.get(`/tours/${ids.tour}/leaderboard`));
    assert.equal(board.displays.length, 0, 'unrevealed scores stay off the leaderboard');

    ok(await sam.put(`/stops/${ids.holly}/rating`, { scores: scores(5) }));
    d = ok(await dad.get(`/stops/${ids.holly}`));
    assert.equal(d.allVoted, false);
    ok(await dad.put(`/stops/${ids.holly}/rating`, { scores: { sparkle: 8, creativity: 7, wow: 8, festive: 9 } }));
    d = ok(await dad.get(`/stops/${ids.holly}`));
    assert.equal(d.allVoted, true);

    ok(await sam.post(`/stops/${ids.holly}/reveal`));
    d = ok(await sam.get(`/stops/${ids.holly}`));
    assert.equal(d.ratings.length, 3);
    assert.equal(d.summary.avg, 7.33);
    assert.equal(d.summary.golden, 0, 'no Golden Baubles until the ceremony');
  });

  test('every category needs a 1–10 score', async () => {
    const r = await ellie.put(`/stops/${ids.elf}/rating`, { scores: { sparkle: 11, creativity: 5, wow: 5, festive: 5 } });
    assert.equal(r.status, 400);
    const r2 = await ellie.put(`/stops/${ids.elf}/rating`, { scores: { sparkle: 5 } });
    assert.equal(r2.status, 400);
  });

  test('scoring the next house', async () => {
    ok(await ellie.put(`/stops/${ids.elf}/rating`, { scores: scores(7) }));
  });

  test('grown-ups can pass the phone; kids cannot', async () => {
    assert.equal((await ellie.put(`/stops/${ids.elf}/rating`, { scores: scores(1), as: ids.sam })).status, 403);
    ok(await dad.put(`/stops/${ids.elf}/rating`, { scores: scores(6), as: ids.sam }));
    const d = ok(await sam.get(`/stops/${ids.elf}`));
    assert.equal(d.ratings[0].user_id, ids.sam);
    assert.equal(d.ratings[0].overall, 6);
  });

  test('categories can be renamed but not swapped once scored', async () => {
    const { tour } = ok(await dad.get(`/tours/${ids.tour}`));
    const renamed = tour.categories.map((c) => ({ ...c, label: `${c.label}!` }));
    ok(await dad.put(`/tours/${ids.tour}`, { categories: renamed }));
    const r = await dad.put(`/tours/${ids.tour}`, { categories: [{ label: 'Only one' }] });
    assert.equal(r.status, 409);
  });
});

describe('games and points', () => {
  test('bingo lines, first-bingo bonus and points', async () => {
    const card = ok(await sam.get(`/tours/${ids.tour}/bingo`)).card;
    assert.equal(card.cells.length, 25);
    assert.equal(card.marked[12], true, 'free square');
    assert.equal(new Set(card.cells).size, 25, 'no repeated squares');
    assert.equal((await sam.post(`/tours/${ids.tour}/bingo/toggle`, { index: 12 })).status, 400);
    let r;
    for (const i of [10, 11, 13, 14]) r = ok(await sam.post(`/tours/${ids.tour}/bingo/toggle`, { index: i }));
    assert.equal(r.newLines, 1);
    assert.equal(r.card.lines, 1);
    assert.deepEqual(r.card.winningCells.sort((a, b) => a - b), [10, 11, 12, 13, 14]);
    assert.equal((await sam.post(`/tours/${ids.tour}/bingo/new`)).status, 409, 'no swapping after a line');

    const board = ok(await sam.get(`/tours/${ids.tour}/leaderboard`));
    const samRow = board.players.find((p) => p.user.id === ids.sam);
    assert.equal(samRow.breakdown.bingo, POINTS.bingoLine + POINTS.bingoFirst);

    r = ok(await sam.post(`/tours/${ids.tour}/bingo/toggle`, { index: 14 }));
    assert.equal(r.card.lines, 0, 'unmarking breaks the line');
  });

  test('guessing challenge: closest wins, guesses hidden until the answer', async () => {
    const c = ok(await dad.post(`/stops/${ids.holly}/challenges`, { kind: 'guess' }), 201);
    ok(await ellie.post(`/challenges/${c.id}/entry`, { guess: 12 }));
    ok(await sam.post(`/challenges/${c.id}/entry`, { guess: 20 }));
    let d = ok(await sam.get(`/stops/${ids.holly}`));
    const ch = d.challenges.find((x) => x.id === c.id);
    assert.equal(ch.entries.find((e) => e.user_id === ids.ellie).guess, null, "can't peek");
    assert.equal(ch.entries.find((e) => e.user_id === ids.sam).guess, 20, 'can see own');
    const closed = ok(await dad.post(`/challenges/${c.id}/close`, { answer: 12 }));
    assert.deepEqual(closed.winners.map((w) => w.user_id), [ids.ellie]);
    assert.equal(closed.winners[0].exact, true);
    assert.equal((await sam.post(`/challenges/${c.id}/entry`, { guess: 12 })).status, 409);
    d = ok(await sam.get(`/stops/${ids.holly}`));
    assert.equal(d.challenges.find((x) => x.id === c.id).entries.find((e) => e.user_id === ids.ellie).guess, 12);
  });

  test('task challenges give points to everyone who did it', async () => {
    const c = ok(await ellie.post(`/stops/${ids.holly}/challenges`, { kind: 'task', prompt: 'Sing!' }), 201);
    ok(await ellie.post(`/challenges/${c.id}/entry`, { done: true }));
    ok(await dad.post(`/challenges/${c.id}/entry`, { done: true, as: ids.sam }));
    assert.equal((await ellie.del(`/challenges/${c.id}`)).status, 403, 'kids cannot delete played challenges');
  });

  test('trivia: one answer per question, right answers score', async () => {
    const t = ok(await ellie.get(`/tours/${ids.tour}/trivia`));
    assert.equal(t.question.choices.length, 4);
    const q = TRIVIA.find((x) => x.id === t.question.id);
    assert.ok(!('a' in t.question), 'answer is not sent to the phone');
    const r = ok(await ellie.post(`/tours/${ids.tour}/trivia/answer`, { questionId: q.id, choice: q.a }));
    assert.equal(r.correct, true);
    assert.equal((await ellie.post(`/tours/${ids.tour}/trivia/answer`, { questionId: q.id, choice: q.a })).status, 409);
    const again = ok(await ellie.get(`/tours/${ids.tour}/trivia`));
    assert.notEqual(again.question.id, q.id);
  });

  test('spotter counts never go below zero', async () => {
    ok(await sam.post(`/tours/${ids.tour}/spots`, { item: 'reindeer', delta: 1 }));
    ok(await sam.post(`/tours/${ids.tour}/spots`, { item: 'reindeer', delta: -1 }));
    const r = ok(await sam.post(`/tours/${ids.tour}/spots`, { item: 'reindeer', delta: -1 }));
    assert.equal(r.count, 0);
    assert.equal((await sam.post(`/tours/${ids.tour}/spots`, { item: 'unicorn' })).status, 400);
  });

  test('the points table adds up', async () => {
    ok(await dad.post(`/tours/${ids.tour}/bonus`, { userId: ids.sam, amount: 4, reason: 'Best carol' }), 201);
    const board = ok(await sam.get(`/tours/${ids.tour}/leaderboard`));
    const by = (id) => board.players.find((p) => p.user.id === id);
    // Ellie: 2 ratings, exact closest guess, 1 task, 1 trivia.
    assert.equal(by(ids.ellie).total, 2 * POINTS.rating + POINTS.guessWin + POINTS.guessExact + POINTS.taskDone + POINTS.triviaCorrect);
    // Sam: 2 ratings, 1 task, bonus (bingo line was undone).
    assert.equal(by(ids.sam).total, 2 * POINTS.rating + POINTS.taskDone + 4);
    assert.equal(board.players[0].rank, 1);
    assert.ok(board.awards.some((a) => a.title === 'Best Display'));
  });
});

describe('Golden Bauble ceremony', () => {
  const peoplesChoice = (board) => board.awards.find((a) => a.title === "People's Choice");

  test('picks are secret, only for houses you scored, and can change', async () => {
    assert.equal((await ellie.put(`/tours/${ids.tour}/baubles`, { stopId: ids.frost })).status, 400, 'not scored');
    let b = ok(await ellie.put(`/tours/${ids.tour}/baubles`, { stopId: ids.holly }));
    assert.equal(b.mine.stop_id, ids.holly);
    b = ok(await ellie.put(`/tours/${ids.tour}/baubles`, { stopId: ids.elf }));
    assert.equal(b.mine.stop_id, ids.elf, 'moving your bauble');
    assert.deepEqual(b.options.map((o) => o.stop_id), [ids.holly, ids.elf], 'your houses, best first');

    const s = ok(await sam.get(`/tours/${ids.tour}/baubles`));
    assert.deepEqual(s.picked, [ids.ellie], 'Sam can see Ellie has picked…');
    assert.equal(s.mine, null);
    assert.equal(s.picks, null, '…but not what');
    assert.equal(s.tally, null);
    assert.equal(s.eligible.length, 3);
    assert.equal(s.allPicked, false);
    assert.equal(ok(await sam.get(`/stops/${ids.elf}`)).myGolden, null);
    assert.equal(ok(await ellie.get(`/stops/${ids.elf}`)).myGolden.id, ids.elf);
    assert.ok(ok(await sam.get(`/stops/${ids.holly}`)).ratings.every((r) => !r.golden));
    assert.equal(peoplesChoice(ok(await sam.get(`/tours/${ids.tour}/leaderboard`))), undefined);

    assert.equal((await ellie.put(`/tours/${ids.tour}/baubles`, { stopId: ids.holly, as: ids.sam })).status, 403);
    assert.equal((await dad.post(`/tours/${ids.tour2025}/baubles/reveal`)).status, 400, 'nothing to reveal');
  });

  test('the reveal shows every pick and crowns the People\'s Choice', async () => {
    ok(await dad.put(`/tours/${ids.tour}/baubles`, { stopId: ids.holly, as: ids.sam }));
    const before = ok(await dad.put(`/tours/${ids.tour}/baubles`, { stopId: ids.holly }));
    assert.equal(before.allPicked, true);
    assert.equal(ok(await ellie.get(`/tours/${ids.tour}/summary`)).baubles.allPicked, true);

    const b = ok(await sam.post(`/tours/${ids.tour}/baubles/reveal`));
    assert.equal(b.revealed, true);
    assert.equal(b.picks.length, 3);
    assert.deepEqual(b.tally.map((t) => [t.stop_id, t.count]), [[ids.holly, 2], [ids.elf, 1]]);
    assert.deepEqual(b.winners.map((w) => w.stop_id), [ids.holly]);

    const award = peoplesChoice(ok(await sam.get(`/tours/${ids.tour}/leaderboard`)));
    assert.deepEqual(award.stops.map((x) => x.id), [ids.holly]);
    assert.equal(award.detail, '2 Golden Baubles');
    const holly = ok(await sam.get(`/stops/${ids.holly}`));
    assert.equal(holly.summary.golden, 2);
    assert.equal(holly.ratings.find((r) => r.user_id === ids.dad).golden, true);
    assert.equal(holly.ratings.find((r) => r.user_id === ids.ellie).golden, false);
    assert.equal(ok(await ellie.get(`/tours/${ids.tour}/summary`)).baubles.winners[0].id, ids.holly);

    assert.equal((await ellie.put(`/tours/${ids.tour}/baubles`, { stopId: ids.holly })).status, 409, 'too late to change');
  });

  test('only a grown-up can hide the baubles again', async () => {
    assert.equal((await ellie.post(`/tours/${ids.tour}/baubles/hide`)).status, 403);
    assert.equal(ok(await dad.post(`/tours/${ids.tour}/baubles/hide`)).revealed, false);
    assert.equal(peoplesChoice(ok(await sam.get(`/tours/${ids.tour}/leaderboard`))), undefined);
    assert.equal(ok(await sam.get(`/tours/${ids.tour}/baubles`)).picks, null);
  });

  test('a tie goes to the house with the higher score, once its scores are revealed', async () => {
    // Ellie picked Elf Road, Sam picked Holly House: one each.
    ok(await dad.put(`/tours/${ids.tour}/baubles`, { stopId: null }));
    let b = ok(await dad.post(`/tours/${ids.tour}/baubles/reveal`));
    assert.deepEqual(b.winners.map((w) => w.stop_id).sort(), [ids.holly, ids.elf].sort());
    assert.equal(b.tie.outcome, 'secret', "Elf Road's scores are still secret");
    assert.deepEqual(b.tie.secret.map((t) => t.stop_id), [ids.elf]);
    assert.equal(b.tally.find((t) => t.stop_id === ids.elf).avg, null, 'no secret scores leak through the tally');
    let award = ok(await sam.get(`/tours/${ids.tour}/leaderboard`)).awards.find((a) => a.title === "People's Choice");
    assert.equal(award.stops.length, 2);
    assert.match(award.detail, /Reveal the scores at Elf Road/);

    // Holly House averaged 7.33, Elf Road 6.5.
    ok(await sam.post(`/stops/${ids.elf}/reveal`));
    b = ok(await sam.get(`/tours/${ids.tour}/baubles`));
    assert.equal(b.tie.outcome, 'scores');
    assert.deepEqual(b.winners.map((w) => w.stop_id), [ids.holly]);
    assert.deepEqual(b.tally.map((t) => t.stop_id), [ids.holly, ids.elf], 'the tie-break winner is listed first');
    award = ok(await sam.get(`/tours/${ids.tour}/leaderboard`)).awards.find((a) => a.title === "People's Choice");
    assert.deepEqual(award.stops.map((x) => x.id), [ids.holly]);
    assert.equal(award.detail, "1 Golden Bauble, tied with Elf Road. Won on the judges' scores: 7.3 v 6.5");
    assert.deepEqual(ok(await sam.get(`/tours/${ids.tour}/summary`)).baubles.winners.map((w) => w.id), [ids.holly]);

    // Put things back for the later tests.
    ok(await dad.post(`/tours/${ids.tour}/baubles/hide`));
    ok(await dad.put(`/tours/${ids.tour}/baubles`, { stopId: ids.holly }));
  });
});

describe('photos', () => {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );

  test('uploads real images only, and only to logged-in people', async () => {
    const bad = await ellie.req('POST', `/stops/${ids.holly}/photos`, Buffer.from('<script>alert(1)</script>'), {
      'content-type': 'image/png',
    });
    assert.equal(bad.status, 400);
    const r = await ellie.req('POST', `/stops/${ids.holly}/photos?caption=Hi`, png, { 'content-type': 'image/png' });
    assert.equal(r.status, 201);
    const file = await ellie.req('GET', `/photos/${r.data.id}/file`);
    assert.equal(file.status, 200);
    assert.equal(Buffer.from(file.data).length, png.length);
    assert.equal((await new Client().get(`/photos/${r.data.id}/file`)).status, 401);
    assert.equal((await sam.del(`/photos/${r.data.id}`)).status, 403, "can't delete someone else's photo");
    ids.photo = r.data.id;
  });

  test('a grown-up can switch photo uploads off without hiding the album', async () => {
    assert.equal((await ellie.put('/settings', { photoUploads: false })).status, 403);
    assert.equal(ok(await dad.put('/settings', { photoUploads: false })).photoUploads, false);
    assert.equal(ok(await ellie.get('/bootstrap')).photoUploads, false);
    const r = await ellie.req('POST', `/stops/${ids.holly}/photos`, png, { 'content-type': 'image/png' });
    assert.equal(r.status, 403);
    assert.equal((await ellie.get(`/photos/${ids.photo}/file`)).status, 200, 'photos already taken still show');
    assert.equal(ok(await ellie.get(`/tours/${ids.tour}/photos`)).photos.length, 1);
    ok(await dad.put('/settings', { photoUploads: true }));
    assert.equal(ok(await ellie.get('/bootstrap')).photoUploads, true);
  });
});

describe('finishing and history', () => {
  test('finished tours lock scores and games', async () => {
    ok(await dad.put(`/tours/${ids.tour}`, { status: 'finished' }));
    const r = await ellie.put(`/stops/${ids.holly}/rating`, { scores: { sparkle: 1, creativity: 1, wow: 1, festive: 1 } });
    assert.equal(r.status, 409);
    assert.equal((await ellie.post(`/tours/${ids.tour}/spots`, { item: 'star' })).status, 409);
  });

  test('the bauble ceremony can still happen after the tour is finished', async () => {
    ok(await ellie.put(`/tours/${ids.tour}/baubles`, { stopId: ids.holly }));
    const b = ok(await ellie.post(`/tours/${ids.tour}/baubles/reveal`));
    assert.deepEqual(b.tally.map((t) => [t.stop_id, t.count]), [[ids.holly, 3]]);
  });

  test('history and profiles roll up every year', async () => {
    const h = ok(await ellie.get('/history'));
    assert.equal(h.tours.length, 2);
    assert.ok(h.hallOfFame.length >= 3);
    const p = ok(await ellie.get(`/users/${ids.ellie}/profile`));
    assert.equal(p.years.length, 2);
    assert.equal(p.years[0].ratings, 2);
    assert.equal(p.years[0].golden.stop_id, ids.holly);
    const place = ok(await ellie.get(`/places/${ok(await ellie.get(`/stops/${ids.holly}`)).stop.place_id}`));
    assert.equal(place.visits.length, 2);
  });

  test('deleting a tour needs its exact name', async () => {
    assert.equal((await dad.del(`/tours/${ids.tour2025}`, { confirm: 'nope' })).status, 400);
    ok(await dad.del(`/tours/${ids.tour2025}`, { confirm: 'Last Year' }));
    assert.equal((await dad.get(`/tours/${ids.tour2025}`)).status, 404);
  });

  test('backup export works for admins only', async () => {
    assert.equal((await ellie.get('/export')).status, 403);
    const dump = ok(await dad.get('/export'));
    assert.ok(Array.isArray(dump.ratings));
    assert.equal(dump.golden_baubles.length, 3);
    assert.ok(!('secret_hash' in dump.users[0]), 'no password hashes in the backup');
  });

  test('logging out ends the session', async () => {
    ok(await sam.post('/logout'));
    assert.equal((await sam.get('/me')).status, 401);
  });
});

describe('optional PINs for children', () => {
  const tiny = new Client();

  test('a child without a PIN just taps their face', async () => {
    const { user } = ok(await dad.post('/users', { name: 'Tiny' }), 201);
    ids.tiny = user.id;
    assert.equal(user.pin_required, false, 'off unless a grown-up switches it on');
    assert.equal(user.has_pin, false);
    const list = ok(await new Client().get('/login-users')).users;
    const by = (id) => list.find((u) => u.id === id);
    assert.equal(by(ids.tiny).needs_secret, false);
    assert.equal(by(ids.ellie).needs_secret, true);
    assert.equal(by(ids.dad).needs_secret, true);
    assert.ok(!('has_pin' in by(ids.ellie)), 'PIN details are for grown-ups only');
    ok(await tiny.post('/login', { userId: ids.tiny }));
    assert.equal(ok(await tiny.get('/me')).user.name, 'Tiny');
    assert.equal((await tiny.post('/users', { name: 'X' })).status, 403, 'still not a grown-up');
  });

  test('switching a PIN on needs a PIN and logs the child out everywhere', async () => {
    assert.equal((await dad.put(`/users/${ids.tiny}`, { pin_required: true })).status, 400);
    ok(await dad.put(`/users/${ids.tiny}`, { pin_required: true, secret: '2468' }));
    assert.equal((await tiny.get('/me')).status, 401, 'the phone that got in without a PIN is logged out');
    assert.equal((await tiny.post('/login', { userId: ids.tiny })).status, 401);
    ok(await tiny.post('/login', { userId: ids.tiny, secret: '2468' }));
  });

  test('switching it off and on again keeps the old PIN', async () => {
    ok(await dad.put(`/users/${ids.tiny}`, { pin_required: false }));
    assert.equal(ok(await tiny.get('/me')).user.id, ids.tiny, "switching off doesn't log anyone out");
    ok(await new Client().post('/login', { userId: ids.tiny }));
    const { user } = ok(await dad.put(`/users/${ids.tiny}`, { pin_required: true }));
    assert.equal(user.has_pin, true);
    assert.equal((await new Client().post('/login', { userId: ids.tiny })).status, 401);
    ok(await new Client().post('/login', { userId: ids.tiny, secret: '2468' }));
  });

  test('grown-ups always need their password', async () => {
    ok(await dad.put(`/users/${ids.dad}`, { pin_required: false }));
    assert.equal((await new Client().post('/login', { userId: ids.dad })).status, 401);
  });
});
