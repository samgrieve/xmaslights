import { html } from '../lib.js';
import { api } from '../api.js';
import { navigate } from '../router.js';
import { store, useStore } from '../store.js';
import { Avatar, Page } from '../ui.js';

export function More() {
  const s = useStore();
  const logout = async () => {
    await api.post('/logout').catch(() => {});
    store.loggedOut();
    navigate('/', { replace: true });
  };
  const link = (href, emoji, title, sub) => html`<a class="item" href=${href}>
    <div style="font-size:28px;width:40px;text-align:center">${emoji}</div>
    <div class="grow"><div class="title">${title}</div>${sub && html`<div class="sub">${sub}</div>`}</div>
    <span class="muted">›</span>
  </a>`;
  return html`<${Page} title="☰ More">
    <a class="card row" href=${`#/people/${s.user.id}`} style="text-decoration:none;color:inherit">
      <${Avatar} user=${s.user} size="lg" />
      <div class="grow"><div class="kicker">Logged in as</div><h2 style="margin:0">${s.user.name}</h2></div>
      <span class="muted">›</span>
    </a>
    <div class="list">
      ${link('#/history', '📜', 'History & Hall of Fame', 'Every year, every winner')}
      ${link('#/photos', '📷', 'Photo album', "This year's snaps")}
      ${link('#/stops?view=map', '🗺️', 'Map', 'All the stops on a map')}
      ${s.user.is_admin && link('#/admin', '🛠️', 'Admin', 'People, tours, stops and settings')}
    </div>
    <div class="card">
      <label class="check" style="justify-content:space-between">
        <span>❄️ Falling snow</span>
        <input type="checkbox" checked=${s.snow} onChange=${() => store.toggleSnow()} />
      </label>
      <p class="muted small">
        Tip: use your browser's “Add to Home Screen” so the tour opens like an app.
      </p>
    </div>
    <button class="btn ghost block" onClick=${logout}>👋 Log out</button>
    ${s.boot.version && html`<p class="center muted tiny mt">Version ${s.boot.version}</p>`}
  <//>`;
}
