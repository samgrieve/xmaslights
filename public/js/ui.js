import { html, useCallback, useEffect, useRef, useState } from './lib.js';
import { store, toast, useStore } from './store.js';

// ------------------------------------------------------------------ hooks --

// Loads data and keeps the last good copy if a refresh fails (car signal!).
export function useApi(loader, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const seq = useRef(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(async (quiet = false) => {
    const mine = ++seq.current;
    if (!quiet) setState((s) => ({ ...s, loading: true }));
    try {
      const data = await loader();
      if (mine === seq.current) setState({ data, error: null, loading: false });
    } catch (error) {
      if (mine === seq.current) setState((s) => ({ data: s.data, error, loading: false }));
    }
  }, deps);
  useEffect(() => {
    load();
  }, [load]);
  return {
    ...state,
    reload: () => load(true),
    setData: (fn) => setState((s) => ({ ...s, data: typeof fn === 'function' ? fn(s.data) : fn })),
  };
}

// Calls fn every `ms` while the page is visible (others' scores, votes...).
export function usePoll(fn, ms) {
  const saved = useRef(fn);
  saved.current = fn;
  useEffect(() => {
    if (!ms) return undefined;
    const tick = () => {
      if (document.visibilityState === 'visible') saved.current();
    };
    const id = setInterval(tick, ms);
    const onVisible = () => document.visibilityState === 'visible' && saved.current();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [ms]);
}

// Wraps an async action with a busy flag and error toasts.
export function useAction() {
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (fn, { success } = {}) => {
    setBusy(true);
    try {
      const result = await fn();
      if (success) toast(success, 'success');
      return result;
    } catch (err) {
      toast(err.message || 'Something went wrong', 'error', 4500);
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  return [busy, run];
}

// --------------------------------------------------------------- helpers --

export const fmt = (n, dp = 1) => (n == null ? '–' : Number(n).toFixed(dp));

export function scoreFace(n) {
  if (n == null) return '🤫';
  if (n >= 9.5) return '🤯';
  if (n >= 8) return '🤩';
  if (n >= 6.5) return '😃';
  if (n >= 5) return '🙂';
  if (n >= 3) return '😐';
  return '😬';
}

export function medal(rank) {
  return { 1: '🥇', 2: '🥈', 3: '🥉' }[rank] || `${rank}`;
}

export function directionsUrl(stop) {
  const dest = stop.lat != null && stop.lng != null ? `${stop.lat},${stop.lng}` : stop.address || stop.name;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}`;
}

export function plural(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

export function userById(list, id) {
  return list?.find((u) => u.id === id) || null;
}

// ------------------------------------------------------------ components --

export function Avatar({ user, size = '', dim = false, title }) {
  if (!user) return html`<span class=${`avatar ${size}`} style="--c:#444">❔</span>`;
  return html`<span
    class=${`avatar ${size} ${dim ? 'dim' : ''}`}
    style=${`--c:${user.color}`}
    title=${title || user.name}
    aria-label=${user.name}
    >${user.avatar}</span
  >`;
}

export function AvatarStack({ users, size = 'xs' }) {
  return html`<span class="avatar-stack">${users.map((u) => html`<${Avatar} key=${u.id} user=${u} size=${size} />`)}</span>`;
}

export function Page({ title, back, actions, children }) {
  return html`<div>
    ${(title || back) &&
    html`<div class="page-title">
      ${back && html`<a class="back" href=${`#${back}`} aria-label="Back">‹</a>`}
      <h1>${title}</h1>
      ${actions}
    </div>`}
    ${children}
  </div>`;
}

export function Loading({ label = 'Loading' }) {
  return html`<div class="center muted" style="padding:60px 0">
    <div style="font-size:44px;animation:pulse 1.2s infinite">🎄</div>
    <div class="mt">${label}…</div>
  </div>`;
}

export function ErrorBox({ error, retry }) {
  return html`<div class="card red center">
    <div style="font-size:40px">🙈</div>
    <p class="bold">${error?.message || 'Something went wrong'}</p>
    ${retry && html`<button class="btn small" onClick=${retry}>Try again</button>`}
  </div>`;
}

export function Offline({ error }) {
  if (!error) return null;
  return html`<div class="offline">⚠️ ${error.message} — showing the last thing we saw.</div>`;
}

export function Empty({ emoji = '🎄', title, children }) {
  return html`<div class="card center" style="padding:28px 18px">
    <div style="font-size:52px">${emoji}</div>
    <h2 class="mt">${title}</h2>
    <div class="muted">${children}</div>
  </div>`;
}

// Renders loading / error / content for a useApi() result.
export function Loaded({ q, children }) {
  if (!q.data && q.loading) return html`<${Loading} />`;
  if (!q.data && q.error) return html`<${ErrorBox} error=${q.error} retry=${q.reload} />`;
  if (!q.data) return null;
  return html`<${Offline} error=${q.error} />${children(q.data)}`;
}

export function Modal({ title, onClose, children }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, []);
  return html`<div class="modal-back" onClick=${(e) => e.target === e.currentTarget && onClose?.()}>
    <div class="modal" role="dialog" aria-modal="true" aria-label=${title}>
      <div class="modal-head">
        <h2>${title}</h2>
        ${onClose && html`<button class="btn icon ghost" onClick=${onClose} aria-label="Close">✕</button>`}
      </div>
      ${children}
    </div>
  </div>`;
}

export function Tabs({ tabs, value, onChange }) {
  return html`<div class="tabs" role="tablist">
    ${tabs.map(
      ([key, label]) =>
        html`<button key=${key} role="tab" aria-selected=${value === key} class=${value === key ? 'on' : ''} onClick=${() => onChange(key)}>
          ${label}
        </button>`,
    )}
  </div>`;
}

export function AvatarPicker({ value, onChange }) {
  const { boot } = useStore();
  return html`<div class="picker">
    ${boot.avatars.map(
      (a) => html`<button type="button" key=${a} class=${a === value ? 'on' : ''} onClick=${() => onChange(a)} aria-label=${a}>${a}</button>`,
    )}
  </div>`;
}

export function ColorPicker({ value, onChange }) {
  const { boot } = useStore();
  return html`<div class="swatches">
    ${boot.colors.map(
      (c) => html`<button type="button" key=${c} class=${c === value ? 'on' : ''} style=${`background:${c}`} onClick=${() => onChange(c)} aria-label=${c}></button>`,
    )}
  </div>`;
}

export function Toasts() {
  const { toasts } = useStore();
  return html`<div class="toasts" aria-live="polite">
    ${toasts.map((t) => html`<div key=${t.id} class=${`toast ${t.kind}`}>${t.message}</div>`)}
  </div>`;
}

export function Banner({ text, onDone }) {
  useEffect(() => {
    const id = setTimeout(onDone, 2200);
    return () => clearTimeout(id);
  }, []);
  return html`<div class="banner">${text}</div>`;
}

export function Snow() {
  const { snow } = useStore();
  const flakes = useRef(
    Array.from({ length: 26 }, () => ({
      left: Math.random() * 100,
      size: 8 + Math.random() * 14,
      duration: 9 + Math.random() * 14,
      delay: -Math.random() * 20,
      char: Math.random() > 0.5 ? '❄' : '•',
    })),
  );
  if (!snow) return null;
  return html`<div class="snow" aria-hidden="true">
    ${flakes.current.map(
      (f, i) => html`<i key=${i} style=${`left:${f.left}%;font-size:${f.size}px;animation-duration:${f.duration}s;animation-delay:${f.delay}s`}>${f.char}</i>`,
    )}
  </div>`;
}

export function Lights({ count = 26 }) {
  return html`<div class="lights" aria-hidden="true">${Array.from({ length: count }, (_, i) => html`<i key=${i} />`)}</div>`;
}

// ---------------------------------------------------------------- confetti --

export function confetti({ count = 140, duration = 2600 } = {}) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:75';
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  canvas.width = innerWidth * dpr;
  canvas.height = innerHeight * dpr;
  ctx.scale(dpr, dpr);
  const colors = ['#ff4d5e', '#ffd166', '#2ee6a6', '#5ec8ff', '#b388ff', '#ffffff'];
  const parts = Array.from({ length: count }, () => ({
    x: innerWidth / 2 + (Math.random() - 0.5) * 120,
    y: innerHeight / 3,
    vx: (Math.random() - 0.5) * 14,
    vy: -Math.random() * 14 - 4,
    size: 5 + Math.random() * 6,
    rot: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.3,
    color: colors[Math.floor(Math.random() * colors.length)],
  }));
  const start = performance.now();
  const frame = (now) => {
    const t = now - start;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (const p of parts) {
      p.vy += 0.35;
      p.vx *= 0.99;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - t / duration);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      ctx.restore();
    }
    if (t < duration) requestAnimationFrame(frame);
    else canvas.remove();
  };
  requestAnimationFrame(frame);
}

// Shrinks a camera photo before upload so it's quick on mobile data.
export async function shrinkImage(file, max = 1600) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export { store, toast };
