import { html, render, useEffect, useState } from './lib.js';
import { api } from './api.js';
import { refreshBoot } from './boot.js';
import { navigate, useRoute } from './router.js';
import { store, useStore } from './store.js';
import { Avatar, Empty, Lights, Loading, Modal, Snow, Toasts } from './ui.js';
import { Login, Setup } from './views/auth.js';
import { Home } from './views/home.js';
import { StopsPage } from './views/stops.js';
import { StopPage } from './views/stop.js';
import { Bingo, Cracker, GamesHub, Spotter, Trivia, WouldYouRather } from './views/games.js';
import { Album, History, PlacePage, Profile, Scores, YearView } from './views/scores.js';
import { AdminHome, AdminPeople, AdminTour } from './views/admin.js';
import { More } from './views/more.js';
import { Ceremony } from './views/baubles.js';

async function boot() {
  try {
    await refreshBoot();
    store.restoreActingAs();
  } catch (err) {
    store.set({ boot: { error: err } });
  }
}

function PlayerSwitcherButton({ onOpen }) {
  const s = useStore();
  const actor = store.actor();
  const acting = !!store.actingAsId();
  if (!s.user.is_admin) {
    return html`<a href=${`#/people/${s.user.id}`} aria-label="My profile"><${Avatar} user=${s.user} size="sm" /></a>`;
  }
  return html`<button
    class=${`btn small ${acting ? 'gold' : 'ghost'}`}
    onClick=${onOpen}
    title="Pass the phone: play for someone else"
    style="padding:4px 10px 4px 4px"
  >
    <${Avatar} user=${actor} size="xs" />
    <span class="ellipsis" style="max-width:110px">${acting ? `Playing as ${actor.name}` : actor.name}</span> ▾
  </button>`;
}

// Rendered outside the header: the header's blur effect would otherwise trap
// this fixed-position dialog inside it.
function PlayerSwitcherModal({ onClose }) {
  const s = useStore();
  const [users, setUsers] = useState(null);
  const actor = store.actor();
  useEffect(() => {
    api.get('/users').then((d) => setUsers(d.users.filter((u) => u.active)));
  }, []);
  return html`<${Modal} title="📱 Pass the phone" onClose=${onClose}>
    <p class="muted">Who's holding the phone? Scores and games are saved for them until you switch back.</p>
    ${!users
      ? html`<${Loading} />`
      : html`<div class="who-grid mt">
          ${users.map(
            (u) => html`<button
              key=${u.id}
              class=${`who ${actor.id === u.id ? 'on' : ''}`}
              onClick=${() => {
                store.setActingAs(u);
                onClose();
              }}
            >
              <${Avatar} user=${u} size="lg" />${u.id === s.user.id ? `${u.name} (me)` : u.name}
            </button>`,
          )}
        </div>`}
  <//>`;
}

