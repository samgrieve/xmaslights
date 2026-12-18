import path from 'node:path';
import { openDb } from './db.js';
import { createApp } from './app.js';

const dataDir = path.resolve(process.env.DATA_DIR || 'data');
const port = Number(process.env.PORT) || 3000;
const host = process.env.HOST || '0.0.0.0';

// TRUST_PROXY: set to 1 (or a hop count / subnet) when running behind a
// reverse proxy such as Caddy, nginx, Traefik or Cloudflare Tunnel.
const rawTrust = process.env.TRUST_PROXY;
const trustProxy = !rawTrust ? false : /^\d+$/.test(rawTrust) ? Number(rawTrust) : rawTrust === 'true' ? true : rawTrust;

const db = openDb(path.join(dataDir, 'lights.db'));
const app = createApp({ db, uploadsDir: path.join(dataDir, 'uploads'), trustProxy });

const server = app.listen(port, host, () => {
  console.log(`🎄 Lights tour running at http://localhost:${port} (data in ${dataDir})`);
});

const shutdown = () => {
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
