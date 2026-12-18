import { html, useState } from '../lib.js';
import { api } from '../api.js';
import { navigate } from '../router.js';
import { store, useStore } from '../store.js';
import {
  Avatar,
  AvatarPicker,
  ColorPicker,
  Empty,
  Loaded,
  Modal,
  Page,
  Tabs,
  fmt,
  medal,
  scoreFace,
  useAction,
  useApi,
  usePoll,
} from '../ui.js';
import { PhotoLightbox } from './stop.js';

const BREAKDOWN = [
  ['judging', '⭐', 'Judging'],
  ['bingo', '🎱', 'Bingo'],
  ['challenges', '🎯', 'Challenges'],
  ['trivia', '🤓', 'Trivia'],
  ['bonus', '🎁', 'Bonus'],
];

function PlayersTable({ players }) {
  const max = Math.max(1, ...players.map((p) => p.total));
  return html`<div class="list">
    ${players.map(
      (p) => html`<a class="item" key=${p.user.id} href=${`#/people/${p.user.id}`}>
        <span class="rank">${medal(p.rank)}</span>
        <${Avatar} user=${p.user} />
        <div class="grow">
          <div class="row between"><span class="title">${p.user.name}</span><span class="score-pill" style="font-size:16px">${p.total}</span></div>
          <div class="bar-track mt"><div class="bar-fill" style=${`width:${(p.total / max) * 100}%`}></div></div>
          <div class="row wrap tiny muted mt" style="gap:8px">
            ${BREAKDOWN.filter(([k]) => p.breakdown[k]).map(([k, e, label]) => html`<span key=${k} title=${label}>${e} ${p.breakdown[k]}</span>`)}
          </div>
        </div>
      </a>`,
    )}
  </div>`;
}

function DisplaysTable({ displays, tour }) {
  if (!displays.length) {
    return html`<${Empty} emoji="🤫" title="No scores revealed yet">Scores show up here once they're revealed at each stop.<//>`;
  }
  return html`<div class="list">
    ${displays.map(
      (d) => html`<a class="item" key=${d.stop_id} href=${`#/stop/${d.stop_id}`}>
        <span class="rank">${medal(d.rank)}</span>
        <div class="grow">
          <div class="title">${d.name}</div>
          <div class="row wrap tiny muted" style="gap:8px;margin-top:4px">
            ${tour.categories.map((c) => html`<span key=${c.key}>${c.emoji} ${fmt(d.categories[c.key])}</span>`)}
            ${d.golden > 0 && html`<span>🏅×${d.golden}</span>`}
          </div>
        </div>
        <span class="score-pill">${scoreFace(d.avg)} ${fmt(d.avg)}</span>
      </a>`,
    )}
  </div>`;
}

function BaublesNotice({ tour }) {
  if (tour.baubles_revealed) return null;
  return html`<a class="card gold row" href=${`#/baubles?tour=${tour.id}`} style="text-decoration:none;color:inherit">
    <span style="font-size:36px">🏅</span>
    <div class="grow">
      <div class="bold">People's Choice is still a secret</div>
      <div class="muted small">It's decided by the Golden Bauble ceremony. Pick your favourite, then reveal them together.</div>
    </div>
    <span class="muted" style="font-size:24px">›</span>
  </a>`;
}

function Awards({ awards, tour }) {
  if (!awards.length) {
    return html`<${Empty} emoji="🏆" title="No awards yet">Score some displays and play some games — awards appear as the night goes on.<//>`;
  }
  return html`<div>
    ${tour && html`<${BaublesNotice} tour=${tour} />`}
    ${awards.map(
      (a, i) => html`<div class="card award" key=${i}>
        <div class="medal">${a.emoji}</div>
        <div class="grow">
          <div class="kicker">${a.title}</div>
          ${a.type === 'stop'
            ? html`<div class="col" style="gap:2px">
                ${a.stops.map((st) => html`<a key=${st.id} class="bold" style="font-size:18px;color:var(--text)" href=${`#/stop/${st.id}`}>${st.name}</a>`)}
              </div>`
            : html`<div class="row wrap">
                ${a.winners.map((w) => html`<span class="row" key=${w.id} style="gap:6px"><${Avatar} user=${w} size="sm" /><b>${w.name}</b></span>`)}
              </div>`}
          ${a.detail && html`<div class="muted small">${a.detail}</div>`}
        </div>
      </div>`,
    )}
  </div>`;
}

