import { html, useEffect, useState } from '../lib.js';
import { api } from '../api.js';
import { store, toast } from '../store.js';
import { Avatar, Banner, Loaded, Page, confetti, medal, useAction, useApi, usePoll } from '../ui.js';

export function GamesHub({ tourId }) {
  const q = useApi(() => api.get(`/tours/${tourId}`), [tourId]);
  const games = [
    ['#/bingo', '🎱', 'Lights Bingo', 'Everyone gets their own card. Spot things in the displays and mark them off. Get a line!'],
    ['#/trivia', '🤓', 'Car Trivia', 'Christmas quiz questions for the drive between houses.'],
    ['#/spotter', '🦌', 'Spotter', 'Tap every time you spot a reindeer, snowman, Santa… Who has the sharpest eyes?'],
    ['#/cracker', '🎉', 'Pull a Cracker', 'Groan-worthy Christmas jokes. Read them out loud!'],
    ['#/wyr', '🤔', 'Would You Rather', 'Festive dilemmas to argue about in the car.'],
    ['#/baubles', '🏅', 'Golden Bauble Ceremony', 'Everyone secretly picks their favourite house, then reveal them together to crown the People\'s Choice.'],
  ];
  return html`<${Page} title="🎲 Games">
    <div class="list">
      ${games.map(
        ([href, emoji, title, text]) => html`<a key=${href} class="item" href=${href}>
          <div style="font-size:38px;width:50px;text-align:center">${emoji}</div>
          <div class="grow"><div class="title">${title}</div><div class="sub">${text}</div></div>
          <span class="muted">›</span>
        </a>`,
      )}
    </div>
    <div class="card">
      <h2>🎯 Stop challenges</h2>
      <p class="muted">At each house, open the stop and draw a challenge — silly tasks or "closest guess wins" counting games.</p>
    </div>
    <${Loaded} q=${q}>
      ${(d) => html`<div class="card">
        <h2>⭐ How to earn points</h2>
        <table class="table">
          <tbody>
            <tr><td>Scoring a display</td><td class="bold">+${d.points.rating}</td></tr>
            <tr><td>Bingo line</td><td class="bold">+${d.points.bingoLine}</td></tr>
            <tr><td>First bingo of the tour</td><td class="bold">+${d.points.bingoFirst}</td></tr>
            <tr><td>Full card (blackout!)</td><td class="bold">+${d.points.bingoBlackout}</td></tr>
            <tr><td>Completing a stop challenge</td><td class="bold">+${d.points.taskDone}</td></tr>
            <tr><td>Closest guess</td><td class="bold">+${d.points.guessWin} (+${d.points.guessExact} if exact)</td></tr>
            <tr><td>Correct trivia answer</td><td class="bold">+${d.points.triviaCorrect}</td></tr>
          </tbody>
        </table>
        <p class="muted small">Grown-ups can also hand out bonus points for great carol singing, spotting the best inflatable, and so on.</p>
      </div>`}
    <//>
  <//>`;
}

// ---------------------------------------------------------------- Bingo ----

