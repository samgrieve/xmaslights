import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { HttpError, publicUser, requireAdmin, requireUser } from '../auth.js';
import { GUESS_CHALLENGES, POINTS, TASK_CHALLENGES } from '../content/defaults.js';
import {
  STOP_STATUSES,
  addressKey,
  assertTourOpen,
  ensureParticipant,
  markTourStarted,
  getParticipants,
  getStopRow,
  getTour,
  guessWinners,
} from '../logic.js';
import { actorFor, integer, number, text } from './helpers.js';
import { photoUploadsOn } from './people.js';

const IMAGE_TYPES = {
  'image/jpeg': { ext: 'jpg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  'image/png': { ext: 'png', magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  'image/webp': { ext: 'webp', magic: (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' },
};

export default function stopRoutes(router, { db, uploadsDir }) {
  // Golden Baubles are only shown once the tour's ceremony has revealed them.
  function ratingsFor(stopId, tour) {
    const golden = new Set(
      tour.baubles_revealed
        ? db.all('SELECT user_id FROM golden_baubles WHERE stop_id = ?', [stopId]).map((g) => g.user_id)
        : [],
    );
    return db.all('SELECT * FROM ratings WHERE stop_id = ? ORDER BY updated_at', [stopId]).map((r) => ({
      user_id: r.user_id,
      scores: JSON.parse(r.scores),
      overall: r.overall,
      comment: r.comment,
      golden: golden.has(r.user_id),
      updated_at: r.updated_at,
    }));
  }

  function challengesFor(stopId, actorId) {
    const winners = new Map();
    return db.all('SELECT * FROM challenges WHERE stop_id = ? ORDER BY id', [stopId]).map((c) => {
      const entries = db.all('SELECT * FROM challenge_entries WHERE challenge_id = ?', [c.id]);
      const closed = c.status === 'closed';
      if (closed && c.kind === 'guess') {
        const stop = db.get('SELECT tour_id FROM stops WHERE id = ?', [stopId]);
        for (const w of guessWinners(db, stop.tour_id, c.id)) winners.set(`${c.id}:${w.user_id}`, w);
      }
      return {
        id: c.id,
        kind: c.kind,
        prompt: c.prompt,
        status: c.status,
        answer: closed ? c.answer : null,
        created_by: c.created_by,
        entries: entries.map((e) => {
          const w = winners.get(`${c.id}:${e.user_id}`);
          return {
            user_id: e.user_id,
            done: !!e.done,
            has_guess: e.guess != null,
            // Guesses stay secret until the answer is revealed.
            guess: closed || e.user_id === actorId ? e.guess : null,
            winner: !!w,
            exact: !!w?.exact,
          };
        }),
      };
    });
  }

  router.get('/stops/:id', requireUser, (req, res) => {
    const stop = getStopRow(db, req.params.id);
    const tour = getTour(db, stop.tour_id);
    const actor = actorFor(db, req);
    const participants = getParticipants(db, tour.id);
    const all = ratingsFor(stop.id, tour);
    const voted = all.map((r) => r.user_id);
    const allVoted = participants.length > 0 && participants.every((p) => voted.includes(p.id));
    const revealed = !!stop.revealed;
    const visible = revealed ? all : all.filter((r) => r.user_id === actor.id);

    let summary = null;
    if (revealed && all.length) {
      const avg = (vals) => (vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100 : null);
      summary = {
        avg: avg(all.map((r) => r.overall)),
        count: all.length,
        golden: all.filter((r) => r.golden).length,
        categories: Object.fromEntries(
          tour.categories.map((c) => [c.key, avg(all.map((r) => r.scores[c.key]).filter((v) => typeof v === 'number'))]),
        ),
      };
    }

    const order = db.all('SELECT id FROM stops WHERE tour_id = ? ORDER BY position, id', [tour.id]).map((s) => s.id);
    const idx = order.indexOf(stop.id);
    const myGolden = db.get(
      `SELECT s.id, p.name FROM golden_baubles g JOIN stops s ON s.id = g.stop_id JOIN places p ON p.id = s.place_id
       WHERE g.tour_id = ? AND g.user_id = ?`,
      [tour.id, actor.id],
    );

    const history = db
      .all(
        `SELECT s.id AS stop_id, s.revealed, t.id AS tour_id, t.year, t.name AS tour_name,
          (SELECT AVG(overall) FROM ratings r WHERE r.stop_id = s.id) AS avg,
          (SELECT COUNT(*) FROM ratings r WHERE r.stop_id = s.id) AS count
         FROM stops s JOIN tours t ON t.id = s.tour_id
         WHERE s.place_id = ? AND s.id != ? ORDER BY t.year DESC`,
        [stop.place_id, stop.id],
      )
      .map((h) => ({ ...h, avg: h.revealed && h.avg != null ? Math.round(h.avg * 100) / 100 : null, revealed: !!h.revealed }));

    res.json({
      stop: {
        id: stop.id,
        number: idx + 1,
        place_id: stop.place_id,
        name: stop.name,
        address: stop.address,
        lat: stop.lat,
        lng: stop.lng,
        blurb: stop.blurb,
        status: stop.status,
        arrived_at: stop.arrived_at,
        revealed,
      },
      tour,
      participants,
      voted,
      allVoted,
      ratings: visible,
      summary,
      myGolden,
      challenges: challengesFor(stop.id, actor.id),
      photos: db
        .all('SELECT id, user_id, caption, created_at FROM photos WHERE stop_id = ? ORDER BY id', [stop.id]),
      history,
      prevId: idx > 0 ? order[idx - 1] : null,
      nextId: idx < order.length - 1 ? order[idx + 1] : null,
      points: POINTS,
    });
  });

  router.put('/stops/:id/rating', requireUser, (req, res) => {
    const stop = getStopRow(db, req.params.id);
    const tour = getTour(db, stop.tour_id);
    assertTourOpen(tour);
    const actor = actorFor(db, req);
    const body = req.body ?? {};
    const scores = {};
    for (const c of tour.categories) {
      scores[c.key] = integer(body.scores?.[c.key], { name: c.label, min: 1, max: 10, required: true });
    }
    const values = Object.values(scores);
    const overall = Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100;
    db.tx(() => {
      ensureParticipant(db, tour.id, actor.id);
      db.run(
        `INSERT INTO ratings (stop_id, user_id, scores, overall, comment, updated_at)
         VALUES (?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(stop_id, user_id) DO UPDATE SET scores = excluded.scores, overall = excluded.overall,
           comment = excluded.comment, updated_at = excluded.updated_at`,
        [stop.id, actor.id, JSON.stringify(scores), overall, text(body.comment, { name: 'Comment', max: 280 })],
      );
      if (stop.status !== 'visited') {
        db.run("UPDATE stops SET status = 'visited', arrived_at = COALESCE(arrived_at, datetime('now')) WHERE id = ?", [stop.id]);
      }
      markTourStarted(db, tour);
    });
    res.json({ ok: true, overall });
  });

  router.post('/stops/:id/status', requireUser, (req, res) => {
    const stop = getStopRow(db, req.params.id);
    const tour = getTour(db, stop.tour_id);
    assertTourOpen(tour);
    const status = req.body?.status;
    if (!STOP_STATUSES.includes(status)) throw new HttpError(400, 'Unknown status');
    if (status === 'visited') {
      db.run("UPDATE stops SET status = 'visited', arrived_at = datetime('now') WHERE id = ?", [stop.id]);
      markTourStarted(db, tour);
    } else {
      db.run('UPDATE stops SET status = ?, arrived_at = NULL WHERE id = ?', [status, stop.id]);
    }
    res.json({ ok: true });
  });

  router.post('/stops/:id/reveal', requireUser, (req, res) => {
    const stop = getStopRow(db, req.params.id);
    db.run('UPDATE stops SET revealed = 1 WHERE id = ?', [stop.id]);
    res.json({ ok: true });
  });

  router.put('/stops/:id', requireAdmin, (req, res) => {
    const stop = getStopRow(db, req.params.id);
    const body = req.body ?? {};
    const name = text(body.name, { name: 'Name', max: 120 }) ?? stop.name;
    const address = 'address' in body ? text(body.address, { name: 'Address', max: 200 }) : stop.address;
    const lat = 'lat' in body ? number(body.lat, { name: 'Latitude', min: -90, max: 90 }) : stop.lat;
    const lng = 'lng' in body ? number(body.lng, { name: 'Longitude', min: -180, max: 180 }) : stop.lng;
    db.tx(() => {
      db.run('UPDATE places SET name = ?, address = ?, address_key = ?, lat = ?, lng = ? WHERE id = ?', [
        name,
        address,
        addressKey(address),
        lat,
        lng,
        stop.place_id,
      ]);
      if ('blurb' in body) db.run('UPDATE stops SET blurb = ? WHERE id = ?', [text(body.blurb, { name: 'Description', max: 2000 }), stop.id]);
    });
    res.json({ ok: true });
  });

  router.delete('/stops/:id', requireAdmin, (req, res) => {
    const stop = getStopRow(db, req.params.id);
    db.tx(() => {
      db.run('DELETE FROM stops WHERE id = ?', [stop.id]);
      db.run('DELETE FROM places WHERE id = ? AND id NOT IN (SELECT place_id FROM stops)', [stop.place_id]);
    });
    res.json({ ok: true });
  });

  router.get('/places/:id', requireUser, (req, res) => {
    const place = db.get('SELECT * FROM places WHERE id = ?', [Number(req.params.id)]);
    if (!place) throw new HttpError(404, 'Place not found');
    const visits = db.all(
      `SELECT s.id AS stop_id, s.revealed, s.blurb, t.id AS tour_id, t.year, t.name AS tour_name,
        (SELECT AVG(overall) FROM ratings r WHERE r.stop_id = s.id) AS avg
       FROM stops s JOIN tours t ON t.id = s.tour_id WHERE s.place_id = ? ORDER BY t.year DESC`,
      [place.id],
    );
    res.json({
      place,
      visits: visits.map((v) => ({ ...v, avg: v.revealed && v.avg != null ? Math.round(v.avg * 100) / 100 : null })),
    });
  });

  // ------------------------------------------------------- Challenges ----

  router.post('/stops/:id/challenges', requireUser, (req, res) => {
    const stop = getStopRow(db, req.params.id);
    const tour = getTour(db, stop.tour_id);
    assertTourOpen(tour);
    const actor = actorFor(db, req);
    const kind = req.body?.kind === 'guess' ? 'guess' : 'task';
    let prompt = text(req.body?.prompt, { name: 'Challenge', max: 200 });
    if (!prompt) {
      const used = new Set(
        db
          .all('SELECT c.prompt FROM challenges c JOIN stops s ON s.id = c.stop_id WHERE s.tour_id = ?', [tour.id])
          .map((c) => c.prompt),
      );
      const pool = kind === 'guess' ? GUESS_CHALLENGES : TASK_CHALLENGES;
      const fresh = pool.filter((p) => !used.has(p));
      const from = fresh.length ? fresh : pool;
      prompt = from[Math.floor(Math.random() * from.length)];
    }
    const { lastInsertRowid } = db.run('INSERT INTO challenges (stop_id, kind, prompt, created_by) VALUES (?, ?, ?, ?)', [
      stop.id,
      kind,
      prompt,
      actor.id,
    ]);
    res.status(201).json({ id: Number(lastInsertRowid), kind, prompt });
  });

  const getChallenge = (id) => {
    const c = db.get(
      'SELECT c.*, s.tour_id FROM challenges c JOIN stops s ON s.id = c.stop_id WHERE c.id = ?',
      [Number(id)],
    );
    if (!c) throw new HttpError(404, 'Challenge not found');
    return c;
  };

  router.post('/challenges/:id/entry', requireUser, (req, res) => {
    const c = getChallenge(req.params.id);
    assertTourOpen(getTour(db, c.tour_id));
    if (c.status !== 'open') throw new HttpError(409, 'This challenge is already finished');
    const actor = actorFor(db, req);
    ensureParticipant(db, c.tour_id, actor.id);
    if (c.kind === 'task') {
      const done = !!req.body?.done;
      db.run(
        `INSERT INTO challenge_entries (challenge_id, user_id, done) VALUES (?, ?, ?)
         ON CONFLICT(challenge_id, user_id) DO UPDATE SET done = excluded.done`,
        [c.id, actor.id, done],
      );
    } else {
      const guess = number(req.body?.guess, { name: 'Guess', min: 0, max: 1_000_000, required: true });
      db.run(
        `INSERT INTO challenge_entries (challenge_id, user_id, guess) VALUES (?, ?, ?)
         ON CONFLICT(challenge_id, user_id) DO UPDATE SET guess = excluded.guess`,
        [c.id, actor.id, guess],
      );
    }
    res.json({ ok: true });
  });

  router.post('/challenges/:id/close', requireUser, (req, res) => {
    const c = getChallenge(req.params.id);
    assertTourOpen(getTour(db, c.tour_id));
    if (c.kind === 'guess') {
      const answer = number(req.body?.answer, { name: 'Answer', min: 0, max: 1_000_000, required: true });
      db.run("UPDATE challenges SET status = 'closed', answer = ? WHERE id = ?", [answer, c.id]);
    } else {
      db.run("UPDATE challenges SET status = 'closed' WHERE id = ?", [c.id]);
    }
    res.json({ ok: true, winners: guessWinners(db, c.tour_id, c.id) });
  });

  router.delete('/challenges/:id', requireUser, (req, res) => {
    const c = getChallenge(req.params.id);
    const entries = db.get('SELECT COUNT(*) AS n FROM challenge_entries WHERE challenge_id = ?', [c.id]).n;
    if (entries > 0 && !req.user.is_admin) {
      throw new HttpError(403, 'People have already played this one — ask a grown-up to remove it');
    }
    db.run('DELETE FROM challenges WHERE id = ?', [c.id]);
    res.json({ ok: true });
  });

  // ----------------------------------------------------------- Photos ----

  router.post(
    '/stops/:id/photos',
    requireUser,
    // Checked before the upload is read, so a switched-off server never
    // receives the file.
    (_req, _res, next) => next(photoUploadsOn(db) ? undefined : new HttpError(403, 'Photo uploads are switched off')),
    express.raw({ type: Object.keys(IMAGE_TYPES), limit: '12mb' }),
    (req, res) => {
      const stop = getStopRow(db, req.params.id);
      const actor = actorFor(db, req);
      const type = IMAGE_TYPES[String(req.headers['content-type']).split(';')[0]];
      const buf = req.body;
      if (!type || !Buffer.isBuffer(buf) || buf.length < 16 || !type.magic(buf)) {
        throw new HttpError(400, 'That doesn’t look like a photo (JPEG, PNG or WebP please)');
      }
      fs.mkdirSync(uploadsDir, { recursive: true });
      const filename = `${stop.tour_id}-${crypto.randomBytes(12).toString('hex')}.${type.ext}`;
      fs.writeFileSync(path.join(uploadsDir, filename), buf);
      const { lastInsertRowid } = db.run(
        'INSERT INTO photos (tour_id, stop_id, user_id, filename, mime, caption) VALUES (?, ?, ?, ?, ?, ?)',
        [stop.tour_id, stop.id, actor.id, filename, String(req.headers['content-type']).split(';')[0], text(req.query.caption, { name: 'Caption', max: 140 })],
      );
      res.status(201).json({ id: Number(lastInsertRowid) });
    },
  );

  router.get('/tours/:id/photos', requireUser, (req, res) => {
    const tour = getTour(db, req.params.id);
    const photos = db.all(
      `SELECT ph.id, ph.user_id, ph.caption, ph.created_at, ph.stop_id, p.name AS stop_name
       FROM photos ph LEFT JOIN stops s ON s.id = ph.stop_id LEFT JOIN places p ON p.id = s.place_id
       WHERE ph.tour_id = ? ORDER BY ph.created_at, ph.id`,
      [tour.id],
    );
    const users = new Map(db.all('SELECT * FROM users').map((u) => [u.id, publicUser(u)]));
    res.json({ tour, photos: photos.map((p) => ({ ...p, user: users.get(p.user_id) || null })) });
  });

  router.get('/photos/:id/file', requireUser, (req, res) => {
    const photo = db.get('SELECT * FROM photos WHERE id = ?', [Number(req.params.id)]);
    if (!photo) throw new HttpError(404, 'Photo not found');
    res.set('Cache-Control', 'private, max-age=604800, immutable');
    res.type(photo.mime);
    res.sendFile(path.join(uploadsDir, path.basename(photo.filename)));
  });

  router.delete('/photos/:id', requireUser, (req, res) => {
    const photo = db.get('SELECT * FROM photos WHERE id = ?', [Number(req.params.id)]);
    if (!photo) throw new HttpError(404, 'Photo not found');
    if (photo.user_id !== req.user.id && !req.user.is_admin) {
      throw new HttpError(403, 'Only the person who took it (or a grown-up) can delete a photo');
    }
    db.run('DELETE FROM photos WHERE id = ?', [photo.id]);
    fs.rm(path.join(uploadsDir, path.basename(photo.filename)), { force: true }, () => {});
    res.json({ ok: true });
  });
}
