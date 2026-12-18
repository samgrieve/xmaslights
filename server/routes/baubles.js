import { HttpError, requireAdmin, requireUser } from '../auth.js';
import { baubleState, ensureParticipant, getParticipants, getTour } from '../logic.js';
import { actorFor, integer } from './helpers.js';

// The Golden Bauble ceremony: everyone secretly picks their favourite house
// from the ones they scored, then the picks are revealed together. Picking is
// still allowed after a tour is marked finished, so the ceremony can happen
// over hot chocolate at home.
export default function baubleRoutes(router, { db }) {
  function options(tourId, userId) {
    return db.all(
      `SELECT s.id AS stop_id, s.position, p.name, p.address, r.overall AS my_overall
       FROM ratings r JOIN stops s ON s.id = r.stop_id JOIN places p ON p.id = s.place_id
       WHERE s.tour_id = ? AND r.user_id = ?
       ORDER BY r.overall DESC, s.position, s.id`,
      [tourId, userId],
    );
  }

  function payload(tour, actor) {
    const order = db.all('SELECT id FROM stops WHERE tour_id = ? ORDER BY position, id', [tour.id]).map((s) => s.id);
    return {
      tour: { id: tour.id, name: tour.name, year: tour.year, status: tour.status },
      participants: getParticipants(db, tour.id),
      options: options(tour.id, actor.id).map((o) => ({ ...o, number: order.indexOf(o.stop_id) + 1 })),
      stopsLeft: db.get("SELECT COUNT(*) AS n FROM stops WHERE tour_id = ? AND status = 'todo'", [tour.id]).n,
      ...baubleState(db, tour, actor.id),
    };
  }

  router.get('/tours/:id/baubles', requireUser, (req, res) => {
    const tour = getTour(db, req.params.id);
    res.json(payload(tour, actorFor(db, req)));
  });

  router.put('/tours/:id/baubles', requireUser, (req, res) => {
    const tour = getTour(db, req.params.id);
    const actor = actorFor(db, req);
    if (tour.baubles_revealed) throw new HttpError(409, 'The Golden Baubles have already been revealed');
    const stopId = integer(req.body?.stopId, { name: 'House' });
    db.tx(() => {
      if (stopId == null) {
        db.run('DELETE FROM golden_baubles WHERE tour_id = ? AND user_id = ?', [tour.id, actor.id]);
        return;
      }
      const ok = db.get(
        `SELECT 1 FROM ratings r JOIN stops s ON s.id = r.stop_id WHERE s.id = ? AND s.tour_id = ? AND r.user_id = ?`,
        [stopId, tour.id, actor.id],
      );
      if (!ok) throw new HttpError(400, 'You can only give your Golden Bauble to a house you scored');
      ensureParticipant(db, tour.id, actor.id);
      db.run(
        `INSERT INTO golden_baubles (tour_id, user_id, stop_id) VALUES (?, ?, ?)
         ON CONFLICT(tour_id, user_id) DO UPDATE SET stop_id = excluded.stop_id, created_at = datetime('now')`,
        [tour.id, actor.id, stopId],
      );
    });
    res.json(payload(getTour(db, tour.id), actor));
  });

  // Anyone can start the ceremony (the app asks for a confirm if someone
  // hasn't picked yet).
  router.post('/tours/:id/baubles/reveal', requireUser, (req, res) => {
    const tour = getTour(db, req.params.id);
    const { n } = db.get('SELECT COUNT(*) AS n FROM golden_baubles WHERE tour_id = ?', [tour.id]);
    if (!n) throw new HttpError(400, 'Nobody has picked a Golden Bauble yet');
    db.run('UPDATE tours SET baubles_revealed = 1 WHERE id = ?', [tour.id]);
    res.json(payload(getTour(db, tour.id), actorFor(db, req)));
  });

  // Undo an accidental reveal so people can change their picks.
  router.post('/tours/:id/baubles/hide', requireAdmin, (req, res) => {
    const tour = getTour(db, req.params.id);
    db.run('UPDATE tours SET baubles_revealed = 0 WHERE id = ?', [tour.id]);
    res.json(payload(getTour(db, tour.id), actorFor(db, req)));
  });
}