export function Bingo({ tourId }) {
  const actor = store.actor();
  const q = useApi(() => api.get(`/tours/${tourId}/bingo`), [tourId]);
  usePoll(q.reload, 10000);
  const [busy, run] = useAction();
  const [banner, setBanner] = useState(null);

  const toggle = (i) => {
    const d = q.data;
    if (!d?.card || i === 12 || d.tour.status === 'finished') return;
    // Optimistic: flip the square straight away.
    q.setData({ ...d, card: { ...d.card, marked: d.card.marked.map((m, j) => (j === i ? !m : m)) } });
    run(async () => {
      const r = await api.post(`/tours/${tourId}/bingo/toggle`, { index: i });
      q.setData((cur) => ({ ...cur, card: r.card }));
      if (r.blackout && r.newLines) {
        setBanner('BLACKOUT!');
        confetti({ count: 260, duration: 3500 });
      } else if (r.newLines) {
        setBanner('BINGO!');
        confetti();
      }
      q.reload();
      return true;
    }).then((ok) => !ok && q.reload());
  };

  const newCard = () => {
    if (!confirm('Swap for a brand new card? Your marks will be cleared.')) return;
    run(async () => {
      const r = await api.post(`/tours/${tourId}/bingo/new`);
      q.setData((cur) => ({ ...cur, card: r.card }));
    });
  };

  return html`<${Page} title="🎱 Lights Bingo" back="/games">
    <${Loaded} q=${q}>
      ${(d) =>
        !d.card
          ? html`<div class="card center muted">This tour has finished and ${actor.name} didn't play bingo.</div>`
          : html`
              <p class="muted">Spot it in a display, tap it. Rows, columns and diagonals all count. <b>+${d.points.bingoLine}</b> a line!</p>
              <div class="card tight">
                <div class="bingo-head">${['B', 'I', 'N', 'G', 'O'].map((l) => html`<span key=${l}>${l}</span>`)}</div>
                <div class="bingo-grid">
                  ${d.card.cells.map(
                    (cell, i) => html`<button
                      key=${i}
                      class=${`bingo-cell ${i === 12 ? 'free' : d.card.marked[i] ? 'marked' : ''} ${d.card.winningCells.includes(i) ? 'win' : ''}`}
                      onClick=${() => toggle(i)}
                      aria-pressed=${!!d.card.marked[i]}
                    >${i === 12 ? html`<span style="font-size:clamp(18px,6vw,28px)">⭐</span>` : cell}</button>`,
                  )}
                </div>
                <div class="row between mt">
                  <span class="bold">${d.card.lines ? `🎉 ${d.card.lines} line${d.card.lines > 1 ? 's' : ''}` : 'No lines yet'}</span>
                  ${d.card.lines === 0 && d.tour.status !== 'finished' && html`<button class="btn small ghost" disabled=${busy} onClick=${newCard}>🔀 New card</button>`}
                </div>
              </div>
              <div class="card">
                <h2>Who's close?</h2>
                <div class="list">
                  ${[...d.players]
                    .sort((a, b) => b.lines - a.lines || b.marked - a.marked)
                    .map(
                      (p) => html`<div class="row" key=${p.user.id}>
                        <${Avatar} user=${p.user} size="sm" />
                        <div class="grow">
                          <div class="bold">${p.user.name} ${p.first ? '⚡' : ''} ${p.blackout ? '⬛' : ''}</div>
                          <div class="bar-track mt"><div class="bar-fill green" style=${`width:${(p.marked / 24) * 100}%`}></div></div>
                        </div>
                        <span class=${`chip ${p.lines ? 'gold' : ''}`}>${p.lines} line${p.lines === 1 ? '' : 's'}</span>
                      </div>`,
                    )}
                </div>
                <p class="muted tiny mt">⚡ first bingo of the tour (+${d.points.bingoFirst}) · ⬛ full card (+${d.points.bingoBlackout})</p>
              </div>
            `}
    <//>
    ${banner && html`<${Banner} text=${banner} onDone=${() => setBanner(null)} />`}
  <//>`;
}

// --------------------------------------------------------------- Trivia ----

