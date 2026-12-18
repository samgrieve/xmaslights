import { html, useEffect, useRef, useState } from '../lib.js';
import { api } from '../api.js';
import { store, toast, useStore } from '../store.js';
import {
  Avatar,
  Loaded,
  Modal,
  confetti,
  directionsUrl,
  fmt,
  scoreFace,
  shrinkImage,
  useAction,
  useApi,
  usePoll,
  userById,
} from '../ui.js';

const range10 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

// --------------------------------------------------------------- header ----

function StopHeader({ d, reload }) {
  const { stop, tour } = d;
  const s = useStore();
  const [busy, run] = useAction();
  const setStatus = (status) => run(async () => {
    await api.post(`/stops/${stop.id}/status`, { status });
    reload();
  });
  const locked = tour.status === 'finished';
  return html`<div class="card" style="margin-top:14px">
    <div class="row top">
      <div class=${`stop-num big ${stop.status}`}>${stop.number}</div>
      <div class="grow">
        <div class="kicker">${tour.name.includes(String(tour.year)) ? tour.name : `${tour.year} · ${tour.name}`}</div>
        <h1 style="margin:0">${stop.name}</h1>
        ${stop.address && stop.address !== stop.name && html`<div class="muted">${stop.address}</div>`}
      </div>
      ${s.user.is_admin && html`<a class="btn icon ghost" href=${`#/admin/tour/${tour.id}?edit=${stop.id}`} aria-label="Edit stop">✏️</a>`}
    </div>
    ${stop.blurb && html`<p class="pre mt">${stop.blurb}</p>`}
    <div class="row wrap mt">
      <a class="btn blue grow" href=${directionsUrl(stop)} target="_blank" rel="noopener">🧭 Directions</a>
      ${!locked && stop.status === 'todo' && html`<button class="btn green grow" disabled=${busy} onClick=${() => setStatus('visited')}>📍 We're here!</button>`}
    </div>
    <div class="row wrap mt" style="gap:6px">
      ${stop.status === 'visited' && html`<span class="chip green">✅ Visited</span>`}
      ${stop.status === 'skipped' && html`<span class="chip">⏭ Skipped</span>`}
      ${!locked && stop.status === 'todo' && html`<button class="linkbtn small" disabled=${busy} onClick=${() => confirm('Skip this stop?') && setStatus('skipped')}>Skip this one</button>`}
      ${!locked && stop.status !== 'todo' && html`<button class="linkbtn small" disabled=${busy} onClick=${() => setStatus('todo')}>Mark as not visited</button>`}
    </div>
  </div>`;
}

// -------------------------------------------------------------- scoring ----

function ScoreForm({ d, reload }) {
  const actor = store.actor();
  const mine = d.ratings.find((r) => r.user_id === actor.id);
  const [editing, setEditing] = useState(!mine);
  const [scores, setScores] = useState(mine?.scores || {});
  const [comment, setComment] = useState(mine?.comment || '');
  const [golden, setGolden] = useState(mine?.golden || false);
  const [busy, run] = useAction();
  const cats = d.tour.categories;
  const locked = d.tour.status === 'finished';

  const chosen = cats.map((c) => scores[c.key]).filter((v) => v != null);
  const complete = chosen.length === cats.length;
  const preview = chosen.length ? chosen.reduce((a, b) => a + b, 0) / chosen.length : null;

  const save = () => run(async () => {
    await api.put(`/stops/${d.stop.id}/rating`, { scores, comment, golden });
    toast(mine ? '✏️ Score updated!' : `🔒 Locked in! +${d.points.rating} points`, 'success');
    setEditing(false);
    reload();
  });

  if (mine && !editing) {
    return html`<div class="card">
      <div class="row between">
        <div>
          <div class="kicker">${actor.name}'s score</div>
          <div class="row"><span class="score-big" style="font-size:44px">${fmt(mine.overall)}</span><span style="font-size:36px">${scoreFace(mine.overall)}</span></div>
        </div>
        ${!locked && html`<button class="btn small ghost" onClick=${() => setEditing(true)}>✏️ Change</button>`}
      </div>
      <div class="row wrap mt" style="gap:6px">
        ${cats.map((c) => html`<span key=${c.key} class="chip">${c.emoji} ${c.label} <b>${mine.scores[c.key]}</b></span>`)}
        ${mine.golden && html`<span class="chip gold">🏅 Golden Bauble</span>`}
      </div>
      ${mine.comment && html`<p class="muted mt">“${mine.comment}”</p>`}
    </div>`;
  }

  if (locked) {
    return html`<div class="card center muted">🔒 This tour is finished, so scores are locked.</div>`;
  }

  return html`<div class="card">
    <h2>⭐ ${actor.name}, score this display!</h2>
    <p class="muted small">Your scores stay secret until everyone has voted.</p>
    ${cats.map((c) => {
      const v = scores[c.key];
      return html`<div class="score-cat" key=${c.key}>
        <div class="label">
          <span style="font-size:24px">${c.emoji}</span>
          <div><b>${c.label}</b>${c.hint && html`<div class="muted small">${c.hint}</div>`}</div>
          <span class="val">${v ?? '–'}</span>
        </div>
        <div class="score-chips" role="radiogroup" aria-label=${c.label}>
          ${range10.map(
            (n) => html`<button
              key=${n}
              role="radio"
              aria-checked=${n === v}
              class=${n === v ? 'on' : v != null && n < v ? 'lit' : ''}
              onClick=${() => setScores({ ...scores, [c.key]: n })}
            >${n}</button>`,
          )}
        </div>
      </div>`;
    })}

    <button class=${`golden-toggle mt ${golden ? 'on' : ''}`} onClick=${() => setGolden(!golden)} aria-pressed=${golden}>
      <span class="ico">🏅</span>
      <span>
        <b>${golden ? 'Golden Bauble given!' : 'Give your Golden Bauble?'}</b>
        <div class="muted small">
          ${d.myGolden && d.myGolden.id !== d.stop.id
            ? `You gave it to ${d.myGolden.name}. Tap to move it here instead.`
            : 'You only get ONE for the whole tour — save it for your absolute favourite.'}
        </div>
      </span>
    </button>

    <label class="field"><span>Anything to say? (optional)</span>
      <input value=${comment} onInput=${(e) => setComment(e.target.value)} maxlength="280" placeholder="Best inflatable dinosaur ever!" />
    </label>

    <div class="row">
      ${preview != null && html`<div class="center" style="min-width:76px"><div style="font-size:32px">${scoreFace(preview)}</div><div class="bold">${fmt(preview)}</div></div>`}
      <button class="btn primary big grow" disabled=${busy || !complete} onClick=${save}>
        ${complete ? (mine ? 'Save changes' : '🔒 Lock in my score') : `Pick ${cats.length - chosen.length} more`}
      </button>
    </div>
    ${mine && html`<div class="center mt"><button class="linkbtn small" onClick=${() => setEditing(false)}>Cancel</button></div>`}
  </div>`;
}

// ------------------------------------------------------- votes & reveal ----

function Voters({ d }) {
  return html`<div class="voters">
    ${d.participants.map((p) => {
      const voted = d.voted.includes(p.id);
      return html`<div class="voter" key=${p.id}>
        <span class="tick" data-mark=${voted ? '✅' : '⏳'}><${Avatar} user=${p} dim=${!voted} /></span>
        <span class="ellipsis" style="max-width:62px">${p.name}</span>
      </div>`;
    })}
  </div>`;
}

function Results({ d, animate }) {
  const [phase, setPhase] = useState(animate ? 'drum' : 'show');
  const ratings = [...d.ratings].sort((a, b) => a.overall - b.overall);
  const step = 0.55;

  useEffect(() => {
    if (!animate) return undefined;
    const t1 = setTimeout(() => setPhase('show'), 1600);
    const t2 = setTimeout(() => d.summary?.avg >= 8 && confetti(), 1600 + (ratings.length + 1) * step * 1000);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, []);

  if (phase === 'drum') {
    return html`<div class="card gold center" style="padding:40px 16px">
      <div style="font-size:72px;animation:pulse .3s infinite">🥁</div>
      <h2 class="mt">Drumroll please…</h2>
    </div>`;
  }
  const delay = (i) => (animate ? `animation-delay:${i * step}s` : '');
  const sum = d.summary;
  return html`<div class="card">
    <div class="kicker">The judges' scores</div>
    ${ratings.map((r, i) => {
      const user = userById(d.participants, r.user_id) || { id: r.user_id, name: 'Someone', avatar: '❔', color: '#555' };
      return html`<div class=${`judge ${animate ? 'reveal-in' : ''}`} style=${delay(i)} key=${r.user_id}>
        <${Avatar} user=${user} />
        <div class="grow">
          <div class="bold">${user.name} ${r.golden ? '🏅' : ''}</div>
          ${r.comment && html`<div class="muted small">“${r.comment}”</div>`}
        </div>
        <span class="score-pill">${fmt(r.overall)}</span>
      </div>`;
    })}
    ${sum &&
    html`<div class=${`center mt ${animate ? 'reveal-in' : ''}`} style=${delay(ratings.length)}>
      <div style="font-size:52px">${scoreFace(sum.avg)}</div>
      <div class="score-big">${fmt(sum.avg)}</div>
      <div class="muted bold">average from ${sum.count} judge${sum.count > 1 ? 's' : ''}${sum.golden ? ` · 🏅 ×${sum.golden}` : ''}</div>
      <div class="cat-bars mt" style="text-align:left">
        ${d.tour.categories.map(
          (c) => html`<div class="r" key=${c.key}>
            <span>${c.emoji} ${c.label}</span>
            <div class="bar-track"><div class="bar-fill" style=${`width:${((sum.categories[c.key] || 0) / 10) * 100}%`}></div></div>
            <span>${fmt(sum.categories[c.key])}</span>
          </div>`,
        )}
      </div>
    </div>`}
  </div>`;
}

function Judging({ d, reload, animate }) {
  const [busy, run] = useAction();
  if (d.stop.revealed) return html`<${Results} d=${d} animate=${animate} key=${animate ? 'anim' : 'static'} />`;
  if (d.stop.status !== 'visited' && d.voted.length === 0) return null;
  const reveal = () => {
    if (!d.allVoted && !confirm("Not everyone has voted yet. Reveal anyway? (They can still score afterwards.)")) return;
    run(async () => {
      await api.post(`/stops/${d.stop.id}/reveal`);
      reload();
    });
  };
  return html`<div class="card">
    <h2>🤫 Secret scores</h2>
    <p class="muted">${d.voted.length} of ${d.participants.length} judges have voted.${d.allVoted ? ' Everyone is in!' : ''}</p>
    <div class="mt"><${Voters} d=${d} /></div>
    ${d.voted.length > 0 &&
    (d.allVoted
      ? html`<button class="btn gold big block mt" disabled=${busy} onClick=${reveal}>🥁 Reveal the scores!</button>`
      : html`<div class="center mt"><button class="linkbtn small" disabled=${busy} onClick=${reveal}>Reveal now without waiting</button></div>`)}
  </div>`;
}

// ----------------------------------------------------------- challenges ----

function TaskCard({ c, d, reload }) {
  const s = useStore();
  const actor = store.actor();
  const [busy, run] = useAction();
  const open = c.status === 'open' && d.tour.status !== 'finished';
  const toggle = (p) => {
    const entry = c.entries.find((e) => e.user_id === p.id);
    run(async () => {
      await api.post(`/challenges/${c.id}/entry`, { done: !entry?.done, as: p.id });
      reload();
    });
  };
  return html`<div class="card tight" style="margin:10px 0">
    <div class="row between"><span class="chip purple">🎯 Challenge · +${d.points.taskDone} each</span>${c.status === 'closed' && html`<span class="chip">Finished</span>`}</div>
    <h3 class="mt" style="font-size:19px">${c.prompt}</h3>
    <p class="muted small">${open ? 'Tap your face when you\'ve done it!' : 'Who did it:'}</p>
    <div class="voters mt">
      ${d.participants.map((p) => {
        const done = c.entries.some((e) => e.user_id === p.id && e.done);
        const canTap = open && (p.id === actor.id || s.user.is_admin);
        return html`<button
          key=${p.id}
          class="voter"
          style="background:none;border:0;color:inherit;font:inherit;cursor:pointer;padding:0"
          disabled=${!canTap || busy}
          onClick=${() => toggle(p)}
          aria-pressed=${done}
        >
          <span class="tick" data-mark=${done ? '✅' : ''}><${Avatar} user=${p} dim=${!done} /></span>
          <span class="ellipsis" style="max-width:62px">${p.name}</span>
        </button>`;
      })}
    </div>
    <${ChallengeFooter} c=${c} d=${d} reload=${reload} />
  </div>`;
}

function GuessCard({ c, d, reload }) {
  const actor = store.actor();
  const mine = c.entries.find((e) => e.user_id === actor.id);
  const [guess, setGuess] = useState(mine?.guess ?? '');
  const [answer, setAnswer] = useState('');
  const [busy, run] = useAction();
  const open = c.status === 'open' && d.tour.status !== 'finished';

  const lockGuess = (e) => {
    e.preventDefault();
    run(async () => {
      await api.post(`/challenges/${c.id}/entry`, { guess });
      toast('🤐 Guess locked in!', 'success');
      reload();
    });
  };
  const reveal = (e) => {
    e.preventDefault();
    run(async () => {
      const r = await api.post(`/challenges/${c.id}/close`, { answer });
      if (r.winners.length) confetti({ count: 90 });
      reload();
    });
  };

  if (!open) {
    const sorted = [...c.entries].filter((e) => e.guess != null).sort((a, b) => Math.abs(a.guess - c.answer) - Math.abs(b.guess - c.answer));
    return html`<div class="card tight" style="margin:10px 0">
      <span class="chip blue">🔢 Closest guess wins</span>
      <h3 class="mt" style="font-size:19px">${c.prompt}</h3>
      ${c.answer != null && html`<div class="center"><div class="muted small bold">The answer was</div><div class="score-big">${c.answer}</div></div>`}
      ${sorted.map((e) => {
        const u = userById(d.participants, e.user_id);
        return html`<div class="judge" key=${e.user_id}>
          <${Avatar} user=${u} size="sm" />
          <div class="grow bold">${u?.name || 'Someone'} ${e.winner ? `🏆 +${d.points.guessWin + (e.exact ? d.points.guessExact : 0)}` : ''}</div>
          <span class=${`score-pill ${e.winner ? '' : 'secret'}`}>${e.guess}</span>
        </div>`;
      })}
    </div>`;
  }

  const guessed = c.entries.filter((e) => e.has_guess).map((e) => e.user_id);
  return html`<div class="card tight" style="margin:10px 0">
    <div class="row between"><span class="chip blue">🔢 Closest guess · +${d.points.guessWin}</span></div>
    <h3 class="mt" style="font-size:19px">${c.prompt}</h3>
    <form class="row mt" onSubmit=${lockGuess}>
      <input type="number" inputmode="numeric" min="0" step="any" placeholder=${`${actor.name}'s guess`} value=${guess} onInput=${(e) => setGuess(e.target.value)} required />
      <button class="btn green" disabled=${busy || guess === ''}>${mine?.has_guess ? 'Change' : 'Lock in'}</button>
    </form>
    ${mine?.has_guess && html`<p class="muted small">You guessed <b>${mine.guess}</b>. 🤐</p>`}
    <div class="voters mt">
      ${d.participants.map(
        (p) => html`<div class="voter" key=${p.id}>
          <span class="tick" data-mark=${guessed.includes(p.id) ? '🤐' : '⏳'}><${Avatar} user=${p} dim=${!guessed.includes(p.id)} size="sm" /></span>
          <span class="ellipsis" style="max-width:62px">${p.name}</span>
        </div>`,
      )}
    </div>
    ${guessed.length > 0 &&
    html`<form class="row mt" onSubmit=${reveal}>
      <input type="number" inputmode="numeric" min="0" step="any" placeholder="Real answer" value=${answer} onInput=${(e) => setAnswer(e.target.value)} required />
      <button class="btn gold" disabled=${busy || answer === ''}>Reveal</button>
    </form>
    <p class="muted tiny">Count it up together, then type the real answer to see who was closest.</p>`}
    <${ChallengeFooter} c=${c} d=${d} reload=${reload} />
  </div>`;
}

function ChallengeFooter({ c, d, reload }) {
  const s = useStore();
  const [busy, run] = useAction();
  const played = c.entries.some((e) => e.done || e.has_guess);
  if (c.status !== 'open' || d.tour.status === 'finished') return null;
  const redraw = () => run(async () => {
    await api.del(`/challenges/${c.id}`);
    await api.post(`/stops/${d.stop.id}/challenges`, { kind: c.kind });
    reload();
  });
  const remove = () => confirm('Remove this challenge?') && run(async () => {
    await api.del(`/challenges/${c.id}`);
    reload();
  });
  const finish = () => run(async () => {
    await api.post(`/challenges/${c.id}/close`);
    reload();
  });
  return html`<div class="row wrap mt" style="gap:6px">
    ${!played && html`<button class="btn small ghost" disabled=${busy} onClick=${redraw}>🔄 Draw another</button>`}
    ${c.kind === 'task' && played && html`<button class="btn small ghost" disabled=${busy} onClick=${finish}>✔ Finish</button>`}
    ${(s.user.is_admin || !played) && html`<button class="btn small danger" disabled=${busy} onClick=${remove}>🗑</button>`}
  </div>`;
}

function Challenges({ d, reload }) {
  const [busy, run] = useAction();
  const [custom, setCustom] = useState(null);
  const open = d.tour.status !== 'finished';
  const draw = (kind, prompt) => run(async () => {
    await api.post(`/stops/${d.stop.id}/challenges`, { kind, prompt });
    setCustom(null);
    reload();
  });
  if (!open && d.challenges.length === 0) return null;
  return html`<div class="card">
    <h2>🎲 Stop challenges</h2>
    ${d.challenges.length === 0 && html`<p class="muted">Draw a challenge to play while you're here!</p>`}
    ${d.challenges.map((c) =>
      c.kind === 'task'
        ? html`<${TaskCard} key=${c.id} c=${c} d=${d} reload=${reload} />`
        : html`<${GuessCard} key=${c.id} c=${c} d=${d} reload=${reload} />`,
    )}
    ${open &&
    html`<div class="grid2 mt">
        <button class="btn" disabled=${busy} onClick=${() => draw('task')}>🎯 Draw a challenge</button>
        <button class="btn" disabled=${busy} onClick=${() => draw('guess')}>🔢 Guessing game</button>
      </div>
      <div class="center mt"><button class="linkbtn small" onClick=${() => setCustom({ kind: 'task', prompt: '' })}>✏️ Make up your own</button></div>`}
    ${custom &&
    html`<${Modal} title="✏️ Your own challenge" onClose=${() => setCustom(null)}>
      <div class="tabs">
        <button class=${custom.kind === 'task' ? 'on' : ''} onClick=${() => setCustom({ ...custom, kind: 'task' })}>🎯 Do something</button>
        <button class=${custom.kind === 'guess' ? 'on' : ''} onClick=${() => setCustom({ ...custom, kind: 'guess' })}>🔢 Guess a number</button>
      </div>
      <label class="field"><span>${custom.kind === 'task' ? 'What do people have to do?' : 'What are we guessing?'}</span>
        <input
          value=${custom.prompt}
          maxlength="200"
          onInput=${(e) => setCustom({ ...custom, prompt: e.target.value })}
          placeholder=${custom.kind === 'task' ? 'Find the hidden elf!' : 'How many light-up candy canes?'}
        />
      </label>
      <button class="btn primary block" disabled=${busy || !custom.prompt.trim()} onClick=${() => draw(custom.kind, custom.prompt)}>Add challenge</button>
    <//>`}
  </div>`;
}

// --------------------------------------------------------------- photos ----

export function PhotoLightbox({ photo, people, onClose, onDeleted }) {
  const s = useStore();
  const [busy, run] = useAction();
  const by = photo.user || userById(people, photo.user_id);
  const canDelete = s.user.is_admin || photo.user_id === s.user.id;
  const remove = () => confirm('Delete this photo?') && run(async () => {
    await api.del(`/photos/${photo.id}`);
    onDeleted();
  });
  return html`<${Modal} title=${photo.caption || photo.stop_name || 'Photo'} onClose=${onClose}>
    <div class="lightbox"><img src=${`/api/photos/${photo.id}/file`} alt=${photo.caption || 'Tour photo'} /></div>
    <div class="row mt">
      ${by && html`<${Avatar} user=${by} size="sm" />`}
      <div class="grow muted small">${by ? `Taken by ${by.name}` : ''}${photo.stop_name ? ` at ${photo.stop_name}` : ''}</div>
      ${canDelete && html`<button class="btn small danger" disabled=${busy} onClick=${remove}>Delete</button>`}
    </div>
  <//>`;
}

