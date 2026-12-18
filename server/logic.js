import crypto from 'node:crypto';
import { HttpError, publicUser } from './auth.js';
import { POINTS } from './content/defaults.js';

export const STOP_STATUSES = ['todo', 'visited', 'skipped'];
export const TOUR_STATUSES = ['planning', 'active', 'finished'];

export function parseTour(row) {
  if (!row) return null;
  return {
    id: row.id,
    year: row.year,
    name: row.name,
    status: row.status,
    source_url: row.source_url,
    notes: row.notes,
    geo_hint: row.geo_hint,
    categories: JSON.parse(row.categories),
    bingo_items: JSON.parse(row.bingo_items),
    baubles_revealed: !!row.baubles_revealed,
    created_at: row.created_at,
  };
}

export function getTour(db, id) {
  const tour = parseTour(db.get('SELECT * FROM tours WHERE id = ?', [Number(id)]));
  if (!tour) throw new HttpError(404, 'Tour not found');
  return tour;
}

// The first stop visited or scored means the tour has started.
export function markTourStarted(db, tour) {
  if (tour.status === 'planning') db.run("UPDATE tours SET status = 'active' WHERE id = ?", [tour.id]);
}

export function assertTourOpen(tour) {
  if (tour.status === 'finished') {
    throw new HttpError(409, 'This tour is finished. An admin can reopen it from the tour settings.');
  }
}

export function getParticipants(db, tourId) {
  return db
    .all(
      `SELECT u.* FROM tour_participants tp JOIN users u ON u.id = tp.user_id
       WHERE tp.tour_id = ? ORDER BY u.name COLLATE NOCASE`,
      [tourId],
    )
    .map(publicUser);
}

export function ensureParticipant(db, tourId, userId) {
  db.run('INSERT OR IGNORE INTO tour_participants (tour_id, user_id) VALUES (?, ?)', [tourId, userId]);
}

export function getStopRow(db, stopId) {
  const row = db.get(
    `SELECT s.*, p.name, p.address, p.lat, p.lng FROM stops s JOIN places p ON p.id = s.place_id WHERE s.id = ?`,
    [Number(stopId)],
  );
  if (!row) throw new HttpError(404, 'Stop not found');
  return row;
}

