import { html, useEffect, useRef, useState } from '../lib.js';
import { api } from '../api.js';
import { store, toast, useStore } from '../store.js';
import { Avatar, AvatarStack, Loaded, Page, confetti, fmt, plural, scoreFace, useAction, useApi, usePoll, userById } from '../ui.js';

// The Golden Bauble ceremony. Everyone secretly gives one bauble to their
// favourite house of the night, then the picks are revealed together and the
// People's Choice is crowned.

const STEP = 1.7; // seconds between each person's reveal
const NAME_DELAY = 0.9; // pause between "X's bauble goes to…" and the house
const SCORE_STEP = 0.9; // seconds between each tied house's score

// 7.33 v 7.28 would both show as 7.3, so use more detail when it's that close.
function tieDp(tied) {
  return new Set(tied.map((t) => fmt(t.avg))).size < new Set(tied.map((t) => t.avg)).size ? 2 : 1;
}

// Shown before the winner when houses tie on baubles: the judges' average
// scores settle it, one by one.
function TieBreak({ d, at, anim, start }) {
  const { tie } = d;
  const names = (list) => list.map((t) => t.name).join(' and ');
  const most = d.tally[0].count;
  const best = Math.max(...tie.tied.map((t) => t.avg ?? -1));
  return html`<div class=${`card center ${anim}`} style=${at(start)}>
    <div style="font-size:48px">🤯</div>
    <h2>It's a tie!</h2>
    <p class="muted">${names(tie.tied)} have ${plural(most, 'Golden Bauble')} each.</p>
    ${tie.outcome === 'secret'
      ? html`<p class="mt">
            The judges' scores would settle it, but the scores at ${tie.secret.map(
              (t, i) => html`${i > 0 ? ' and ' : ''}<a href=${`#/stop/${t.stop_id}`}>${t.name}</a>`,
            )} are still secret. Reveal them to break the tie.
          </p>`
      : html`<p class="bold mt">So it comes down to the judges' scores…</p>
          <div class="list mt" style="text-align:left">
            ${tie.tied.map(
              (t, i) => html`<div class=${`item ${anim}`} style=${at(start + 1 + i * SCORE_STEP)} key=${t.stop_id}>
                <div class="grow title">${t.name}</div>
                <span class=${`score-pill ${t.avg === best ? '' : 'secret'}`}>${scoreFace(t.avg)} ${fmt(t.avg, tieDp(tie.tied))}</span>
              </div>`,
            )}
          </div>
          ${tie.outcome === 'level' && html`<p class="bold mt">Level on scores too!</p>`}`}
  </div>`;
}

function Intro({ d }) {
  return html`<div class="card gold center">
    <div style="font-size:56px">🏅</div>
    <h2>The Golden Bauble Ceremony</h2>
    <p class="muted">
      Everyone secretly gives one Golden Bauble to their favourite house of the night. When everyone has chosen,
      reveal them together to crown the <b>People's Choice</b>.
    </p>
    ${d.stopsLeft > 0 &&
    html`<p class="small mt">
      🚗 ${plural(d.stopsLeft, 'stop')} still to go. You can pick now and change your mind right up until the reveal.
    </p>`}
  </div>`;
}

