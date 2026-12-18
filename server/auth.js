import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
const SESSION_DAYS = 120;
export const COOKIE_NAME = 'xl_session';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function hashSecret(secret) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(String(secret), salt, 32);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function verifySecret(secret, stored) {
  const [scheme, saltB64, hashB64] = String(stored || '').split('$');
  if (scheme !== 'scrypt' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = await scrypt(String(secret), Buffer.from(saltB64, 'base64'), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (!k) continue;
    try {
      out[k] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      out[k] = part.slice(i + 1).trim();
    }
  }
  return out;
}

export function createSession(db, res, req, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000);
  db.run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', [
    sha256(token),
    userId,
    expires.toISOString(),
  ]);
  const parts = [
    `${COOKIE_NAME}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Expires=${expires.toUTCString()}`,
  ];
  if (req.secure) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

export function destroySession(db, req, res) {
  const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
  if (token) db.run('DELETE FROM sessions WHERE token_hash = ?', [sha256(token)]);
  res.append('Set-Cookie', `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

export function sessionMiddleware(db) {
  let lastSweep = 0;
  return (req, _res, next) => {
    if (Date.now() - lastSweep > 3600_000) {
      lastSweep = Date.now();
      db.run('DELETE FROM sessions WHERE expires_at < ?', [new Date().toISOString()]);
    }
    req.user = null;
    const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
    if (token) {
      const row = db.get(
        `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1`,
        [sha256(token), new Date().toISOString()],
      );
      if (row) req.user = row;
    }
    next();
  };
}

export function requireUser(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'Please log in'));
  next();
}

export function requireAdmin(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'Please log in'));
  if (!req.user.is_admin) return next(new HttpError(403, 'Only a grown-up (admin) can do that'));
  next();
}

// Slows down PIN guessing: a handful of tries per player, then a cool-off.
export class LoginThrottle {
  constructor({ maxFails = 6, windowMs = 10 * 60_000 } = {}) {
    this.maxFails = maxFails;
    this.windowMs = windowMs;
    this.fails = new Map();
  }
  key(ip, userId) {
    return `${ip}|${userId}`;
  }
  check(ip, userId) {
    const entry = this.fails.get(this.key(ip, userId));
    if (!entry) return 0;
    if (Date.now() - entry.first > this.windowMs) {
      this.fails.delete(this.key(ip, userId));
      return 0;
    }
    if (entry.count >= this.maxFails) return Math.ceil((entry.first + this.windowMs - Date.now()) / 1000);
    return 0;
  }
  fail(ip, userId) {
    const k = this.key(ip, userId);
    const entry = this.fails.get(k);
    if (!entry || Date.now() - entry.first > this.windowMs) this.fails.set(k, { count: 1, first: Date.now() });
    else entry.count++;
  }
  reset(ip, userId) {
    this.fails.delete(this.key(ip, userId));
  }
}

// Grown-ups always need their password; a child only when an admin has
// switched their PIN on.
export function needsSecret(u) {
  return !!u.is_admin || !!u.pin_required;
}

export function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    name: u.name,
    avatar: u.avatar,
    color: u.color,
    is_admin: !!u.is_admin,
    active: !!u.active,
    needs_secret: needsSecret(u),
  };
}

// What the People admin page needs on top of publicUser.
export function adminUser(u) {
  return { ...publicUser(u), pin_required: !!u.pin_required, has_pin: !u.is_admin && !!u.secret_hash };
}
