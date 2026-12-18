import fs from 'node:fs';
import path from 'node:path';
import { HttpError, publicUser, requireAdmin, requireUser } from '../auth.js';
import { DEFAULT_BINGO_ITEMS, DEFAULT_CATEGORIES, POINTS } from '../content/defaults.js';
import {
  TOUR_STATUSES,
  addressKey,
  baubleState,
  getParticipants,
  getTour,
  parseTour,
  tourStats,
} from '../logic.js';
import { actorFor, integer, number, text } from './helpers.js';

function cleanCategories(input, existing) {
  if (!Array.isArray(input) || input.length < 1 || input.length > 8) {
    throw new HttpError(400, 'Have between 1 and 8 scoring categories');
  }
  const seen = new Set();
  const out = input.map((c, i) => {
    const label = text(c?.label, { name: `Category ${i + 1} name`, max: 30, required: true });
    let key = text(c?.key, { max: 30 }) || label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `cat${i + 1}`;
    while (seen.has(key)) key = `${key}-${i + 1}`;
    seen.add(key);
    return {
      key,
      label,
      emoji: text(c?.emoji, { max: 8 }) || '⭐',
      hint: text(c?.hint, { max: 80 }) || '',
    };
  });
  if (existing) {
    const before = existing.map((c) => c.key).sort().join('|');
    const after = out.map((c) => c.key).sort().join('|');
    if (before !== after) {
      throw new HttpError(409, 'Scores have already been given on this tour, so categories can be renamed but not added or removed');
    }
  }
  return out;
}

function cleanBingoItems(input) {
  const items = (Array.isArray(input) ? input : String(input ?? '').split('\n'))
    .map((s) => String(s).trim())
    .filter(Boolean)
    .map((s) => s.slice(0, 60));
  const unique = [...new Set(items)];
  if (unique.length < 24) throw new HttpError(400, `Bingo needs at least 24 different squares (you have ${unique.length})`);
  if (unique.length > 200) throw new HttpError(400, 'That is a lot of bingo squares! Keep it under 200');
  return unique;
}