function Picker({ d, onPicked }) {
  const actor = store.actor();
  const [open, setOpen] = useState(!d.mine);
  const [busy, run] = useAction();

  if (!d.canPick) {
    return html`<div class="card center muted">
      <div style="font-size:36px">🤷</div>
      ${actor.name} hasn't scored any houses yet. Score at least one to get a Golden Bauble.
    </div>`;
  }

  const pick = (stopId) =>
    run(async () => {
      const r = await api.put(`/tours/${d.tour.id}/baubles`, { stopId });
      onPicked(r);
      setOpen(false);
      toast(stopId ? '🤐 Golden Bauble sealed!' : 'Golden Bauble taken back', 'success');
    });

  if (d.mine && !open) {
    return html`<div class="card center sealed">
      <div style="font-size:48px">🤐</div>
      <h2>${actor.name}, your bauble is sealed!</h2>
      <p class="muted">Nobody can see where it went until the big reveal.</p>
      <button class="btn small ghost mt" onClick=${() => setOpen(true)}>👀 Peek or change</button>
    </div>`;
  }

  return html`<div class="card">
    <h2>🏅 ${actor.name}, where does your Golden Bauble go?</h2>
    <p class="muted small">Pick your favourite house from the ones you scored. Shh, keep it secret!</p>
    <div class="list mt" role="radiogroup" aria-label="Your favourite house">
      ${d.options.map((o) => {
        const on = d.mine?.stop_id === o.stop_id;
        return html`<button
          key=${o.stop_id}
          role="radio"
          aria-checked=${on}
          class=${`item bauble-opt ${on ? 'on' : ''}`}
          disabled=${busy}
          onClick=${() => (on ? setOpen(false) : pick(o.stop_id))}
        >
          <span class="stop-num visited">${o.number}</span>
          <span class="grow">
            <span class="title">${o.name}</span>
            ${o.address && o.address !== o.name && html`<span class="sub ellipsis">${o.address}</span>`}
          </span>
          <span class="chip">${scoreFace(o.my_overall)} ${fmt(o.my_overall)}</span>
          <span class="ball" aria-hidden="true">${on ? '🏅' : ''}</span>
        </button>`;
      })}
    </div>
    <p class="muted tiny mt">The number in the chip is the score you gave.</p>
    ${d.mine &&
    html`<div class="row between mt">
      <button class="linkbtn small" disabled=${busy} onClick=${() => confirm('Take your Golden Bauble back?') && pick(null)}>Take it back</button>
      <button class="btn small" onClick=${() => setOpen(false)}>🤐 Hide it</button>
    </div>`}
  </div>`;
}

function WhoHasPicked({ d, onRevealed }) {
  const [busy, run] = useAction();
  const people = d.participants.filter((p) => d.eligible.includes(p.id));
  const waiting = people.filter((p) => !d.picked.includes(p.id));

  const reveal = () => {
    const worries = [];
    if (waiting.length) worries.push(`${waiting.map((p) => p.name).join(', ')} still ${waiting.length === 1 ? 'has' : 'have'}n't picked, and won't be able to afterwards.`);
    if (d.stopsLeft > 0) worries.push(`There ${d.stopsLeft === 1 ? 'is' : 'are'} still ${plural(d.stopsLeft, 'stop')} to visit.`);
    if (worries.length && !confirm(`${worries.join('\n')}\n\nReveal the Golden Baubles anyway?`)) return;
    run(async () => onRevealed(await api.post(`/tours/${d.tour.id}/baubles/reveal`)));
  };

  if (!people.length) return null;
  return html`<div class="card">
    <h2>🤫 Who has picked?</h2>
    <p class="muted">${d.picked.length} of ${people.length} picked.${d.allPicked ? ' Everyone is in!' : ''}</p>
    <div class="voters mt">
      ${people.map((p) => {
        const done = d.picked.includes(p.id);
        return html`<div class="voter" key=${p.id}>
          <span class="tick" data-mark=${done ? '🏅' : '⏳'}><${Avatar} user=${p} dim=${!done} /></span>
          <span class="ellipsis" style="max-width:62px">${p.name}</span>
        </div>`;
      })}
    </div>
    ${d.picked.length > 0 &&
    (d.allPicked
      ? html`<button class="btn gold big block mt" disabled=${busy} onClick=${reveal}>🥁 Reveal the Golden Baubles!</button>`
      : html`<div class="center mt"><button class="linkbtn small" disabled=${busy} onClick=${reveal}>Reveal now without waiting</button></div>`)}
  </div>`;
}