function Photos({ d, reload }) {
  const [busy, run] = useAction();
  const [pending, setPending] = useState(null);
  const [caption, setCaption] = useState('');
  const [view, setView] = useState(null);

  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const blob = await shrinkImage(file);
      setPending({ blob, url: URL.createObjectURL(blob) });
      setCaption('');
    } catch {
      toast("Couldn't read that photo", 'error');
    }
  };
  const upload = () => run(async () => {
    await api.upload(`/stops/${d.stop.id}/photos`, pending.blob, { caption });
    URL.revokeObjectURL(pending.url);
    setPending(null);
    toast('📸 Photo saved to the album!', 'success');
    reload();
  });

  return html`<div class="card">
    <div class="row between"><h2>📷 Photos</h2>
      <label class="btn small">
        + Add photo
        <input type="file" accept="image/*" style="display:none" onChange=${pick} />
      </label>
    </div>
    ${d.photos.length === 0
      ? html`<p class="muted small">Snap the display to remember it next year.</p>`
      : html`<div class="photo-grid mt">
          ${d.photos.map(
            (p) => html`<button key=${p.id} onClick=${() => setView(p)} aria-label="Open photo">
              <img src=${`/api/photos/${p.id}/file`} loading="lazy" alt=${p.caption || 'Photo'} />
            </button>`,
          )}
        </div>`}
    ${pending &&
    html`<${Modal} title="📸 Add to the album" onClose=${() => setPending(null)}>
      <div class="lightbox"><img src=${pending.url} alt="Preview" /></div>
      <label class="field"><span>Caption (optional)</span>
        <input value=${caption} maxlength="140" onInput=${(e) => setCaption(e.target.value)} placeholder="The giant penguin!" />
      </label>
      <button class="btn primary block" disabled=${busy} onClick=${upload}>${busy ? 'Uploading…' : 'Save photo'}</button>
    <//>`}
    ${view &&
    html`<${PhotoLightbox}
      photo=${{ ...view, stop_name: d.stop.name }}
      people=${d.participants}
      onClose=${() => setView(null)}
      onDeleted=${() => {
        setView(null);
        reload();
      }}
    />`}
  </div>`;
}

// ---------------------------------------------------------------- page ----

export function StopPage({ id }) {
  const q = useApi(() => api.get(`/stops/${id}`), [id]);
  usePoll(q.reload, 4000);
  const prevRevealed = useRef(null);
  const [animate, setAnimate] = useState(false);

  useEffect(() => {
    if (!q.data) return;
    const now = q.data.stop.revealed;
    if (prevRevealed.current === false && now) setAnimate(true);
    prevRevealed.current = now;
  }, [q.data]);

  return html`<${Loaded} q=${q}>
    ${(d) => html`
      <div class="row" style="margin-top:12px">
        <a class="back" href="#/stops">‹ All stops</a>
      </div>
      <${StopHeader} d=${d} reload=${q.reload} />
      <${ScoreForm} d=${d} reload=${q.reload} key=${`score-${d.stop.id}`} />
      <${Judging} d=${d} reload=${q.reload} animate=${animate} />
      <${Challenges} d=${d} reload=${q.reload} />
      <${Photos} d=${d} reload=${q.reload} />
      ${d.history.length > 0 &&
      html`<div class="card">
        <h2>↺ Seen on earlier tours</h2>
        <div class="list">
          ${d.history.map(
            (h) => html`<a class="item" key=${h.stop_id} href=${`#/stop/${h.stop_id}`}>
              <div class="bold" style="min-width:48px">${h.year}</div>
              <div class="grow muted small ellipsis">${h.tour_name}</div>
              <span class="chip gold">${h.avg != null ? `${scoreFace(h.avg)} ${fmt(h.avg)}` : '🤫'}</span>
            </a>`,
          )}
        </div>
        <div class="center mt"><a class="small bold" href=${`#/place/${d.stop.place_id}`}>All years for this house ›</a></div>
      </div>`}
      <div class="grid2 mt">
        ${d.prevId ? html`<a class="btn ghost" href=${`#/stop/${d.prevId}`}>‹ Previous</a>` : html`<span />`}
        ${d.nextId ? html`<a class="btn ghost" href=${`#/stop/${d.nextId}`}>Next stop ›</a>` : html`<span />`}
      </div>
    `}
  <//>`;
}
