import { useEffect, useState } from './lib.js';

const state = {
  boot: null, // { needsSetup, appName, activeTourId, avatars, colors }
  user: null,
  actingAs: null, // admin "pass the phone": the player being played for
  toasts: [],
  snow: localStorage.getItem('xl_snow') !== 'off',
};

const listeners = new Set();

export const store = {
  state,
  set(patch) {
    Object.assign(state, patch);
    for (const fn of listeners) fn();
  },
  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  // The player actions are recorded for (null means "myself").
  actingAsId() {
    return state.actingAs && state.user && state.user.is_admin && state.actingAs.id !== state.user.id ? state.actingAs.id : null;
  },
  actor() {
    return this.actingAsId() ? state.actingAs : state.user;
  },
  setActingAs(user) {
    if (user && state.user && user.id !== state.user.id) sessionStorage.setItem('xl_as', JSON.stringify(user));
    else sessionStorage.removeItem('xl_as');
    this.set({ actingAs: user && state.user && user.id !== state.user.id ? user : null });
  },
  restoreActingAs() {
    try {
      const saved = JSON.parse(sessionStorage.getItem('xl_as') || 'null');
      if (saved && state.user?.is_admin) state.actingAs = saved;
    } catch {
      /* ignore */
    }
  },
  loggedOut() {
    sessionStorage.removeItem('xl_as');
    this.set({ user: null, actingAs: null });
  },
  toggleSnow() {
    localStorage.setItem('xl_snow', state.snow ? 'off' : 'on');
    this.set({ snow: !state.snow });
  },
};

export function useStore() {
  const [, force] = useState(0);
  useEffect(() => store.subscribe(() => force((n) => n + 1)), []);
  return state;
}

let toastId = 0;
export function toast(message, kind = 'info', ms = 3200) {
  const id = ++toastId;
  store.set({ toasts: [...state.toasts, { id, message, kind }] });
  setTimeout(() => store.set({ toasts: state.toasts.filter((t) => t.id !== id) }), ms);
}