// Normalises an address so "12 Holly St." and "12 holly street" match.
export function addressKey(address) {
  if (!address) return null;
  const words = String(address)
    .toLowerCase()
    .replace(/[.,#'’]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ');
  const abbrev = {
    street: 'st', road: 'rd', avenue: 'ave', av: 'ave', drive: 'dr', lane: 'ln', court: 'ct',
    place: 'pl', crescent: 'cres', close: 'cl', boulevard: 'blvd', terrace: 'tce', parade: 'pde',
    highway: 'hwy', circle: 'cir', way: 'wy', grove: 'gr', square: 'sq',
  };
  const key = words.map((w) => abbrev[w] || w).join(' ');
  return key || null;
}

// Small deterministic random generator so a player's trivia order and bingo
// card don't change on reload.
export function seededRandom(seedText) {
  let h = crypto.createHash('sha256').update(String(seedText)).digest().readUInt32LE(0);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(list, rand = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------------------------------------------------------------- Bingo ----

export const BINGO_FREE = '⭐ FREE ⭐';
const BINGO_LINES = (() => {
  const lines = [];
  for (let r = 0; r < 5; r++) lines.push([0, 1, 2, 3, 4].map((c) => r * 5 + c));
  for (let c = 0; c < 5; c++) lines.push([0, 1, 2, 3, 4].map((r) => r * 5 + c));
  lines.push([0, 6, 12, 18, 24], [4, 8, 12, 16, 20]);
  return lines;
})();

export function newBingoCard(items) {
  const picked = shuffle(items).slice(0, 24);
  const cells = [...picked.slice(0, 12), BINGO_FREE, ...picked.slice(12)];
  const marked = cells.map((_, i) => i === 12);
  return { cells, marked };
}

export function bingoLines(marked) {
  return BINGO_LINES.filter((line) => line.every((i) => marked[i]));
}

// --------------------------------------------------------------- Scores ----

function roundTo(n, dp = 1) {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
}

function mean(nums) {
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
}

function stdDev(nums) {
  const m = mean(nums);
  if (m == null || nums.length < 2) return 0;
  return Math.sqrt(mean(nums.map((n) => (n - m) ** 2)));
}

// Points for every participant on a tour, with a breakdown by game.
export function playerPoints(db, tourId) {
  const participants = getParticipants(db, tourId);
  const byId = new Map(
    participants.map((u) => [
      u.id,
      { user: u, total: 0, breakdown: { judging: 0, bingo: 0, challenges: 0, trivia: 0, bonus: 0 } },
    ]),
  );
  const add = (userId, key, amount) => {
    const row = byId.get(userId);
    if (!row || !amount) return;
    row.breakdown[key] += amount;
    row.total += amount;
  };

  for (const r of db.all(
    `SELECT r.user_id, COUNT(*) AS n FROM ratings r JOIN stops s ON s.id = r.stop_id
     WHERE s.tour_id = ? GROUP BY r.user_id`,
    [tourId],
  )) add(r.user_id, 'judging', r.n * POINTS.rating);

  const cards = db.all('SELECT user_id, lines, blackout, first_line_at FROM bingo_cards WHERE tour_id = ?', [tourId]);
  const first = cards
    .filter((c) => c.lines > 0 && c.first_line_at)
    .sort((a, b) => a.first_line_at.localeCompare(b.first_line_at))[0];
  for (const c of cards) {
    add(c.user_id, 'bingo', c.lines * POINTS.bingoLine + (c.blackout ? POINTS.bingoBlackout : 0));
  }
  if (first) add(first.user_id, 'bingo', POINTS.bingoFirst);

  for (const r of db.all(
    `SELECT e.user_id, COUNT(*) AS n FROM challenge_entries e
     JOIN challenges c ON c.id = e.challenge_id JOIN stops s ON s.id = c.stop_id
     WHERE s.tour_id = ? AND c.kind = 'task' AND e.done = 1 GROUP BY e.user_id`,
    [tourId],
  )) add(r.user_id, 'challenges', r.n * POINTS.taskDone);

  for (const w of guessWinners(db, tourId)) {
    add(w.user_id, 'challenges', POINTS.guessWin + (w.exact ? POINTS.guessExact : 0));
  }

  for (const r of db.all(
    'SELECT user_id, SUM(correct) AS n FROM trivia_answers WHERE tour_id = ? GROUP BY user_id',
    [tourId],
  )) add(r.user_id, 'trivia', r.n * POINTS.triviaCorrect);

  for (const r of db.all('SELECT user_id, SUM(amount) AS n FROM bonus_points WHERE tour_id = ? GROUP BY user_id', [
    tourId,
  ])) add(r.user_id, 'bonus', r.n);

  const rows = [...byId.values()].sort((a, b) => b.total - a.total || a.user.name.localeCompare(b.user.name));
  let rank = 0;
  let last = null;
  rows.forEach((row, i) => {
    if (row.total !== last) rank = i + 1;
    last = row.total;
    row.rank = rank;
  });
  return rows;
}

// Winners of closed guessing challenges (ties all win).
export function guessWinners(db, tourId, challengeId = null) {
  const challenges = db.all(
    `SELECT c.id, c.answer FROM challenges c JOIN stops s ON s.id = c.stop_id
     WHERE s.tour_id = ? AND c.kind = 'guess' AND c.status = 'closed' AND c.answer IS NOT NULL
     ${challengeId ? 'AND c.id = ?' : ''}`,
    challengeId ? [tourId, challengeId] : [tourId],
  );
  const winners = [];
  for (const c of challenges) {
    const entries = db.all('SELECT user_id, guess FROM challenge_entries WHERE challenge_id = ? AND guess IS NOT NULL', [
      c.id,
    ]);
    if (!entries.length) continue;
    const best = Math.min(...entries.map((e) => Math.abs(e.guess - c.answer)));
    for (const e of entries) {
      if (Math.abs(e.guess - c.answer) === best) {
        winners.push({ challenge_id: c.id, user_id: e.user_id, exact: best === 0 });
      }
    }
  }
  return winners;
}

// ------------------------------------------------------ Golden Baubles ----

// Everyone gets one Golden Bauble per tour for their favourite house. Picks
// stay secret until the ceremony reveals them all together.
export function baubleState(db, tour, actorId) {
  const participants = getParticipants(db, tour.id);
  const raters = new Set(
    db
      .all('SELECT DISTINCT r.user_id FROM ratings r JOIN stops s ON s.id = r.stop_id WHERE s.tour_id = ?', [tour.id])
      .map((r) => r.user_id),
  );
  // Only people who scored at least one house can pick, so nobody waits on
  // someone who stayed at home.
  const eligible = participants.filter((p) => raters.has(p.id)).map((p) => p.id);
  const picks = db.all(
    `SELECT g.user_id, g.stop_id, p.name, p.id AS place_id FROM golden_baubles g
     JOIN stops s ON s.id = g.stop_id JOIN places p ON p.id = s.place_id JOIN users u ON u.id = g.user_id
     WHERE g.tour_id = ? ORDER BY u.name COLLATE NOCASE`,
    [tour.id],
  );
  const picked = picks.map((p) => p.user_id);
  const mine = picks.find((p) => p.user_id === actorId);
  const revealed = !!tour.baubles_revealed;
  const result = revealed ? peoplesChoice(db, tour.id, picks) : null;

  return {
    revealed,
    eligible,
    picked,
    allPicked: eligible.length > 0 && eligible.every((id) => picked.includes(id)),
    canPick: raters.has(actorId),
    mine: mine ? { stop_id: mine.stop_id, name: mine.name } : null,
    picks: revealed ? picks.map((p) => ({ user_id: p.user_id, stop_id: p.stop_id, name: p.name })) : null,
    tally: result?.tally ?? null,
    winners: result?.winners ?? null,
    tie: result?.tie ?? null,
  };
}

// Counts the Golden Baubles per house and crowns the People's Choice. A tie
// goes to the house with the higher average score from the judges. Scores
// that are still secret can't settle it, so the tie stands until that stop's
// scores are revealed. Level averages mean joint winners.
export function peoplesChoice(db, tourId, picks = null) {
  picks ??= db.all(
    `SELECT g.user_id, g.stop_id, p.name, p.id AS place_id FROM golden_baubles g
     JOIN stops s ON s.id = g.stop_id JOIN places p ON p.id = s.place_id JOIN users u ON u.id = g.user_id
     WHERE g.tour_id = ? ORDER BY u.name COLLATE NOCASE`,
    [tourId],
  );
  // The same average the Displays table shows: revealed scores only.
  const avgs = new Map(
    db
      .all(
        `SELECT r.stop_id, AVG(r.overall) AS avg FROM ratings r JOIN stops s ON s.id = r.stop_id
         WHERE s.tour_id = ? AND s.revealed = 1 GROUP BY r.stop_id`,
        [tourId],
      )
      .map((r) => [r.stop_id, roundTo(r.avg, 2)]),
  );
  const byStop = new Map();
  for (const p of picks) {
    const row = byStop.get(p.stop_id) || {
      stop_id: p.stop_id,
      place_id: p.place_id,
      name: p.name,
      count: 0,
      from: [],
      avg: avgs.get(p.stop_id) ?? null,
    };
    row.count++;
    row.from.push(p.user_id);
    byStop.set(p.stop_id, row);
  }
  const tally = [...byStop.values()].sort(
    (a, b) => b.count - a.count || (b.avg ?? -1) - (a.avg ?? -1) || a.name.localeCompare(b.name),
  );
  if (!tally.length) return { tally, winners: [], tie: null };

  const tied = tally.filter((t) => t.count === tally[0].count);
  if (tied.length === 1) return { tally, winners: tied, tie: null };
  const brief = (t) => ({ stop_id: t.stop_id, name: t.name, avg: t.avg });
  const secret = tied.filter((t) => t.avg == null);
  if (secret.length) {
    return { tally, winners: tied, tie: { tied: tied.map(brief), outcome: 'secret', secret: secret.map(brief) } };
  }
  const best = Math.max(...tied.map((t) => t.avg));
  const winners = tied.filter((t) => t.avg === best);
  return {
    tally,
    winners,
    tie: { tied: tied.map(brief), outcome: winners.length === 1 ? 'scores' : 'level', secret: [] },
  };
}

function peoplesChoiceDetail({ winners, tie }) {
  const n = winners[0].count;
  const baubles = `${n} Golden Bauble${n > 1 ? 's' : ''}`;
  const names = (list) => list.map((t) => t.name).join(' and ');
  if (!tie) return baubles;
  if (tie.outcome === 'scores') {
    const others = tie.tied.filter((t) => t.stop_id !== winners[0].stop_id);
    // 7.33 v 7.28 would both say 7.3, so show more detail when it's that close.
    const dp = new Set(tie.tied.map((t) => t.avg.toFixed(1))).size < new Set(tie.tied.map((t) => t.avg)).size ? 2 : 1;
    return `${baubles}, tied with ${names(others)}. Won on the judges' scores: ${tie.tied.map((t) => t.avg.toFixed(dp)).join(' v ')}`;
  }
  if (tie.outcome === 'level') return `${baubles} each, and the judges' scores were level too!`;
  return `${baubles} each. Reveal the scores at ${names(tie.secret)} to break the tie`;
}

// Rankings of displays and the fun end-of-night awards for one tour. Only
// revealed scores count, so nothing secret leaks through the leaderboard.
export function tourStats(db, tourId) {
  const tour = getTour(db, tourId);
  const players = playerPoints(db, tourId);
  const userById = new Map(players.map((p) => [p.user.id, p.user]));

  const stops = db.all(
    `SELECT s.id, s.position, s.status, s.revealed, s.place_id, p.name, p.address
     FROM stops s JOIN places p ON p.id = s.place_id WHERE s.tour_id = ? ORDER BY s.position, s.id`,
    [tourId],
  );
  const ratings = db.all(
    `SELECT r.* FROM ratings r JOIN stops s ON s.id = r.stop_id WHERE s.tour_id = ? AND s.revealed = 1`,
    [tourId],
  );
  // Golden Baubles only count once the ceremony has revealed them.
  const choice = tour.baubles_revealed ? peoplesChoice(db, tourId) : null;
  const goldenByStop = new Map((choice?.tally ?? []).map((t) => [t.stop_id, t.count]));
  const ratingsByStop = new Map();
  for (const r of ratings) {
    r.scores = JSON.parse(r.scores);
    if (!ratingsByStop.has(r.stop_id)) ratingsByStop.set(r.stop_id, []);
    ratingsByStop.get(r.stop_id).push(r);
  }

  const displays = stops
    .filter((s) => ratingsByStop.has(s.id))
    .map((s) => {
      const rs = ratingsByStop.get(s.id);
      const categories = {};
      for (const c of tour.categories) {
        const vals = rs.map((r) => r.scores[c.key]).filter((v) => typeof v === 'number');
        categories[c.key] = vals.length ? roundTo(mean(vals)) : null;
      }
      return {
        stop_id: s.id,
        place_id: s.place_id,
        position: s.position,
        name: s.name,
        address: s.address,
        avg: roundTo(mean(rs.map((r) => r.overall)), 2),
        count: rs.length,
        golden: goldenByStop.get(s.id) || 0,
        spread: stdDev(rs.map((r) => r.overall)),
        categories,
      };
    })
    .sort((a, b) => b.avg - a.avg || b.golden - a.golden);
  displays.forEach((d, i) => (d.rank = i + 1));

  const awards = [];
  const userAward = (emoji, title, userIds, detail) => {
    const winners = userIds.map((id) => userById.get(id)).filter(Boolean);
    if (winners.length) awards.push({ emoji, title, type: 'user', winners, detail });
  };
  const stopAward = (emoji, title, list, detail) => {
    const winners = (Array.isArray(list) ? list : [list]).filter(Boolean);
    if (winners.length) {
      awards.push({
        emoji,
        title,
        type: 'stop',
        stops: winners.map((d) => ({ id: d.stop_id ?? d.id, name: d.name, place_id: d.place_id })),
        detail,
      });
    }
  };

  stopAward('🏆', 'Best Display', displays[0], displays[0] && `${displays[0].avg.toFixed(1)} average from ${displays[0].count} judge${displays[0].count > 1 ? 's' : ''}`);

  if (choice?.winners.length) {
    stopAward('🏅', "People's Choice", choice.winners, peoplesChoiceDetail(choice));
  }

  for (const c of tour.categories) {
    const best = [...displays].filter((d) => d.categories[c.key] != null).sort((a, b) => b.categories[c.key] - a.categories[c.key])[0];
    if (best && displays.length > 1) stopAward(c.emoji, `Best for ${c.label}`, best, `${best.categories[c.key].toFixed(1)} for ${c.label.toLowerCase()}`);
  }

  const controversial = displays.filter((d) => d.count >= 2).sort((a, b) => b.spread - a.spread)[0];
  if (displays.length >= 2 && controversial && controversial.spread >= 1) {
    stopAward('🌶️', 'Most Controversial', controversial, 'The judges could not agree on this one!');
  }

  const champ = players.filter((p) => p.rank === 1 && p.total > 0);
  if (champ.length) {
    userAward('👑', 'Tour Champion', champ.map((p) => p.user.id), `${champ[0].total} points`);
  }

  // Judges: averages of what each person gave.
  const given = new Map();
  for (const r of ratings) {
    if (!given.has(r.user_id)) given.set(r.user_id, []);
    given.get(r.user_id).push(r.overall);
  }
  const judges = [...given.entries()]
    .filter(([, vals]) => vals.length >= 2)
    .map(([userId, vals]) => ({ userId, avg: mean(vals) }));
  if (judges.length >= 2) {
    const low = Math.min(...judges.map((j) => j.avg));
    const high = Math.max(...judges.map((j) => j.avg));
    if (high - low >= 0.1) {
      userAward('🧐', 'Toughest Critic', judges.filter((j) => j.avg === low).map((j) => j.userId), `Average score given: ${low.toFixed(1)}`);
      userAward('🥰', 'Most Generous Judge', judges.filter((j) => j.avg === high).map((j) => j.userId), `Average score given: ${high.toFixed(1)}`);
    }
  }

  // Hive mind: the two judges whose scores were closest.
  const ids = [...given.keys()];
  let bestPair = null;
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const diffs = [];
      for (const rs of ratingsByStop.values()) {
        const a = rs.find((r) => r.user_id === ids[i]);
        const b = rs.find((r) => r.user_id === ids[j]);
        if (a && b) diffs.push(Math.abs(a.overall - b.overall));
      }
      if (diffs.length >= 2) {
        const d = mean(diffs);
        if (!bestPair || d < bestPair.d) bestPair = { a: ids[i], b: ids[j], d };
      }
    }
  }
  if (bestPair) userAward('🧠', 'Hive Mind', [bestPair.a, bestPair.b], `Their scores were only ${bestPair.d.toFixed(1)} apart on average`);

  const topBy = (key, emoji, title, unit) => {
    const max = Math.max(0, ...players.map((p) => p.breakdown[key]));
    if (max > 0) userAward(emoji, title, players.filter((p) => p.breakdown[key] === max).map((p) => p.user.id), `${max} ${unit}`);
  };
  topBy('trivia', '🤓', 'Trivia Whiz', 'trivia points');
  topBy('bingo', '🎱', 'Bingo Boss', 'bingo points');

  const guessCounts = new Map();
  for (const w of guessWinners(db, tourId)) guessCounts.set(w.user_id, (guessCounts.get(w.user_id) || 0) + 1);
  if (guessCounts.size) {
    const max = Math.max(...guessCounts.values());
    userAward('🎯', 'Guess Master', [...guessCounts].filter(([, n]) => n === max).map(([id]) => id), `${max} closest guess${max > 1 ? 'es' : ''}`);
  }

  const spotTotals = db.all('SELECT user_id, SUM(count) AS n FROM spots WHERE tour_id = ? GROUP BY user_id', [tourId]);
  const maxSpots = Math.max(0, ...spotTotals.map((s) => s.n));
  if (maxSpots > 0) {
    userAward('🦅', 'Eagle Eye', spotTotals.filter((s) => s.n === maxSpots).map((s) => s.user_id), `${maxSpots} things spotted`);
  }

  const bonus = db
    .all('SELECT * FROM bonus_points WHERE tour_id = ? ORDER BY created_at DESC, id DESC', [tourId])
    .map((b) => ({ ...b, user: userById.get(b.user_id) || null }));

  return {
    tour,
    players,
    displays,
    awards,
    bonus,
    totals: {
      stops: stops.length,
      visited: stops.filter((s) => s.status === 'visited').length,
      skipped: stops.filter((s) => s.status === 'skipped').length,
    },
  };
}