export function Trivia({ tourId }) {
  const actor = store.actor();
  const q = useApi(() => api.get(`/tours/${tourId}/trivia`), [tourId]);
  const [result, setResult] = useState(null);
  const [busy, run] = useAction();

  const answer = (choice) => {
    if (result || busy) return;
    run(async () => {
      const r = await api.post(`/tours/${tourId}/trivia/answer`, { questionId: q.data.question.id, choice });
      setResult({ ...r, choice });
      if (r.correct) confetti({ count: 70, duration: 1800 });
    });
  };
  const next = () => {
    setResult(null);
    q.reload();
  };

  return html`<${Page} title="🤓 Car Trivia" back="/games">
    <${Loaded} q=${q}>
      ${(d) => html`
        <div class="row between">
          <span class="muted bold">${actor.name}: ${d.correct + (result?.correct ? 1 : 0)} right of ${d.answered + (result ? 1 : 0)}</span>
          <span class="chip gold">+${d.points.triviaCorrect} each</span>
        </div>
        ${d.question
          ? html`<div class="card">
              <div class="kicker">Question ${d.answered + 1} of ${d.total}</div>
              <h2 style="font-size:22px">${d.question.q}</h2>
              <div class="choices">
                ${d.question.choices.map((c) => {
                  let cls = '';
                  if (result) {
                    if (c === result.answer) cls = 'right';
                    else if (c === result.choice) cls = 'wrong';
                  }
                  return html`<button key=${c} class=${`btn block choice ${cls}`} disabled=${busy || (result && !cls)} onClick=${() => answer(c)}>${c}</button>`;
                })}
              </div>
              ${result &&
              html`<div class="center mt">
                <div style="font-size:44px">${result.correct ? '🎉' : '🙈'}</div>
                <h2>${result.correct ? 'Correct!' : `It's ${result.answer}`}</h2>
                ${result.fact && html`<p class="muted">${result.fact}</p>`}
                <button class="btn primary big block mt" onClick=${next}>Next question ›</button>
              </div>`}
            </div>`
          : html`<div class="card green center">
              <div style="font-size:48px">🏁</div>
              <h2>That's every question!</h2>
              <p>${actor.name} got ${d.correct} out of ${d.total}.</p>
            </div>`}
        <div class="card">
          <h2>Quiz table</h2>
          <div class="list">
            ${[...d.players]
              .sort((a, b) => b.correct - a.correct)
              .map(
                (p) => html`<div class="row" key=${p.user.id}>
                  <${Avatar} user=${p.user} size="sm" />
                  <span class="grow bold">${p.user.name}</span>
                  <span class="muted small">${p.correct}/${p.answered}</span>
                </div>`,
              )}
          </div>
        </div>
      `}
    <//>
  <//>`;
}

// -------------------------------------------------------------- Spotter ----

export function Spotter({ tourId }) {
  const actor = store.actor();
  const q = useApi(() => api.get(`/tours/${tourId}/spots`), [tourId]);
  usePoll(q.reload, 8000);
  const [bump, setBump] = useState(null);

  const tap = async (item, delta) => {
    const d = q.data;
    const mine = d.counts[actor.id] || {};
    const optimistic = Math.max(0, (mine[item] || 0) + delta);
    q.setData({ ...d, counts: { ...d.counts, [actor.id]: { ...mine, [item]: optimistic } } });
    setBump(`${item}:${Date.now()}`);
    if (delta > 0 && navigator.vibrate) navigator.vibrate(15);
    try {
      await api.post(`/tours/${tourId}/spots`, { item, delta });
    } catch (err) {
      toast(err.message, 'error');
      q.reload();
    }
  };

  return html`<${Page} title="🦌 Spotter" back="/games">
    <${Loaded} q=${q}>
      ${(d) => {
        const mine = d.counts[actor.id] || {};
        const totals = d.participants
          .map((u) => ({ user: u, total: Object.values(d.counts[u.id] || {}).reduce((a, b) => a + b, 0) }))
          .sort((a, b) => b.total - a.total);
        return html`
          <p class="muted">Tap every time <b>${actor.name}</b> spots one. Honesty is the best policy… Santa is watching. 👀</p>
          <div class="grid3">
            ${d.items.map(
              (it) => html`<div class="spot-btn" key=${it.key} role="button" tabindex="0" onClick=${() => tap(it.key, 1)}>
                <button
                  class="spot-minus"
                  aria-label=${`Take one ${it.label} away`}
                  onClick=${(e) => {
                    e.stopPropagation();
                    if (mine[it.key]) tap(it.key, -1);
                  }}
                >−</button>
                <span class="e">${it.emoji}</span>
                <span class=${`n ${bump?.startsWith(`${it.key}:`) ? 'pop' : ''}`} key=${bump?.startsWith(`${it.key}:`) ? bump : it.key}>${mine[it.key] || 0}</span>
                <span class="l">${it.label}</span>
              </div>`,
            )}
          </div>
          <div class="card">
            <h2>👀 Sharpest eyes</h2>
            <div class="list">
              ${totals.map(
                (t, i) => html`<div class="row" key=${t.user.id}>
                  <span class="rank">${medal(i + 1)}</span>
                  <${Avatar} user=${t.user} size="sm" />
                  <span class="grow bold">${t.user.name}</span>
                  <span class="small muted">
                    ${d.items.map((it) => (d.counts[t.user.id]?.[it.key] ? `${it.emoji}${d.counts[t.user.id][it.key]} ` : ''))}
                  </span>
                  <span class="score-pill" style="font-size:15px;min-width:44px">${t.total}</span>
                </div>`,
              )}
            </div>
          </div>
        `;
      }}
    <//>
  <//>`;
}

