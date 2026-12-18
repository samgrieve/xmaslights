import { store } from './store.js';

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function request(method, path, { body, query, raw, contentType } = {}) {
  const url = new URL(`/api${path}`, location.origin);
  const as = store.actingAsId();
  const params = { ...(query || {}) };
  if (as && method === 'GET') params.as = as;
  if (as && raw) params.as = as;
  for (const [k, v] of Object.entries(params)) if (v != null && v !== '') url.searchParams.set(k, v);

  const opts = { method, headers: {}, credentials: 'same-origin' };
  if (raw) {
    opts.body = raw;
    opts.headers['Content-Type'] = contentType;
  } else if (method !== 'GET') {
    opts.body = JSON.stringify(as ? { as, ...(body || {}) } : body || {});
    opts.headers['Content-Type'] = 'application/json';
  }

  let res;
  try {
    res = await fetch(url, opts);
  } catch {
    throw new ApiError(0, "Can't reach the server — check your signal 📶");
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !['/login', '/setup'].includes(path)) store.loggedOut();
  if (!res.ok) throw new ApiError(res.status, data.error || `Something went wrong (${res.status})`);
  return data;
}

export const api = {
  get: (path, query) => request('GET', path, { query }),
  post: (path, body) => request('POST', path, { body }),
  put: (path, body) => request('PUT', path, { body }),
  del: (path, body) => request('DELETE', path, { body }),
  upload: (path, blob, query) => request('POST', path, { raw: blob, contentType: blob.type, query }),
};
