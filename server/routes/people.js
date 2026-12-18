import {
  HttpError,
  adminUser,
  createSession,
  destroySession,
  hashSecret,
  needsSecret,
  publicUser,
  requireAdmin,
  requireUser,
  verifySecret,
} from '../auth.js';
import { AVATARS, COLORS } from '../content/defaults.js';
import { avatar, color, integer, text, validateSecret } from './helpers.js';

// Admins can switch photo uploads off, e.g. to spare a small home server on
// tour night. Photos already uploaded can still be viewed.
export function photoUploadsOn(db) {
  return db.getSetting('photo_uploads', '1') !== '0';
}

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
      photoUploads: photoUploadsOn(db),
      // The deployed commit (deploy.sh passes it in as a build arg).
      version: process.env.GIT_SHA && process.env.GIT_SHA !== 'dev' ? process.env.GIT_SHA : null,
    });
  });

  // App-wide switches for admins.
  router.put('/settings', requireAdmin, (req, res) => {
    const body = req.body ?? {};
    if (body.photoUploads != null) db.setSetting('photo_uploads', body.photoUploads ? '1' : '0');
    res.json({ photoUploads: photoUploadsOn(db) });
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
    // A child whose PIN is switched off just taps their face.
    const ok = user && (!needsSecret(user) || (await verifySecret(String(body.secret ?? ''), user.secret_hash)));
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
    res.json({ users: rows.map(req.user.is_admin ? adminUser : publicUser) });
  });

  router.post('/users', requireAdmin, async (req, res) => {
    const body = req.body ?? {};
    const name = text(body.name, { name: 'Name', max: 40, required: true });
    const isAdmin = !!body.is_admin;
    // Children don't need a PIN unless an admin switches it on.
    const pinRequired = !isAdmin && !!body.pin_required;
    const hasSecret = body.secret != null && body.secret !== '';
    const hash = isAdmin || pinRequired || hasSecret ? await hashSecret(validateSecret(body.secret, isAdmin)) : '';
    const { lastInsertRowid } = db.run(
      'INSERT INTO users (name, avatar, color, secret_hash, is_admin, pin_required) VALUES (?, ?, ?, ?, ?, ?)',
      [name, avatar(body.avatar) || '🧝', color(body.color) || '#06d6a0', hash, isAdmin, pinRequired],
    );
    // New people join the tour that's currently running.
    const activeTourId = Number(db.getSetting('active_tour_id')) || null;
    if (activeTourId && body.joinActiveTour !== false) {
      db.run('INSERT OR IGNORE INTO tour_participants (tour_id, user_id) VALUES (?, ?)', [activeTourId, lastInsertRowid]);
    }
    res.status(201).json({ user: adminUser(db.get('SELECT * FROM users WHERE id = ?', [lastInsertRowid])) });
  });

  router.put('/users/:id', requireAdmin, async (req, res) => {
    const body = req.body ?? {};
    const id = Number(req.params.id);
    const user = db.get('SELECT * FROM users WHERE id = ?', [id]);
    if (!user) throw new HttpError(404, 'Player not found');

    const isAdmin = body.is_admin == null ? !!user.is_admin : !!body.is_admin;
    const active = body.active == null ? !!user.active : !!body.active;
    const pinRequired = body.pin_required == null ? !!user.pin_required : !!body.pin_required;
    const promoting = isAdmin && !user.is_admin;
    const demoting = !isAdmin && !!user.is_admin;
    const hasSecret = body.secret != null && body.secret !== '';
    if (promoting && !hasSecret) throw new HttpError(400, 'Set a password (6+ characters) when making someone a grown-up');
    // Switching a PIN on needs one to check against. Turning it off keeps the
    // old PIN, so switching it back on later brings that one back.
    if (!isAdmin && pinRequired && !hasSecret && (demoting || !user.secret_hash)) {
      throw new HttpError(400, `Set a PIN (4–8 digits) for ${user.name} to switch their PIN on`);
    }
    const hash = hasSecret ? await hashSecret(validateSecret(body.secret, isAdmin)) : null;
    const pinSwitchedOn = !isAdmin && pinRequired && (!user.pin_required || demoting);

    if (id === req.user.id && (!active || !isAdmin)) {
      throw new HttpError(400, "You can't remove your own grown-up access or deactivate yourself");
    }
    if (user.is_admin && (!isAdmin || !active)) {
      const admins = db.get('SELECT COUNT(*) AS n FROM users WHERE is_admin = 1 AND active = 1 AND id != ?', [id]).n;
      if (admins === 0) throw new HttpError(400, 'There must always be at least one grown-up');
    }

    db.run(
      `UPDATE users SET name = ?, avatar = ?, color = ?, is_admin = ?, active = ?, pin_required = ?,
       secret_hash = COALESCE(?, secret_hash) WHERE id = ?`,
      [
        text(body.name, { name: 'Name', max: 40 }) || user.name,
        avatar(body.avatar) || user.avatar,
        color(body.color) || user.color,
        isAdmin,
        active,
        pinRequired,
        hash,
        id,
      ],
    );
    // A new secret, a PIN switched on or deactivating someone logs them out
    // everywhere, so a phone that got in without a PIN has to use it now.
    if (hash || pinSwitchedOn || !active) db.run('DELETE FROM sessions WHERE user_id = ? AND user_id != ?', [id, req.user.id]);
    res.json({ user: adminUser(db.get('SELECT * FROM users WHERE id = ?', [id])) });
  });
}