function Shell({ route }) {
  const s = useStore();
  const [switching, setSwitching] = useState(false);
  const [section, id, sub] = route.parts;
  const tourId = Number(route.query.get('tour')) || s.boot.activeTourId;
  const needTour = (view) =>
    tourId
      ? view
      : html`<${Empty} emoji="🗓️" title="No tour yet">
          ${s.user.is_admin
            ? html`<p>Create this year's tour and add the houses from your list.</p>
                <a class="btn primary mt" href="#/admin">Set up a tour</a>`
            : html`<p>Ask a grown-up to set up this year's tour.</p>`}
        <//>`;

  let view;
  switch (section) {
    case undefined:
      view = needTour(html`<${Home} tourId=${tourId} />`);
      break;
    case 'stops':
      view = needTour(html`<${StopsPage} tourId=${tourId} mode=${route.query.get('view') || 'list'} />`);
      break;
    case 'stop':
      view = html`<${StopPage} key=${id} id=${Number(id)} />`;
      break;
    case 'games':
      view = needTour(html`<${GamesHub} tourId=${tourId} />`);
      break;
    case 'bingo':
      view = needTour(html`<${Bingo} tourId=${tourId} />`);
      break;
    case 'trivia':
      view = needTour(html`<${Trivia} tourId=${tourId} />`);
      break;
    case 'spotter':
      view = needTour(html`<${Spotter} tourId=${tourId} />`);
      break;
    case 'cracker':
      view = html`<${Cracker} />`;
      break;
    case 'wyr':
      view = html`<${WouldYouRather} />`;
      break;
    case 'baubles':
      view = needTour(html`<${Ceremony} tourId=${tourId} />`);
      break;
    case 'scores':
      view = needTour(html`<${Scores} tourId=${Number(id) || tourId} tab=${route.query.get('tab') || 'players'} />`);
      break;
    case 'history':
      view = id ? html`<${YearView} tourId=${Number(id)} />` : html`<${History} />`;
      break;
    case 'photos':
      view = needTour(html`<${Album} tourId=${Number(id) || tourId} />`);
      break;
    case 'people':
      view = html`<${Profile} id=${Number(id)} />`;
      break;
    case 'place':
      view = html`<${PlacePage} id=${Number(id)} />`;
      break;
    case 'more':
      view = html`<${More} />`;
      break;
    case 'admin':
      if (!s.user.is_admin) view = html`<${Empty} emoji="🔒" title="Grown-ups only">This bit is for admins.<//>`;
      else if (id === 'people') view = html`<${AdminPeople} />`;
      else if (id === 'tour') view = html`<${AdminTour} id=${Number(sub)} tab=${route.query.get('tab') || 'stops'} editId=${Number(route.query.get('edit')) || null} />`;
      else view = html`<${AdminHome} />`;
      break;
    default:
      view = html`<${Empty} emoji="🧭" title="Lost in the snow">That page doesn't exist. <a href="#/">Go home</a><//>`;
  }

  const tab = (path, ico, label, match) => {
    const on = match.includes(section ?? '');
    return html`<a href=${`#${path}`} class=${on ? 'on' : ''} aria-current=${on ? 'page' : undefined}>
      <span class="ico">${ico}</span>${label}
    </a>`;
  };

  return html`
    <${Snow} />
    <header class="top">
      <${Lights} />
      <div class="bar">
        <a class="brand" href="#/">🎄 ${s.boot.appName}</a>
        <${PlayerSwitcherButton} onOpen=${() => setSwitching(true)} />
      </div>
    </header>
    <main class="app" key=${`${store.actingAsId() || 'me'}`}>${view}</main>
    <nav class="bottom">
      <div class="inner">
        ${tab('/', '🏠', 'Home', ['', 'baubles'])}
        ${tab('/stops', '📍', 'Stops', ['stops', 'stop', 'place'])}
        ${tab('/games', '🎲', 'Games', ['games', 'bingo', 'trivia', 'spotter', 'cracker', 'wyr'])}
        ${tab('/scores', '🏆', 'Scores', ['scores'])}
        ${tab('/more', '☰', 'More', ['more', 'history', 'photos', 'people', 'admin'])}
      </div>
    </nav>
    ${switching && html`<${PlayerSwitcherModal} onClose=${() => setSwitching(false)} />`}
    <${Toasts} />
  `;
}

function App() {
  const s = useStore();
  const route = useRoute();
  useEffect(() => {
    boot();
  }, []);

  if (!s.boot) return html`<div class="boot">🎄</div>`;
  if (s.boot.error) {
    return html`<div class="app"><${Empty} emoji="📶" title="Can't reach the North Pole">
      ${s.boot.error.message}
      <div class="mt"><button class="btn" onClick=${() => location.reload()}>Try again</button></div>
    <//></div>`;
  }
  if (s.boot.needsSetup) return html`<${Snow} /><div class="app"><${Setup} /></div><${Toasts} />`;
  if (!s.user) {
    if (route.path !== '/' && route.path !== '/login') navigate('/', { replace: true });
    return html`<${Snow} /><div class="app"><${Login} /></div><${Toasts} />`;
  }
  return html`<${Shell} route=${route} />`;
}

render(html`<${App} />`, document.getElementById('app'));

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
