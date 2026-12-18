import { HttpError } from '../auth.js';

export function text(value, { name = 'value', max = 200, required = false } = {}) {
  if (value == null || value === '') {
    if (required) throw new HttpError(400, `${name} is required`);
    return null;
  }
  const s = String(value).trim();
  if (!s && required) throw new HttpError(400, `${name} is required`);
  if (s.length > max) throw new HttpError(400, `${name} is too long (max ${max} characters)`);
  return s || null;
}

export function integer(value, { name = 'value', min = -Infinity, max = Infinity, required = false } = {}) {
  if (value == null || value === '') {
    if (required) throw new HttpError(400, `${name} is required`);
    return null;
  }
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `${name} must be a whole number`);
  return n;
}

export function number(value, { name = 'value', min = -Infinity, max = Infinity, required = false } = {}) {
  if (value == null || value === '') {
    if (required) throw new HttpError(400, `${name} is required`);
    return null;
  }
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(400, `${name} must be a number`);
  return n;
}

export function color(value) {
  if (value == null || value === '') return null;
  if (!/^#[0-9a-fA-F]{6}$/.test(String(value))) throw new HttpError(400, 'Colour must look like #ff0000');
  return String(value).toLowerCase();
}

export function avatar(value) {
  if (value == null || value === '') return null;
  const s = String(value).trim();
  // An emoji can be several code points; this keeps it to "one-ish" symbol.
  if (!s || [...s].length > 8) throw new HttpError(400, 'Avatar should be a single emoji');
  return s;
}

// Admins can play "pass the phone": act on behalf of another player by
// sending `as`. Everyone else always acts as themselves.
export function actorFor(db, req) {
  const raw = req.body?.as ?? req.query?.as;
  const asId = raw == null || raw === '' ? null : Number(raw);
  if (!asId || asId === req.user.id) return req.user;
  if (!req.user.is_admin) throw new HttpError(403, 'Only a grown-up (admin) can play for someone else');
  const u = db.get('SELECT * FROM users WHERE id = ? AND active = 1', [asId]);
  if (!u) throw new HttpError(404, 'Player not found');
  return u;
}

export function validateSecret(secret, isAdmin) {
  const s = String(secret ?? '');
  if (isAdmin) {
    if (s.length < 6) throw new HttpError(400, 'Grown-up (admin) passwords need at least 6 characters');
    if (s.length > 200) throw new HttpError(400, 'Password is too long');
  } else if (!/^\d{4,8}$/.test(s)) {
    throw new HttpError(400, 'PINs must be 4 to 8 digits');
  }
  return s;
}