function Reveal({ d, animate, onHidden }) {
  const s = useStore();
  const [phase, setPhase] = useState(animate ? 'drum' : 'show');
  const [busy, run] = useAction();
  const picks = d.picks || [];
  const tieAt = picks.length * STEP + 0.3;
  const settled = d.tie && d.tie.outcome !== 'secret';
  // With a tie, the winner waits until every tied house's score is in.
  const finale = d.tie ? tieAt + (settled ? 1.8 + d.tie.tied.length * SCORE_STEP : 1.8) : tieAt;

  useEffect(() => {
    if (!animate) return undefined;
    const t1 = setTimeout(() => setPhase('show'), 1800);
    const t2 = setTimeout(() => confetti({ count: 180, duration: 3200 }), 1800 + finale * 1000);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, []);

  if (phase === 'drum') {
    return html`<div class="card gold center" style="padding:48px 16px">
      <div style="font-size:72px;animation:pulse .3s infinite">🥁</div>
      <h2 class="mt">The Golden Baubles go to…</h2>
    </div>`;
  }

  const at = (sec) => (animate ? `animation-delay:${sec}s` : '');
  const anim = animate ? 'reveal-in' : '';
  const person = (id) => userById(d.participants, id) || { id, name: 'Someone', avatar: '❔', color: '#555' };
  const winners = d.winners || [];
  const shared = winners.length > 1;
  const most = d.tally?.[0]?.count || 0;
  const kicker = !shared
    ? "People's Choice"
    : d.tie?.outcome === 'secret'
      ? "Joint People's Choice, for now"
      : "Joint People's Choice!";
  const detail = d.tie?.outcome === 'scores'
    ? `${plural(most, 'Golden Bauble')} and the higher score`
    : `${plural(most, 'Golden Bauble')}${shared ? ' each' : ''}`;

  const hide = () =>
    confirm('Hide the Golden Baubles again so people can change their picks?') &&
    run(async () => onHidden(await api.post(`/tours/${d.tour.id}/baubles/hide`)));

  return html`
    <div class="card">
      <div class="kicker">The Golden Baubles</div>
      ${picks.map((p, i) => {
        const u = person(p.user_id);
        return html`<div class=${`judge ${anim}`} style=${at(i * STEP)} key=${p.user_id}>
          <${Avatar} user=${u} />
          <div class="grow">
            <div class="muted small bold">${u.name}'s Golden Bauble goes to…</div>
            <div class=${`bauble-house ${anim}`} style=${at(i * STEP + NAME_DELAY)}>🏅 ${p.name}</div>
          </div>
        </div>`;
      })}
    </div>

    ${d.tie && html`<${TieBreak} d=${d} at=${at} anim=${anim} start=${tieAt} />`}

    ${winners.length > 0 &&
    html`<div class=${`card gold center ${anim}`} style=${at(finale)}>
      <div style="font-size:60px">🏆</div>
      <div class="kicker">${kicker}</div>
      ${winners.map(
        (w) => html`<h1 key=${w.stop_id} style="margin:6px 0"><a href=${`#/stop/${w.stop_id}`} style="color:inherit">${w.name}</a></h1>`,
      )}
      <p class="muted bold">${detail}</p>
    </div>`}

    ${d.tally?.length > 0 &&
    html`<div class=${`card ${anim}`} style=${at(finale + 0.4)}>
      <h2>📊 The tally</h2>
      <div class="list">
        ${d.tally.map(
          (t) => html`<a class="item" key=${t.stop_id} href=${`#/stop/${t.stop_id}`}>
            <div class="grow">
              <div class="title">${t.name}</div>
              ${t.avg != null && html`<div class="sub">Judges' average ${fmt(t.avg)}</div>`}
              <div class="bar-track mt"><div class="bar-fill" style=${`width:${(t.count / most) * 100}%`}></div></div>
            </div>
            <${AvatarStack} users=${t.from.map(person)} />
            <span class="score-pill">${t.count}</span>
          </a>`,
        )}
      </div>
    </div>`}

    <div class="center mt">
      <a class="btn ghost" href="#/scores?tab=awards">See all the awards ›</a>
    </div>
    ${s.user.is_admin &&
    html`<div class="center mt"><button class="linkbtn small" disabled=${busy} onClick=${hide}>Hide the baubles again</button></div>`}
  `;
}

export function Ceremony({ tourId }) {
  const q = useApi(() => api.get(`/tours/${tourId}/baubles`), [tourId]);
  usePoll(q.reload, 4000);
  const prevRevealed = useRef(null);
  const [animate, setAnimate] = useState(false);

  // Everyone's phone plays the reveal when anyone presses the button.
  useEffect(() => {
    if (!q.data) return;
    const now = q.data.revealed;
    if (prevRevealed.current === false && now) setAnimate(true);
    if (!now) setAnimate(false);
    prevRevealed.current = now;
  }, [q.data]);

  return html`<${Loaded} q=${q}>
    ${(d) => html`<${Page} title="Golden Baubles" back="/">
      ${d.revealed
        ? html`<${Reveal} d=${d} animate=${animate} key=${animate ? 'anim' : 'static'} onHidden=${(r) => q.setData(r)} />`
        : html`
            <${Intro} d=${d} />
            <${Picker} d=${d} onPicked=${(r) => q.setData(r)} key=${`picker-${store.actingAsId() || 'me'}`} />
            <${WhoHasPicked} d=${d} onRevealed=${(r) => q.setData(r)} />
          `}
    <//>`}
  <//>`;
}