function BonusPanel({ tourId, players, bonus, reload }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ userId: null, amount: 5, reason: '' });
  const [busy, run] = useAction();
  const give = () => run(async () => {
    await api.post(`/tours/${tourId}/bonus`, form);
    setOpen(false);
    setForm({ userId: null, amount: 5, reason: '' });
    reload();
  }, { success: '🎁 Bonus points given!' });
  const remove = (id) => confirm('Remove these bonus points?') && run(async () => {
    await api.del(`/bonus/${id}`);
    reload();
  });
  return html`<div class="card">
    <div class="row between"><h2>🎁 Bonus points</h2><button class="btn small gold" onClick=${() => setOpen(true)}>+ Give</button></div>
    ${bonus.length === 0
      ? html`<p class="muted small">Reward the best carol, the first to spot the giant penguin, good sharing…</p>`
      : html`<div class="list">
          ${bonus.map(
            (b) => html`<div class="row" key=${b.id}>
              <${Avatar} user=${b.user} size="xs" />
              <span class="grow small"><b>${b.user?.name}</b> · ${b.reason}</span>
              <span class="chip gold">${b.amount > 0 ? '+' : ''}${b.amount}</span>
              <button class="btn icon ghost small" onClick=${() => remove(b.id)} aria-label="Remove">✕</button>
            </div>`,
          )}
        </div>`}
    ${open &&
    html`<${Modal} title="🎁 Give bonus points" onClose=${() => setOpen(false)}>
      <div class="who-grid">
        ${players.map(
          (p) => html`<button key=${p.user.id} class=${`who ${form.userId === p.user.id ? 'on' : ''}`} onClick=${() => setForm({ ...form, userId: p.user.id })}>
            <${Avatar} user=${p.user} />${p.user.name}
          </button>`,
        )}
      </div>
      <label class="field"><span>How many points?</span>
        <input type="number" min="-100" max="100" value=${form.amount} onInput=${(e) => setForm({ ...form, amount: e.target.value })} />
      </label>
      <label class="field"><span>What for?</span>
        <input value=${form.reason} maxlength="100" onInput=${(e) => setForm({ ...form, reason: e.target.value })} placeholder="Best Rudolph impression" />
      </label>
      <button class="btn gold block" disabled=${busy || !form.userId || !form.reason.trim() || !form.amount} onClick=${give}>Give points</button>
    <//>`}
  </div>`;
}

export function Scores({ tourId, tab }) {
  const s = useStore();
  const q = useApi(() => api.get(`/tours/${tourId}/leaderboard`), [tourId]);
  usePoll(q.reload, 10000);
  const setTab = (t) => navigate(`/scores${tourId !== s.boot.activeTourId ? `/${tourId}` : ''}?tab=${t}`, { replace: true });
  return html`<${Loaded} q=${q}>
    ${(d) => html`<${Page} title=${`🏆 ${d.tour.year} scores`}>
      <${Tabs} tabs=${[['players', '👪 Players'], ['displays', '🏠 Displays'], ['awards', '🏅 Awards']]} value=${tab} onChange=${setTab} />
      ${tab === 'players' &&
      html`<${PlayersTable} players=${d.players} />
        ${s.user.is_admin && html`<${BonusPanel} tourId=${tourId} players=${d.players} bonus=${d.bonus} reload=${q.reload} />`}`}
      ${tab === 'displays' && html`<${DisplaysTable} displays=${d.displays} tour=${d.tour} />`}
      ${tab === 'awards' && html`<${Awards} awards=${d.awards} tour=${d.tour} />`}
    <//>`}
  <//>`;
}

// -------------------------------------------------------------- History ----