export default function tourRoutes(router, { db, uploadsDir }) {
  const activeTourId = () => Number(db.getSetting('active_tour_id')) || null;

  const tourListRow = (t) => {
    const counts = db.get(
      `SELECT COUNT(*) AS stops, SUM(status = 'visited') AS visited FROM stops WHERE tour_id = ?`,
      [t.id],
    );
    return {
      ...parseTour(t),
      stops: counts.stops,
      visited: counts.visited || 0,
      participants: db.get('SELECT COUNT(*) AS n FROM tour_participants WHERE tour_id = ?', [t.id]).n,
      is_active: t.id === activeTourId(),
    };
  };

  router.get('/tours', requireUser, (_req, res) => {
    const tours = db.all('SELECT * FROM tours ORDER BY year DESC, id DESC').map(tourListRow);
    res.json({ tours, activeTourId: activeTourId() });
  });

  router.post('/tours', requireAdmin, (req, res) => {
    const body = req.body ?? {};
    const year = integer(body.year, { name: 'Year', min: 1990, max: 2200 }) ?? new Date().getFullYear();
    const name = text(body.name, { name: 'Name', max: 60 }) || `${year} Lights Tour`;
    const previous = db.get('SELECT * FROM tours ORDER BY year DESC, id DESC LIMIT 1');
    const categories = previous ? previous.categories : JSON.stringify(DEFAULT_CATEGORIES);
    const bingo = previous ? previous.bingo_items : JSON.stringify(DEFAULT_BINGO_ITEMS);
    const id = db.tx(() => {
      const { lastInsertRowid } = db.run(
        `INSERT INTO tours (year, name, source_url, geo_hint, categories, bingo_items) VALUES (?, ?, ?, ?, ?, ?)`,
        [
          year,
          name,
          text(body.source_url, { name: 'Link', max: 500 }),
          text(body.geo_hint, { max: 100 }) ?? previous?.geo_hint ?? null,
          categories,
          bingo,
        ],
      );
      db.run(
        'INSERT INTO tour_participants (tour_id, user_id) SELECT ?, id FROM users WHERE active = 1',
        [lastInsertRowid],
      );
      if (!activeTourId()) db.setSetting('active_tour_id', lastInsertRowid);
      return Number(lastInsertRowid);
    });
    res.status(201).json({ tour: tourListRow(db.get('SELECT * FROM tours WHERE id = ?', [id])) });
  });

  router.get('/tours/:id', requireUser, (req, res) => {
    const tour = getTour(db, req.params.id);
    res.json({
      tour: { ...tour, is_active: tour.id === activeTourId() },
      participants: getParticipants(db, tour.id),
      points: POINTS,
    });
  });

  router.put('/tours/:id', requireAdmin, (req, res) => {
    const tour = getTour(db, req.params.id);
    const body = req.body ?? {};
    const hasRatings = db.get(
      'SELECT COUNT(*) AS n FROM ratings r JOIN stops s ON s.id = r.stop_id WHERE s.tour_id = ?',
      [tour.id],
    ).n > 0;
    const status = body.status ?? tour.status;
    if (!TOUR_STATUSES.includes(status)) throw new HttpError(400, 'Unknown status');
    db.run(
      `UPDATE tours SET name = ?, year = ?, status = ?, source_url = ?, notes = ?, geo_hint = ?,
       categories = ?, bingo_items = ? WHERE id = ?`,
      [
        text(body.name, { name: 'Name', max: 60 }) ?? tour.name,
        integer(body.year, { name: 'Year', min: 1990, max: 2200 }) ?? tour.year,
        status,
        'source_url' in body ? text(body.source_url, { name: 'Link', max: 500 }) : tour.source_url,
        'notes' in body ? text(body.notes, { name: 'Notes', max: 5000 }) : tour.notes,
        'geo_hint' in body ? text(body.geo_hint, { name: 'Area', max: 100 }) : tour.geo_hint,
        JSON.stringify(body.categories ? cleanCategories(body.categories, hasRatings ? tour.categories : null) : tour.categories),
        JSON.stringify(body.bingo_items ? cleanBingoItems(body.bingo_items) : tour.bingo_items),
        tour.id,
      ],
    );
    res.json({ tour: tourListRow(db.get('SELECT * FROM tours WHERE id = ?', [tour.id])) });
  });

  router.post('/tours/:id/activate', requireAdmin, (req, res) => {
    const tour = getTour(db, req.params.id);
    db.setSetting('active_tour_id', tour.id);
    if (tour.status === 'planning') db.run("UPDATE tours SET status = 'active' WHERE id = ?", [tour.id]);
    res.json({ ok: true, activeTourId: tour.id });
  });

  router.put('/tours/:id/participants', requireAdmin, (req, res) => {
    const tour = getTour(db, req.params.id);
    const ids = Array.isArray(req.body?.userIds) ? req.body.userIds.map(Number).filter(Number.isInteger) : null;
    if (!ids) throw new HttpError(400, 'userIds must be a list');
    db.tx(() => {
      db.run('DELETE FROM tour_participants WHERE tour_id = ?', [tour.id]);
      for (const id of new Set(ids)) {
        if (db.get('SELECT id FROM users WHERE id = ?', [id])) {
          db.run('INSERT INTO tour_participants (tour_id, user_id) VALUES (?, ?)', [tour.id, id]);
        }
      }
    });
    res.json({ participants: getParticipants(db, tour.id) });
  });

  router.delete('/tours/:id', requireAdmin, (req, res) => {
    const tour = getTour(db, req.params.id);
    if (String(req.body?.confirm ?? '').trim() !== tour.name) {
      throw new HttpError(400, 'Type the tour name exactly to confirm deleting it');
    }
    const files = db.all('SELECT filename FROM photos WHERE tour_id = ?', [tour.id]);
    db.tx(() => {
      db.run('DELETE FROM tours WHERE id = ?', [tour.id]);
      db.run('DELETE FROM places WHERE id NOT IN (SELECT place_id FROM stops)');
      if (activeTourId() === tour.id) db.setSetting('active_tour_id', null);
    });
    for (const f of files) fs.rm(path.join(uploadsDir, f.filename), { force: true }, () => {});
    res.json({ ok: true });
  });

  // ------------------------------------------------------------- Stops ----

  router.get('/tours/:id/stops', requireUser, (req, res) => {
    const tour = getTour(db, req.params.id);
    const actor = actorFor(db, req);
    const participants = getParticipants(db, tour.id);
    const rows = db.all(
      `SELECT s.*, p.name, p.address, p.lat, p.lng,
        (SELECT COUNT(*) FROM ratings r WHERE r.stop_id = s.id) AS votes,
        (SELECT COUNT(*) FROM ratings r WHERE r.stop_id = s.id AND r.user_id = ?) AS mine,
        (SELECT AVG(overall) FROM ratings r WHERE r.stop_id = s.id) AS avg_all,
        (SELECT COUNT(*) FROM photos ph WHERE ph.stop_id = s.id) AS photos,
        (SELECT COUNT(*) FROM stops s2 WHERE s2.place_id = s.place_id AND s2.tour_id != s.tour_id) AS past_visits
       FROM stops s JOIN places p ON p.id = s.place_id
       WHERE s.tour_id = ? ORDER BY s.position, s.id`,
      [actor.id, tour.id],
    );
    const stops = rows.map((s, i) => ({
      id: s.id,
      number: i + 1,
      place_id: s.place_id,
      name: s.name,
      address: s.address,
      lat: s.lat,
      lng: s.lng,
      blurb: s.blurb,
      status: s.status,
      arrived_at: s.arrived_at,
      revealed: !!s.revealed,
      votes: s.votes,
      rated_by_me: !!s.mine,
      avg: s.revealed && s.avg_all != null ? Math.round(s.avg_all * 100) / 100 : null,
      photos: s.photos,
      past_visits: s.past_visits,
    }));
    res.json({ tour, stops, participantCount: participants.length });
  });

  // Finds a place by address (so history carries over) or creates one.
  function upsertPlace({ name, address, lat, lng }) {
    const key = addressKey(address);
    let place = key ? db.get('SELECT * FROM places WHERE address_key = ? ORDER BY id LIMIT 1', [key]) : null;
    if (place) {
      if (lat != null && lng != null) db.run('UPDATE places SET lat = ?, lng = ? WHERE id = ?', [lat, lng, place.id]);
      return { place, matched: true };
    }
    const { lastInsertRowid } = db.run('INSERT INTO places (name, address, address_key, lat, lng) VALUES (?, ?, ?, ?, ?)', [
      name,
      address,
      key,
      lat,
      lng,
    ]);
    return { place: db.get('SELECT * FROM places WHERE id = ?', [lastInsertRowid]), matched: false };
  }

  function addStop(tourId, row) {
    const name = text(row.name, { name: 'Name', max: 120 }) || text(row.address, { name: 'Address', max: 200 });
    if (!name) throw new HttpError(400, 'Give the stop a name or an address');
    const address = text(row.address, { name: 'Address', max: 200 });
    const lat = number(row.lat, { name: 'Latitude', min: -90, max: 90 });
    const lng = number(row.lng, { name: 'Longitude', min: -180, max: 180 });
    const { place, matched } = upsertPlace({ name, address, lat, lng });
    if (db.get('SELECT id FROM stops WHERE tour_id = ? AND place_id = ?', [tourId, place.id])) {
      return { status: 'duplicate', name };
    }
    const pos = db.get('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM stops WHERE tour_id = ?', [tourId]).p;
    const { lastInsertRowid } = db.run('INSERT INTO stops (tour_id, place_id, position, blurb) VALUES (?, ?, ?, ?)', [
      tourId,
      place.id,
      pos,
      text(row.blurb, { name: 'Description', max: 2000 }),
    ]);
    return { status: matched ? 'matched' : 'added', id: Number(lastInsertRowid), name };
  }

  router.post('/tours/:id/stops', requireAdmin, (req, res) => {
    const tour = getTour(db, req.params.id);
    const result = db.tx(() => addStop(tour.id, req.body ?? {}));
    if (result.status === 'duplicate') throw new HttpError(409, `${result.name} is already on this tour`);
    res.status(201).json(result);
  });

  router.post('/tours/:id/stops/import', requireAdmin, (req, res) => {
    const tour = getTour(db, req.params.id);
    const rows = req.body?.rows;
    if (!Array.isArray(rows) || !rows.length) throw new HttpError(400, 'Nothing to import');
    if (rows.length > 500) throw new HttpError(400, 'Import up to 500 stops at a time');
    const results = db.tx(() => rows.map((r) => addStop(tour.id, r ?? {})));
    res.json({
      added: results.filter((r) => r.status === 'added').length,
      matched: results.filter((r) => r.status === 'matched').length,
      duplicates: results.filter((r) => r.status === 'duplicate').length,
    });
  });

  router.post('/tours/:id/stops/copy', requireAdmin, (req, res) => {
    const tour = getTour(db, req.params.id);
    const from = getTour(db, req.body?.fromTourId);
    if (from.id === tour.id) throw new HttpError(400, 'Pick a different tour to copy from');
    const count = db.tx(() => {
      let pos = db.get('SELECT COALESCE(MAX(position), 0) AS p FROM stops WHERE tour_id = ?', [tour.id]).p;
      let n = 0;
      for (const s of db.all('SELECT * FROM stops WHERE tour_id = ? ORDER BY position, id', [from.id])) {
        if (db.get('SELECT id FROM stops WHERE tour_id = ? AND place_id = ?', [tour.id, s.place_id])) continue;
        db.run('INSERT INTO stops (tour_id, place_id, position, blurb) VALUES (?, ?, ?, ?)', [tour.id, s.place_id, ++pos, s.blurb]);
        n++;
      }
      return n;
    });
    res.json({ added: count });
  });

  router.put('/tours/:id/stops/order', requireAdmin, (req, res) => {
    const tour = getTour(db, req.params.id);
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number) : null;
    if (!ids) throw new HttpError(400, 'ids must be a list');
    db.tx(() => {
      ids.forEach((id, i) => db.run('UPDATE stops SET position = ? WHERE id = ? AND tour_id = ?', [i + 1, id, tour.id]));
    });
    res.json({ ok: true });
  });

  // ------------------------------------------------------ Home summary ----

  router.get('/tours/:id/summary', requireUser, (req, res) => {
    const tour = getTour(db, req.params.id);
    const actor = actorFor(db, req);
    const participants = getParticipants(db, tour.id);
    const stops = db.all(
      `SELECT s.*, p.name, p.address, p.lat, p.lng,
        (SELECT COUNT(*) FROM ratings r WHERE r.stop_id = s.id) AS votes,
        (SELECT COUNT(*) FROM ratings r WHERE r.stop_id = s.id AND r.user_id = ?) AS mine
       FROM stops s JOIN places p ON p.id = s.place_id WHERE s.tour_id = ? ORDER BY s.position, s.id`,
      [actor.id, tour.id],
    );
    stops.forEach((s, i) => (s.number = i + 1));
    const pick = (s) =>
      s && {
        id: s.id,
        number: s.number,
        name: s.name,
        address: s.address,
        lat: s.lat,
        lng: s.lng,
        blurb: s.blurb,
        status: s.status,
        revealed: !!s.revealed,
        votes: s.votes,
        rated_by_me: !!s.mine,
      };
    const next = stops.find((s) => s.status === 'todo');
    const visited = stops.filter((s) => s.status === 'visited');
    const last = [...visited].sort((a, b) => String(b.arrived_at).localeCompare(String(a.arrived_at)))[0];
    const stats = tourStats(db, tour.id);
    const card = db.get('SELECT lines, blackout FROM bingo_cards WHERE tour_id = ? AND user_id = ?', [tour.id, actor.id]);
    const trivia = db.get('SELECT COUNT(*) AS answered, COALESCE(SUM(correct), 0) AS correct FROM trivia_answers WHERE tour_id = ? AND user_id = ?', [
      tour.id,
      actor.id,
    ]);
    const b = baubleState(db, tour, actor.id);
    const peoplesChoice = stats.awards.find((a) => a.title === "People's Choice");
    res.json({
      tour: { ...tour, is_active: tour.id === activeTourId() },
      baubles: {
        revealed: b.revealed,
        canPick: b.canPick,
        mine: b.mine,
        picked: b.picked.length,
        eligible: b.eligible.length,
        allPicked: b.allPicked,
        winners: peoplesChoice ? peoplesChoice.stops : null,
      },
      participants,
      progress: stops.map((s) => s.status),
      next: pick(next),
      last: pick(last),
      unrated: visited.filter((s) => !s.mine).map(pick),
      players: stats.players.slice(0, 5),
      best: stats.displays[0] || null,
      bingo: card || { lines: 0, blackout: 0 },
      trivia,
    });
  });

  // ------------------------------------------------- Leaderboard/history ----

  router.get('/tours/:id/leaderboard', requireUser, (req, res) => {
    res.json({ ...tourStats(db, Number(req.params.id)), points: POINTS });
  });

  router.post('/tours/:id/bonus', requireAdmin, (req, res) => {
    const tour = getTour(db, req.params.id);
    const userId = integer(req.body?.userId, { name: 'Player', required: true });
    const amount = integer(req.body?.amount, { name: 'Points', min: -100, max: 100, required: true });
    const reason = text(req.body?.reason, { name: 'Reason', max: 100, required: true });
    if (!db.get('SELECT id FROM users WHERE id = ?', [userId])) throw new HttpError(404, 'Player not found');
    db.run('INSERT OR IGNORE INTO tour_participants (tour_id, user_id) VALUES (?, ?)', [tour.id, userId]);
    db.run('INSERT INTO bonus_points (tour_id, user_id, amount, reason) VALUES (?, ?, ?, ?)', [tour.id, userId, amount, reason]);
    res.status(201).json({ ok: true });
  });

  router.delete('/bonus/:id', requireAdmin, (req, res) => {
    db.run('DELETE FROM bonus_points WHERE id = ?', [Number(req.params.id)]);
    res.json({ ok: true });
  });

  router.get('/history', requireUser, (_req, res) => {
    const tours = db.all('SELECT * FROM tours ORDER BY year DESC, id DESC');
    const hall = new Map();
    const out = tours.map((t) => {
      const stats = tourStats(db, t.id);
      const champions = stats.players.filter((p) => p.rank === 1 && p.total > 0);
      for (const p of stats.players) {
        const h = hall.get(p.user.id) || { user: p.user, tours: 0, points: 0, wins: 0, awards: 0 };
        h.tours++;
        h.points += p.total;
        if (champions.some((c) => c.user.id === p.user.id)) h.wins++;
        hall.set(p.user.id, h);
      }
      for (const a of stats.awards) {
        if (a.type !== 'user') continue;
        for (const w of a.winners) {
          const h = hall.get(w.id);
          if (h) h.awards++;
        }
      }
      return {
        ...tourListRow(t),
        best: stats.displays[0] ? { name: stats.displays[0].name, avg: stats.displays[0].avg, stop_id: stats.displays[0].stop_id } : null,
        champions: champions.map((c) => ({ user: c.user, total: c.total })),
        photos: db.get('SELECT COUNT(*) AS n FROM photos WHERE tour_id = ?', [t.id]).n,
      };
    });
    const hallOfFame = [...hall.values()].sort((a, b) => b.wins - a.wins || b.awards - a.awards || b.points - a.points);
    res.json({ tours: out, hallOfFame });
  });

  router.get('/users/:id/profile', requireUser, (req, res) => {
    const user = db.get('SELECT * FROM users WHERE id = ?', [Number(req.params.id)]);
    if (!user) throw new HttpError(404, 'Player not found');
    const tours = db.all(
      `SELECT t.* FROM tours t JOIN tour_participants tp ON tp.tour_id = t.id
       WHERE tp.user_id = ? ORDER BY t.year DESC, t.id DESC`,
      [user.id],
    );
    const years = tours.map((t) => {
      const stats = tourStats(db, t.id);
      const me = stats.players.find((p) => p.user.id === user.id);
      const given = db.get(
        `SELECT COUNT(*) AS n, AVG(r.overall) AS avg FROM ratings r JOIN stops s ON s.id = r.stop_id
         WHERE s.tour_id = ? AND r.user_id = ?`,
        [t.id, user.id],
      );
      // A Golden Bauble stays secret until that tour's ceremony.
      const golden = t.baubles_revealed
        ? db.get(
            `SELECT p.name, s.id AS stop_id FROM golden_baubles g JOIN stops s ON s.id = g.stop_id
             JOIN places p ON p.id = s.place_id WHERE g.tour_id = ? AND g.user_id = ?`,
            [t.id, user.id],
          )
        : null;
      const favourite = db.get(
        `SELECT p.name, s.id AS stop_id, r.overall FROM ratings r JOIN stops s ON s.id = r.stop_id JOIN places p ON p.id = s.place_id
         WHERE s.tour_id = ? AND r.user_id = ? AND s.revealed = 1 ORDER BY r.overall DESC LIMIT 1`,
        [t.id, user.id],
      );
      return {
        tour: { id: t.id, year: t.year, name: t.name, status: t.status },
        rank: me?.rank ?? null,
        of: stats.players.length,
        total: me?.total ?? 0,
        breakdown: me?.breakdown ?? null,
        ratings: given.n,
        avgGiven: given.avg == null ? null : Math.round(given.avg * 10) / 10,
        golden: golden || null,
        favourite: favourite || null,
        awards: stats.awards
          .filter((a) => a.type === 'user' && a.winners.some((w) => w.id === user.id))
          .map((a) => ({ emoji: a.emoji, title: a.title, detail: a.detail })),
      };
    });
    res.json({ user: publicUser(user), years });
  });

  // ------------------------------------------------------------ Export ----

  router.get('/export', requireAdmin, (_req, res) => {
    const tables = [
      'tours', 'tour_participants', 'places', 'stops', 'ratings', 'photos', 'bingo_cards',
      'challenges', 'challenge_entries', 'trivia_answers', 'spots', 'bonus_points', 'golden_baubles', 'settings',
    ];
    const dump = { exported_at: new Date().toISOString(), version: 2 };
    dump.users = db.all('SELECT id, name, avatar, color, is_admin, active, created_at FROM users');
    for (const t of tables) dump[t] = db.all(`SELECT * FROM ${t}`);
    res.set('Content-Disposition', `attachment; filename="lights-tour-backup-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json(dump);
  });

  // Keep this in sync with what playerPoints() counts.
  router.get('/points', requireUser, (_req, res) => res.json({ points: POINTS }));
}
