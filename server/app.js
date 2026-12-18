import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { HttpError, LoginThrottle, sessionMiddleware } from './auth.js';
import peopleRoutes from './routes/people.js';
import tourRoutes from './routes/tours.js';
import stopRoutes from './routes/stops.js';
import gameRoutes from './routes/games.js';
import baubleRoutes from './routes/baubles.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(root, 'public');
const modulesDir = path.join(root, 'node_modules');

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://tile.openstreetmap.org",
  "connect-src 'self' https://nominatim.openstreetmap.org",
  "font-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

export function createApp({ db, uploadsDir, trustProxy = false }) {
  const app = express();
  app.disable('x-powered-by');
  if (trustProxy) app.set('trust proxy', trustProxy);

  app.use((_req, res, next) => {
    res.set({
      'Content-Security-Policy': CSP,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Frame-Options': 'DENY',
      'Permissions-Policy': 'geolocation=(self), camera=(self), microphone=()',
    });
    next();
  });

  const api = express.Router();
  api.use(express.json({ limit: '1mb' }));

  // Block cross-site writes: browsers always send Origin on POST/PUT/DELETE.
  api.use((req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.headers.origin;
    if (!origin) return next();
    let host;
    try {
      host = new URL(origin).host;
    } catch {
      return next(new HttpError(403, 'Bad origin'));
    }
    const allowed = [req.headers.host, req.headers['x-forwarded-host']].filter(Boolean).flatMap((h) => String(h).split(','));
    if (!allowed.map((h) => h.trim()).includes(host)) return next(new HttpError(403, 'Cross-site request blocked'));
    next();
  });

  api.use(sessionMiddleware(db));
  api.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  const ctx = { db, uploadsDir, throttle: new LoginThrottle() };
  peopleRoutes(api, ctx);
  tourRoutes(api, ctx);
  stopRoutes(api, ctx);
  gameRoutes(api, ctx);
  baubleRoutes(api, ctx);

  api.use((_req, _res, next) => next(new HttpError(404, 'Not found')));
  // eslint-disable-next-line no-unused-vars
  api.use((err, _req, res, _next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error(err);
    const message = status >= 500 ? 'Something went wrong on the server' : err.message;
    res.status(status).json({ error: err.type === 'entity.too.large' ? 'That file is too big' : message });
  });

  app.use('/api', api);

  const noCache = { setHeaders: (res) => res.set('Cache-Control', 'no-cache') };
  app.get('/vendor/preact.js', (_req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.sendFile(path.join(modulesDir, 'htm/preact/standalone.module.js'));
  });
  app.use('/vendor/leaflet', express.static(path.join(modulesDir, 'leaflet/dist'), noCache));
  app.use(express.static(publicDir, { ...noCache, index: false }));

  // Single-page app: every other GET serves the shell.
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
    res.set('Cache-Control', 'no-cache');
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  return app;
}
