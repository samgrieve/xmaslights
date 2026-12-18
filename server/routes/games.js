import { HttpError, requireUser } from '../auth.js';
import { POINTS, SPOT_ITEMS } from '../content/defaults.js';
import { JOKES, TRIVIA, WOULD_YOU_RATHER } from '../content/trivia.js';
import {
  assertTourOpen,
  bingoLines,
  ensureParticipant,
  getParticipants,
  getTour,
  newBingoCard,
  seededRandom,
  shuffle,
} from '../logic.js';
import { actorFor, integer, text } from './helpers.js';

export default function gameRoutes(router, { db }) {
  // ------------------------------------------------------------ Bingo ----

  function loadCard(tour, userId, create) {
    let row = db.get('SELECT * FROM bingo_cards WHERE tour_id = ? AND user_id = ?', [tour.id, userId]);
    if (!row && create) {
      const { cells, marked } = newBingoCard(tour.bingo_items);
      db.run('INSERT INTO bingo_cards (tour_id, user_id, cells, marked) VALUES (?, ?, ?, ?)', [
        tour.id,
        userId,
        JSON.stringify(cells),
        JSON.stringify(marked),
      ]);
      row = db.get('SELECT * FROM bingo_cards WHERE tour_id = ? AND user_id = ?', [tour.id, userId]);
    }
    if (!row) return null;
    const marked = JSON.parse(row.marked);
    return {
      cells: JSON.parse(row.cells),
      marked,
      lines: row.lines,
      blackout: !!row.blackout,
      winningCells: [...new Set(bingoLines(marked).flat())],
      first_line_at: row.first_line_at,
    };
  }

  router.get('/tours/:id/bingo', requireUser, (req, res) => {
    const tour = getTour(db, req.params.id);
    const actor = actorFor(db, req);
    const card = loadCard(tour, actor.id, tour.status !== 'finished');
    const participants = getParticipants(db, tour.id);
    const cards = db.all('SELECT * FROM bingo_cards WHERE tour_id = ?', [tour.id]);
    const first = cards
      .filter((c) => c.lines > 0 && c.first_line_at)
      .sort((a, b) => a.first_line_at.localeCompare(b.first_line_at))[0];
    const players = participants.map((u) => {
      const c = cards.find((x) => x.user_id === u.id);
      return {
        user: u,
        marked: c ? JSON.parse(c.marked).filter(Boolean).length - 1 : 0,
        lines: c?.lines ?? 0,
        blackout: !!c?.blackout,
        first: first?.user_id === u.id,
      };
    });
    res.json({ tour, card, players, points: POINTS });
  });

  router.post('/tours/:id/bingo/toggle', requireUser, (req, res) => {
    const tour = getTour(db, req.params.id);
    assertTourOpen(tour);
    const actor = actorFor(db, req);
    const index = integer(req.body?.index, { name: 'Square', min: 0, max: 24, required: true });
    if (index === 12) throw new HttpError(400, 'The free square is always yours!');
    const result = db.tx(() => {
      ensureParticipant(db, tour.id, actor.id);
      const card = loadCard(tour, actor.id, true);
      const before = card.lines;
      card.marked[index] = !card.marked[index];
      const lines = bingoLines(card.marked).length;
      const blackout = card.marked.every(Boolean);
      let firstLineAt = card.first_line_at;
      if (lines > 0 && !firstLineAt) firstLineAt = new Date().toISOString();
      if (lines === 0) firstLineAt = null;
      db.run('UPDATE bingo_cards SET marked = ?, lines = ?, blackout = ?, first_line_at = ? WHERE tour_id = ? AND user_id = ?', [
        JSON.stringify(card.marked),
        lines,
        blackout,
        firstLineAt,
        tour.id,
        actor.id,
      ]);
      return { newLines: Math.max(0, lines - before), blackout };
    });
    res.json({ ...result, card: loadCard(tour, actor.id, false) });
  });

  router.post('/tours/:id/bingo/new', requireUser, (req, res) => {
    const tour = getTour(db, req.params.id);
    assertTourOpen(tour);
    const actor = actorFor(db, req);
    const card = loadCard(tour, actor.id, false);
    if (card && card.lines > 0) throw new HttpError(409, "You've already got a bingo line — no swapping cards now!");
    db.run('DELETE FROM bingo_cards WHERE tour_id = ? AND user_id = ?', [tour.id, actor.id]);
    res.json({ card: loadCard(tour, actor.id, true) });
  });

  // ----------------------------------------------------------- Trivia ----

  const triviaById = new Map(TRIVIA.map((q) => [q.id, q]));
  const choicesFor = (q, userId) => shuffle([q.a, ...q.w], seededRandom(`${q.id}:${userId}`));

  router.get('/tours/:id/trivia', requireUser, (req, res) => {
    const tour = getTour(db, req.params.id);
    const actor = actorFor(db, req);
    const answers = db.all('SELECT question_id, correct FROM trivia_answers WHERE tour_id = ? AND user_id = ?', [tour.id, actor.id]);
    const answered = new Set(answers.map((a) => a.question_id));
    // Each player gets their own fixed order, so reloading doesn't skip a hard one.
    const order = shuffle(TRIVIA, seededRandom(`trivia:${tour.id}:${actor.id}`));
    const next = order.find((q) => !answered.has(q.id));
    const participants = getParticipants(db, tour.id);
    const totals = db.all(
      'SELECT user_id, COUNT(*) AS answered, SUM(correct) AS correct FROM trivia_answers WHERE tour_id = ? GROUP BY user_id',
      [tour.id],
    );
    res.json({
      question: next ? { id: next.id, q: next.q, choices: choicesFor(next, actor.id) } : null,
      answered: answers.length,
      correct: answers.filter((a) => a.correct).length,
      total: TRIVIA.length,
      players: participants.map((u) => {
        const t = totals.find((x) => x.user_id === u.id);
        return { user: u, answered: t?.answered ?? 0, correct: t?.correct ?? 0 };
      }),
      points: POINTS,
    });
  });

  router.post('/tours/:id/trivia/answer', requireUser, (req, res) => {
    const tour = getTour(db, req.params.id);
    assertTourOpen(tour);
    const actor = actorFor(db, req);
    const q = triviaById.get(String(req.body?.questionId));
    if (!q) throw new HttpError(404, 'Question not found');
    const choice = text(req.body?.choice, { name: 'Answer', max: 200, required: true });
    const correct = choice === q.a;
    const inserted = db.tx(() => {
      ensureParticipant(db, tour.id, actor.id);
      return db.run(
        'INSERT OR IGNORE INTO trivia_answers (tour_id, user_id, question_id, choice, correct) VALUES (?, ?, ?, ?, ?)',
        [tour.id, actor.id, q.id, choice, correct],
      ).changes;
    });
    if (!inserted) throw new HttpError(409, 'You already answered that one!');
    res.json({ correct, answer: q.a, fact: q.fact || null });
  });

  // ---------------------------------------------------------- Spotter ----

  router.get('/tours/:id/spots', requireUser, (req, res) => {
    const tour = getTour(db, req.params.id);
    const participants = getParticipants(db, tour.id);
    const rows = db.all('SELECT user_id, item, count FROM spots WHERE tour_id = ?', [tour.id]);
    const counts = {};
    for (const r of rows) {
      counts[r.user_id] ??= {};
      counts[r.user_id][r.item] = r.count;
    }
    res.json({ items: SPOT_ITEMS, participants, counts });
  });

  router.post('/tours/:id/spots', requireUser, (req, res) => {
    const tour = getTour(db, req.params.id);
    assertTourOpen(tour);
    const actor = actorFor(db, req);
    const item = String(req.body?.item ?? '');
    if (!SPOT_ITEMS.some((s) => s.key === item)) throw new HttpError(400, 'Unknown thing to spot');
    const delta = req.body?.delta === -1 ? -1 : 1;
    db.tx(() => {
      ensureParticipant(db, tour.id, actor.id);
      db.run(
        `INSERT INTO spots (tour_id, user_id, item, count) VALUES (?, ?, ?, MAX(0, ?))
         ON CONFLICT(tour_id, user_id, item) DO UPDATE SET count = MAX(0, count + ?)`,
        [tour.id, actor.id, item, delta, delta],
      );
    });
    const row = db.get('SELECT count FROM spots WHERE tour_id = ? AND user_id = ? AND item = ?', [tour.id, actor.id, item]);
    res.json({ count: row.count });
  });

  // ------------------------------------------------- Jokes and more ----

  router.get('/fun', requireUser, (_req, res) => {
    res.json({ jokes: JOKES, wouldYouRather: WOULD_YOU_RATHER });
  });
}
