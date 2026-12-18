import {
  HttpError,
  createSession,
  destroySession,
  hashSecret,
  publicUser,
  requireAdmin,
  requireUser,
  verifySecret,
} from '../auth.js';
import { AVATARS, COLORS } from '../content/defaults.js';
import { avatar, color, integer, text, validateSecret } from './helpers.js';

export default function peopleRoutes(router, { db, throttle }) {
  const userCount = () => db.get('SELECT COUNT(*) AS n FROM users').n;

  router.get('/bootstrap', (req, res) => {
    res.json({
      needsSetup: userCount() === 0,
      appName: db.getSetting('app_name', 'Christmas Lights Tour'),
      user: publicUser(req.user),
      activeTourId: Number(db.getSetting('active_tour_id')) || null,
      avatars: AVATARS,
      colors: COLORS,
      // The deployed commit (deploy.sh passes it in as a build arg).
      version: process.env.GIT_SHA && process.env.GIT_SHA !== 'dev' ? process.env.GIT_SHA : null,
    });
  });

  // First run only: create the first grown-up account.
  router.post('/setup', async (req, res) => {
    const body = req.body ?? {};
    const name = text(body.name, { name: 'Name', max: 40, required: true });
    const secret = validateSecret(body.password, true);
    const appName = text(body.appName, { name: 'Tour name', max: 60 }) || 'Christmas Lights Tour';
    const hash = await hashSecret(secret);
    const user = db.tx(() => {
      if (userCount() > 0) throw new HttpError(409, 'Setup has already been done');
      const { lastInsertRowid } = db.run(
        'INSERT INTO users (name, avatar, color, secret_hash, is_admin) VALUES (?, ?, ?, ?, 1)',
        [name, avatar(body.avatar) || '🎅', color(body.color) || '#e63946', hash],
      );
      db.setSetting('app_name', appName);
      return db.get('SELECT * FROM users WHERE id = ?', [lastInsertRowid]);
    });
    createSession(db, res, req, user.id);
    res.status(201).json({ user: publicUser(user) });
  });

  router.get('/login-users', (_req, res) => {
    const users = db.all('SELECT * FROM users WHERE active = 1 ORDER BY is_admin DESC, name COLLATE NOCASE');
    res.json({ users: users.map(publicUser) });
  });

  router.post('/login', async (req, res) => {
    const body = req.body ?? {};
    const userId = integer(body.userId, { name: 'Player', required: true });
    const wait = throttle.check(req.ip, userId);
    if (wait) throw new HttpError(429, `Too many tries. Have a hot chocolate and try again in ${Math.ceil(wait / 60)} min.`);
    const user = db.get('SELECT * FROM users WHERE id = ? AND active = 1', [userId]);
    const ok = user && (await verifySecret(String(body.secret ?? ''), user.secret_hash));
    if (!ok) {
      throttle.fail(req.ip, userId);
      throw new HttpError(401, user?.is_admin ? 'Wrong password' : 'Wrong PIN — try again!');
    }
    throttle.reset(req.ip, userId);
    createSession(db, res, req, user.id);
    res.json({ user: publicUser(user) });
  });

  router.post('/logout', (req, res) => {
    destroySession(db, req, res);
    res.json({ ok: true });
  });

  router.get('/me', requireUser, (req, res) => res.json({ user: publicUser(req.user) }));

  // Players can change their own look.
  router.put('/me', requireUser, (req, res) => {
    const body = req.body ?? {};
    const a = avatar(body.avatar);
    const c = color(body.color);
    db.run('UPDATE users SET avatar = COALESCE(?, avatar), color = COALESCE(?, color) WHERE id = ?', [a, c, req.user.id]);
    res.json({ user: publicUser(db.get('SELECT * FROM users WHERE id = ?', [req.user.id])) });
  });

  router.get('/users', requireUser, (req, res) => {
    const rows = req.user.is_admin
      ? db.all('SELECT * FROM users ORDER BY active DESC, name COLLATE NOCASE')
      : db.all('SELECT * FROM users WHERE active = 1 ORDER BY name COLLATE NOCASE');
    res.json({ users: rows.map(publicUser) });
  });

  router.post('/users', requireAdmin, async (req, res) => {
    const body = req.body ?? {};
    const name = text(body.name, { name: 'Name', max: 40, required: true });
    const isAdmin = !!body.is_admin;
    const secret = validateSecret(body.secret, isAdmin);
    const hash = await hashSecret(secret);
    const { lastInsertRowid } = db.run(
      'INSERT INTO users (name, avatar, color, secret_hash, is_admin) VALUES (?, ?, ?, ?, ?)',
      [name, avatar(body.avatar) || '🧝', color(body.color) || '#06d6a0', hash, isAdmin],
    );
    // New people join the tour that's currently running.
    const activeTourId = Number(db.getSetting('active_tour_id')) || null;
    if (activeTourId && body.joinActiveTour !== false) {
      db.run('INSERT OR IGNORE INTO tour_participants (tour_id, user_id) VALUES (?, ?)', [activeTourId, lastInsertRowid]);
    }
    res.status(201).json({ user: publicUser(db.get('SELECT * FROM users WHERE id = ?', [lastInsertRowid])) });
  });

  router.put('/users/:id', requireAdmin, async (req, res) => {
    const body = req.body ?? {};
    const id = Number(req.params.id);
    const user = db.get('SELECT * FROM users WHERE id = ?', [id]);
    if (!user) throw new HttpError(404, 'Player not found');

    const isAdmin = body.is_admin == null ? !!user.is_admin : !!body.is_admin;
    const active = body.active == null ? !!user.active : !!body.active;
    const promoting = isAdmin && !user.is_admin;
    const hasSecret = body.secret != null && body.secret !== '';
    if (promoting && !hasSecret) throw new HttpError(400, 'Set a password (6+ characters) when making someone a grown-up');
    const hash = hasSecret ? await hashSecret(validateSecret(body.secret, isAdmin)) : null;

    if (id === req.user.id && (!active || !isAdmin)) {
      throw new HttpError(400, "You can't remove your own grown-up access or deactivate yourself");
    }
    if (user.is_admin && (!isAdmin || !active)) {
      const admins = db.get('SELECT COUNT(*) AS n FROM users WHERE is_admin = 1 AND active = 1 AND id != ?', [id]).n;
      if (admins === 0) throw new HttpError(400, 'There must always be at least one grown-up');
    }

    db.run(
      `UPDATE users SET name = ?, avatar = ?, color = ?, is_admin = ?, active = ?,
       secret_hash = COALESCE(?, secret_hash) WHERE id = ?`,
      [
        text(body.name, { name: 'Name', max: 40 }) || user.name,
        avatar(body.avatar) || user.avatar,
        color(body.color) || user.color,
        isAdmin,
        active,
        hash,
        id,
      ],
    );
    if (hash || !active) db.run('DELETE FROM sessions WHERE user_id = ? AND user_id != ?', [id, req.user.id]);
    res.json({ user: publicUser(db.get('SELECT * FROM users WHERE id = ?', [id])) });
  });
}