export function History() {
  const q = useApi(() => api.get('/history'), []);
  return html`<${Page} title="📜 History" back="/more">
    <${Loaded} q=${q}>
      ${(d) =>
        d.tours.length === 0
          ? html`<${Empty} emoji="📜" title="No tours yet">Your first tour will appear here.<//>`
          : html`
              ${d.tours.map(
                (t) => html`<a class="card" key=${t.id} href=${`#/history/${t.id}`} style="display:block;text-decoration:none;color:inherit">
                  <div class="row between">
                    <div>
                      <div class="kicker">${t.year}${t.is_active ? ' · Current tour' : ''}</div>
                      <h2 style="margin:0">${t.name}</h2>
                    </div>
                    <span class="muted" style="font-size:24px">›</span>
                  </div>
                  <div class="row wrap mt" style="gap:6px">
                    <span class="chip">📍 ${t.visited}/${t.stops} stops</span>
                    ${t.photos > 0 && html`<span class="chip blue">📷 ${t.photos}</span>`}
                    ${t.best && html`<span class="chip gold">🏆 ${t.best.name} · ${fmt(t.best.avg)}</span>`}
                  </div>
                  ${t.champions.length > 0 &&
                  html`<div class="row mt"><span class="bold">👑 Champion:</span>
                    ${t.champions.map((c) => html`<span class="row" key=${c.user.id} style="gap:6px"><${Avatar} user=${c.user} size="xs" />${c.user.name}</span>`)}
                  </div>`}
                </a>`,
              )}
              ${d.hallOfFame.length > 0 &&
              html`<div class="card">
                <h2>🌟 Hall of Fame</h2>
                <table class="table">
                  <thead><tr><th></th><th>👑 Titles</th><th>🏅 Awards</th><th>⭐ Points</th></tr></thead>
                  <tbody>
                    ${d.hallOfFame.map(
                      (h) => html`<tr key=${h.user.id}>
                        <td><a class="row" href=${`#/people/${h.user.id}`} style="color:inherit;text-decoration:none;gap:6px"><${Avatar} user=${h.user} size="xs" /><b>${h.user.name}</b></a></td>
                        <td>${h.wins}</td>
                        <td>${h.awards}</td>
                        <td>${h.points}</td>
                      </tr>`,
                    )}
                  </tbody>
                </table>
              </div>`}
            `}
    <//>
  <//>`;
}

export function YearView({ tourId }) {
  const q = useApi(() => api.get(`/tours/${tourId}/leaderboard`), [tourId]);
  return html`<${Loaded} q=${q}>
    ${(d) => html`<${Page} title=${`${d.tour.year}: ${d.tour.name}`} back="/history">
      <div class="row wrap" style="gap:6px">
        <span class="chip">📍 ${d.totals.visited} of ${d.totals.stops} stops visited</span>
        <a class="chip blue" href=${`#/photos/${tourId}`}>📷 Photo album</a>
        <a class="chip" href=${`#/stops?tour=${tourId}`}>🗺️ Stops & map</a>
      </div>
      ${d.tour.notes && html`<div class="card"><div class="kicker">Notes</div><p class="pre">${d.tour.notes}</p></div>`}
      <h2 class="mt">🏅 Awards</h2>
      <${Awards} awards=${d.awards} tour=${d.tour} />
      <h2 class="mt">🏠 Displays</h2>
      <${DisplaysTable} displays=${d.displays} tour=${d.tour} />
      <h2 class="mt">👪 Players</h2>
      <${PlayersTable} players=${d.players} />
    <//>`}
  <//>`;
}

// -------------------------------------------------------------- Profile ----

function EditLook({ user, onClose }) {
  const [form, setForm] = useState({ avatar: user.avatar, color: user.color });
  const [busy, run] = useAction();
  const save = () => run(async () => {
    const r = await api.put('/me', form);
    store.set({ user: r.user });
    onClose(true);
  }, { success: 'Looking festive! ✨' });
  return html`<${Modal} title="Change my look" onClose=${() => onClose(false)}>
    <div class="center mb"><${Avatar} user=${{ ...user, ...form }} size="xl" /></div>
    <${AvatarPicker} value=${form.avatar} onChange=${(avatar) => setForm({ ...form, avatar })} />
    <div class="mt"><${ColorPicker} value=${form.color} onChange=${(color) => setForm({ ...form, color })} /></div>
    <button class="btn primary block mt" disabled=${busy} onClick=${save}>Save</button>
  <//>`;
}

export function Profile({ id }) {
  const s = useStore();
  const q = useApi(() => api.get(`/users/${id}/profile`), [id]);
  const [editing, setEditing] = useState(false);
  return html`<${Loaded} q=${q}>
    ${(d) => {
      const allAwards = d.years.flatMap((y) => y.awards.map((a) => ({ ...a, year: y.tour.year })));
      const titles = d.years.filter((y) => y.rank === 1 && y.total > 0).length;
      return html`<${Page} back="/more">
        <div class="card hero center" style="margin-top:14px">
          <${Avatar} user=${d.user} size="xl" />
          <h1 class="mt">${d.user.name}</h1>
          <div class="row wrap" style="justify-content:center;gap:6px">
            <span class="chip">🗓️ ${d.years.length} tour${d.years.length === 1 ? '' : 's'}</span>
            ${titles > 0 && html`<span class="chip gold">👑 ${titles}× champion</span>`}
            ${allAwards.length > 0 && html`<span class="chip purple">🏅 ${allAwards.length} awards</span>`}
          </div>
          ${s.user.id === d.user.id && html`<button class="btn small ghost mt" onClick=${() => setEditing(true)}>🎨 Change my look</button>`}
        </div>
        ${allAwards.length > 0 &&
        html`<div class="card">
          <h2>🏆 Trophy cabinet</h2>
          <div class="row wrap" style="gap:8px">
            ${allAwards.map((a, i) => html`<span class="chip gold" key=${i} title=${a.detail}>${a.emoji} ${a.title} · ${a.year}</span>`)}
          </div>
        </div>`}
        ${d.years.map(
          (y) => html`<div class="card" key=${y.tour.id}>
            <div class="row between">
              <div><div class="kicker">${y.tour.year}</div><h3 style="margin:0">${y.tour.name}</h3></div>
              ${y.rank && html`<div class="center"><div style="font-size:28px">${medal(y.rank)}</div><div class="tiny muted">of ${y.of}</div></div>`}
            </div>
            <div class="grid3 mt center">
              <div><div class="bold" style="font-size:22px">${y.total}</div><div class="tiny muted">points</div></div>
              <div><div class="bold" style="font-size:22px">${y.ratings}</div><div class="tiny muted">displays scored</div></div>
              <div><div class="bold" style="font-size:22px">${fmt(y.avgGiven)}</div><div class="tiny muted">average given</div></div>
            </div>
            ${y.favourite && html`<p class="small mt">❤️ Top score: <a href=${`#/stop/${y.favourite.stop_id}`}>${y.favourite.name}</a> (${fmt(y.favourite.overall)})</p>`}
            ${y.golden && html`<p class="small">🏅 Golden Bauble: <a href=${`#/stop/${y.golden.stop_id}`}>${y.golden.name}</a></p>`}
            ${y.awards.length > 0 && html`<div class="row wrap mt" style="gap:6px">${y.awards.map((a, i) => html`<span class="chip gold" key=${i}>${a.emoji} ${a.title}</span>`)}</div>`}
          </div>`,
        )}
        ${editing &&
        html`<${EditLook}
          user=${d.user}
          onClose=${(changed) => {
            setEditing(false);
            if (changed) q.reload();
          }}
        />`}
      <//>`;
    }}
  <//>`;
}

