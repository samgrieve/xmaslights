import { html } from '../lib.js';
import { api } from '../api.js';
import { navigate } from '../router.js';
import { store, useStore } from '../store.js';
import { Avatar, Empty, Loaded, directionsUrl, fmt, medal, scoreFace, useAction, useApi, usePoll } from '../ui.js';

function Progress({ progress }) {
  const visited = progress.filter((s) => s === 'visited').length;
  return html`<div>
    <div class="bulbs" aria-label=${`${visited} of ${progress.length} stops visited`}>
      ${progress.map((s, i) => html`<i key=${i} class=${s} />`)}
    </div>
    <div class="muted small bold">${visited} of ${progress.length} stops lit up</div>
  </div>`;
}

export function NextStopCard({ stop, onChange }) {
  const [busy, run] = useAction();
  const arrive = () =>
    run(async () => {
      await api.post(`/stops/${stop.id}/status`, { status: 'visited' });
      navigate(`/stop/${stop.id}`);
    });
  const skip = () => {
    if (!confirm(`Skip ${stop.name}?`)) return;
    run(async () => {
      await api.post(`/stops/${stop.id}/status`, { status: 'skipped' });
      onChange?.();
    });
  };
  return html`<div class="card">
    <div class="kicker">Next stop</div>
    <a class="row top" href=${`#/stop/${stop.id}`} style="text-decoration:none;color:inherit">
      <div class="stop-num big">${stop.number}</div>
      <div class="grow">
        <h2 style="margin:0">${stop.name}</h2>
        ${stop.address && stop.address !== stop.name && html`<div class="muted small">${stop.address}</div>`}
        ${stop.blurb && html`<p class="clamp small">${stop.blurb}</p>`}
      </div>
    </a>
    <div class="grid2 mt">
      <a class="btn blue" href=${directionsUrl(stop)} target="_blank" rel="noopener">🧭 Directions</a>
      <button class="btn green" onClick=${arrive} disabled=${busy}>📍 We're here!</button>
    </div>
    <div class="center mt"><button class="linkbtn small muted" onClick=${skip} disabled=${busy}>Skip this one</button></div>
  </div>`;
}

export function Home({ tourId }) {
  const s = useStore();
  const q = useApi(() => api.get(`/tours/${tourId}/summary`), [tourId]);
  usePoll(q.reload, 8000);
  const actor = store.actor();

  return html`<${Loaded} q=${q}>
    ${(d) => {
      const { tour } = d;
      const noStops = d.progress.length === 0;
      return html`
        <div class="card hero" style="margin-top:14px">
          <div class="row between">
            <div class="kicker">${tour.year} · ${tour.status === 'finished' ? 'Finished' : tour.status === 'planning' ? 'Getting ready' : 'Tour night!'}</div>
            <a href=${`#/people/${actor.id}`}><${Avatar} user=${actor} size="sm" /></a>
          </div>
          <h1>${tour.name}</h1>
          ${noStops
            ? html`<p class="muted">No stops yet.</p>`
            : html`<${Progress} progress=${d.progress} />`}
          ${tour.status === 'finished' &&
          html`<a class="btn gold block mt" href="#/scores?tab=awards">🏆 See the awards</a>`}
        </div>

        ${noStops &&
        (s.user.is_admin
          ? html`<${Empty} emoji="🏠" title="Add the houses">
              Paste in the list from the news site and we'll set up the route.
              <div class="mt"><a class="btn primary" href=${`#/admin/tour/${tour.id}`}>Add stops</a></div>
            <//>`
          : html`<${Empty} emoji="🏠" title="No stops yet">A grown-up needs to add this year's houses.<//>`)}

        ${d.unrated.length > 0 &&
        html`<div class="card gold">
          <div class="kicker" style="color:var(--gold)">⭐ Score time, ${actor.name}!</div>
          <p>You haven't scored ${d.unrated.length === 1 ? 'this one' : 'these'} yet:</p>
          <div class="list mt">
            ${d.unrated.map(
              (st) => html`<a key=${st.id} class="item" href=${`#/stop/${st.id}`}>
                <div class="stop-num visited">${st.number}</div>
                <div class="grow title ellipsis">${st.name}</div>
                <span class="btn small gold">Score it</span>
              </a>`,
            )}
          </div>
        </div>`}

        ${d.last &&
        d.last.rated_by_me &&
        !d.last.revealed &&
        html`<a class="card row" href=${`#/stop/${d.last.id}`} style="text-decoration:none;color:inherit">
          <div style="font-size:36px">🥁</div>
          <div class="grow">
            <div class="kicker">Last stop: ${d.last.name}</div>
            <div class="bold">${d.last.votes} of ${d.participants.length} judges have voted</div>
            <div class="muted small">Tap to see who we're waiting for, then reveal the scores!</div>
          </div>
        </a>`}

        ${d.next
          ? html`<${NextStopCard} stop=${d.next} onChange=${q.reload} />`
          : !noStops &&
            tour.status !== 'finished' &&
            html`<div class="card green center">
              <div style="font-size:48px">🎉</div>
              <h2>That's every stop!</h2>
              <p>What a night. Time to find out who won.</p>
              <a class="btn gold mt" href="#/scores?tab=awards">🏆 See the awards</a>
            </div>`}

        <div class="grid2">
          <a class="card tight" href="#/bingo" style="text-decoration:none;color:inherit;margin:0">
            <div style="font-size:30px">🎱</div>
            <div class="bold">Lights Bingo</div>
            <div class="muted small">${d.bingo.lines ? `${d.bingo.lines} line${d.bingo.lines > 1 ? 's' : ''}!` : 'Spot to win'}</div>
          </a>
          <a class="card tight" href="#/trivia" style="text-decoration:none;color:inherit;margin:0">
            <div style="font-size:30px">🤓</div>
            <div class="bold">Car Trivia</div>
            <div class="muted small">${d.trivia.answered ? `${d.trivia.correct} of ${d.trivia.answered} right` : 'Quiz between stops'}</div>
          </a>
          <a class="card tight" href="#/spotter" style="text-decoration:none;color:inherit;margin:0">
            <div style="font-size:30px">🦌</div>
            <div class="bold">Spotter</div>
            <div class="muted small">Count reindeer & more</div>
          </a>
          <a class="card tight" href="#/cracker" style="text-decoration:none;color:inherit;margin:0">
            <div style="font-size:30px">🎉</div>
            <div class="bold">Pull a cracker</div>
            <div class="muted small">Terrible jokes</div>
          </a>
        </div>

        ${d.players.some((p) => p.total > 0) &&
        html`<div class="card">
          <div class="row between"><h2>🏆 Points</h2><a class="small bold" href="#/scores">All scores ›</a></div>
          <div class="list">
            ${d.players.map(
              (p) => html`<a key=${p.user.id} class="row" href=${`#/people/${p.user.id}`} style="text-decoration:none;color:inherit">
                <span class="rank">${medal(p.rank)}</span>
                <${Avatar} user=${p.user} size="sm" />
                <span class="grow bold ellipsis">${p.user.name}</span>
                <span class="score-pill" style="font-size:15px;min-width:44px">${p.total}</span>
              </a>`,
            )}
          </div>
        </div>`}

        ${d.best &&
        html`<a class="card row" href=${`#/stop/${d.best.stop_id}`} style="text-decoration:none;color:inherit">
          <div style="font-size:36px">👑</div>
          <div class="grow">
            <div class="kicker">Best display so far</div>
            <div class="bold">${d.best.name}</div>
          </div>
          <span class="score-pill">${scoreFace(d.best.avg)} ${fmt(d.best.avg)}</span>
        </a>`}
      `;
    }}
  <//>`;
}