// -------------------------------------------------------------- Cracker ----

function useFun() {
  return useApi(() => api.get('/fun'), []);
}

function pickIndex(len, avoid) {
  if (len <= 1) return 0;
  let i;
  do i = Math.floor(Math.random() * len);
  while (i === avoid);
  return i;
}

export function Cracker() {
  const q = useFun();
  const [i, setI] = useState(null);
  const [pulled, setPulled] = useState(false);
  const [shown, setShown] = useState(false);

  const pull = () => {
    setPulled(true);
    setShown(false);
    setI(pickIndex(q.data.jokes.length, i));
    if (navigator.vibrate) navigator.vibrate([20, 40, 20]);
  };

  return html`<${Page} title="🎉 Pull a cracker" back="/games">
    <${Loaded} q=${q}>
      ${(d) => html`<div class="card center">
        <div class=${`cracker ${pulled ? 'pulled' : ''}`} aria-hidden="true"><span>🎁</span><span>💥</span></div>
        ${i == null
          ? html`<p class="muted">Every cracker has a terrible joke inside. Read it out loud!</p>
              <button class="btn primary big block mt" onClick=${pull}>Pull! 💥</button>`
          : html`
              <div class="joke-q">${d.jokes[i][0]}</div>
              ${shown
                ? html`<div class="joke-a">${d.jokes[i][1]}</div>
                    <button class="btn primary big block mt" onClick=${pull}>Pull another 💥</button>`
                : html`<button class="btn gold big block mt" onClick=${() => setShown(true)}>Tell me! 🤔</button>`}
            `}
      </div>`}
    <//>
  <//>`;
}

export function WouldYouRather() {
  const q = useFun();
  const [i, setI] = useState(null);
  const [picked, setPicked] = useState(null);
  useEffect(() => {
    if (q.data && i == null) setI(pickIndex(q.data.wouldYouRather.length, -1));
  }, [q.data]);
  const next = () => {
    setPicked(null);
    setI(pickIndex(q.data.wouldYouRather.length, i));
  };
  return html`<${Page} title="🤔 Would you rather…" back="/games">
    <${Loaded} q=${q}>
      ${(d) =>
        i != null &&
        html`<div class="card">
          <p class="muted center">Everyone picks one — then explain yourself!</p>
          <div class="wyr mt">
            <button class=${`btn blue ${picked === 0 ? 'picked' : ''}`} onClick=${() => setPicked(0)}>…${d.wouldYouRather[i][0]}</button>
            <div class="or">— or —</div>
            <button class=${`btn primary ${picked === 1 ? 'picked' : ''}`} onClick=${() => setPicked(1)}>…${d.wouldYouRather[i][1]}</button>
          </div>
          <button class="btn ghost block mt" onClick=${next}>Next one ›</button>
        </div>`}
    <//>
  <//>`;
}