// ---------------------------------------------------------------- Album ----

export function Album({ tourId }) {
  const s = useStore();
  const q = useApi(() => api.get(`/tours/${tourId}/photos`), [tourId]);
  const [view, setView] = useState(null);
  return html`<${Loaded} q=${q}>
    ${(d) => html`<${Page} title=${`📷 ${d.tour.year} album`} back="/more">
      ${d.photos.length === 0
        ? html`<${Empty} emoji="📷" title="No photos yet">
            ${!s.boot.photoUploads ? 'Photo uploads are switched off.' : "Add photos from each stop's page."}
          <//>`
        : html`<div class="photo-grid">
            ${d.photos.map(
              (p) => html`<button key=${p.id} onClick=${() => setView(p)} aria-label=${p.caption || p.stop_name || 'Photo'}>
                <img src=${`/api/photos/${p.id}/file`} loading="lazy" alt=${p.caption || 'Photo'} />
              </button>`,
            )}
          </div>`}
      ${view &&
      html`<${PhotoLightbox}
        photo=${view}
        people=${[]}
        onClose=${() => setView(null)}
        onDeleted=${() => {
          setView(null);
          q.reload();
        }}
      />`}
    <//>`}
  <//>`;
}

// ---------------------------------------------------------------- Place ----

export function PlacePage({ id }) {
  const q = useApi(() => api.get(`/places/${id}`), [id]);
  return html`<${Loaded} q=${q}>
    ${(d) => html`<${Page} title=${d.place.name} back="/stops">
      ${d.place.address && d.place.address !== d.place.name && html`<p class="muted">${d.place.address}</p>`}
      <div class="list mt">
        ${d.visits.map(
          (v) => html`<a class="item" key=${v.stop_id} href=${`#/stop/${v.stop_id}`}>
            <div class="bold" style="font-size:20px;min-width:56px">${v.year}</div>
            <div class="grow"><div class="title">${v.tour_name}</div>${v.blurb && html`<div class="sub clamp">${v.blurb}</div>`}</div>
            <span class="score-pill">${v.avg != null ? `${scoreFace(v.avg)} ${fmt(v.avg)}` : '🤫'}</span>
          </a>`,
        )}
      </div>
    <//>`}
  <//>`;
}

