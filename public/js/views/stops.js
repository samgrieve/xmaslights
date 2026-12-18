import { html } from '../lib.js';
import { api } from '../api.js';
import { navigate } from '../router.js';
import { useStore } from '../store.js';
import { StopsMap } from '../map.js';
import { Empty, Loaded, Page, Tabs, fmt, scoreFace, useApi, usePoll } from '../ui.js';

function StopRow({ stop, participantCount }) {
  const chips = [];
  if (stop.status === 'visited') {
    if (stop.revealed && stop.avg != null) chips.push(html`<span class="chip gold">${scoreFace(stop.avg)} ${fmt(stop.avg)}</span>`);
    else chips.push(html`<span class="chip">🤫 ${stop.votes}/${participantCount} voted</span>`);
    if (!stop.rated_by_me) chips.push(html`<span class="chip red">Needs your score</span>`);
  }
  if (stop.status === 'skipped') chips.push(html`<span class="chip">⏭ Skipped</span>`);
  if (stop.photos) chips.push(html`<span class="chip blue">📷 ${stop.photos}</span>`);
  if (stop.past_visits) chips.push(html`<span class="chip purple">↺ Seen before</span>`);
  return html`<a class=${`item ${stop.status !== 'todo' ? 'done' : ''}`} href=${`#/stop/${stop.id}`}>
    <div class=${`stop-num ${stop.status}`}>${stop.number}</div>
    <div class="grow">
      <div class="title">${stop.name}</div>
      ${stop.address && stop.address !== stop.name && html`<div class="sub ellipsis">${stop.address}</div>`}
      ${chips.length > 0 && html`<div class="row wrap" style="gap:6px;margin-top:6px">${chips}</div>`}
    </div>
    <span class="muted">›</span>
  </a>`;
}

export function StopsPage({ tourId, mode }) {
  const s = useStore();
  const q = useApi(() => api.get(`/tours/${tourId}/stops`), [tourId]);
  usePoll(q.reload, 10000);
  const setMode = (m) => navigate(`/stops?view=${m}${tourId !== s.boot.activeTourId ? `&tour=${tourId}` : ''}`, { replace: true });

  return html`<${Loaded} q=${q}>
    ${(d) => {
      const next = d.stops.find((x) => x.status === 'todo');
      const missing = d.stops.filter((x) => x.lat == null || x.lng == null);
      return html`<${Page}
        title=${`📍 ${d.tour.year} stops`}
        actions=${s.user.is_admin && html`<a class="btn small ghost" href=${`#/admin/tour/${tourId}`}>✏️ Edit</a>`}
      >
        <${Tabs} tabs=${[['list', '📋 List'], ['map', '🗺️ Map']]} value=${mode} onChange=${setMode} />
        ${d.stops.length === 0
          ? html`<${Empty} emoji="🏠" title="No stops yet">
              ${s.user.is_admin ? html`<a href=${`#/admin/tour/${tourId}`}>Add some houses</a> to get started.` : 'A grown-up needs to add them.'}
            <//>`
          : mode === 'map'
            ? html`<${StopsMap} stops=${d.stops} nextId=${next?.id} />
                ${missing.length > 0 &&
                html`<p class="muted small mt">
                  ${missing.length} stop${missing.length > 1 ? 's are' : ' is'} not on the map yet${s.user.is_admin ? html` — <a href=${`#/admin/tour/${tourId}`}>find their pins</a>` : ''}.
                </p>`}`
            : html`<div class="list">${d.stops.map((st) => html`<${StopRow} key=${st.id} stop=${st} participantCount=${d.participantCount} />`)}</div>`}
      <//>`;
    }}
  <//>`;
}
