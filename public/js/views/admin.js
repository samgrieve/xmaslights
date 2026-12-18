import { html, useEffect, useState } from '../lib.js';
import { api } from '../api.js';
import { refreshBoot } from '../boot.js';
import { geocode, km, optimiseRoute, parseList, routeLength, sleep } from '../geo.js';
import { PinPicker } from '../map.js';
import { navigate } from '../router.js';
import { toast, useStore } from '../store.js';
import {
  Avatar,
  AvatarPicker,
  AvatarStack,
  ColorPicker,
  Empty,
  Loaded,
  Modal,
  Page,
  Tabs,
  useAction,
  useApi,
} from '../ui.js';

const STATUS_LABEL = { planning: '📝 Planning', active: '🚗 Tour night', finished: '🏁 Finished' };

// ------------------------------------------------------------------ home ----

function AppSettings() {
  const s = useStore();
  const [busy, run] = useAction();
  const on = s.boot.photoUploads;
  const toggle = () =>
    run(async () => {
      await api.put('/settings', { photoUploads: !on });
      await refreshBoot();
    }, { success: on ? '📷 Photo uploads switched off' : '📷 Photo uploads switched on' });
  return html`<div class="card">
    <h2>⚙️ Settings</h2>
    <label class="check">
      <input type="checkbox" checked=${on} disabled=${busy} onChange=${toggle} />
      <span>📷 Photo uploads
        <div class="muted small">
          ${on
            ? 'Everyone can add photos at each stop.'
            : 'Switched off: nobody can upload photos. Photos already in the album can still be seen.'}
        </div>
      </span>
    </label>
  </div>`;
}

export function AdminHome() {
  const s = useStore();
  const q = useApi(async () => {
    const [t, u] = await Promise.all([api.get('/tours'), api.get('/users')]);
    return { ...t, users: u.users };
  }, []);
  const [form, setForm] = useState({ year: new Date().getFullYear(), name: '', source_url: '' });
  const [busy, run] = useAction();

  const create = (e) => {
    e.preventDefault();
    run(async () => {
      const { tour } = await api.post('/tours', form);
      await refreshBoot();
      navigate(`/admin/tour/${tour.id}`);
    }, { success: '🎄 Tour created!' });
  };

  return html`<${Page} title="🛠️ Admin" back="/more">
    <${Loaded} q=${q}>
      ${(d) => {
        const active = d.users.filter((u) => u.active);
        return html`
          <a class="card row" href="#/admin/people" style="text-decoration:none;color:inherit">
            <div style="font-size:34px">👪</div>
            <div class="grow">
              <h2 style="margin:0">People</h2>
              <div class="muted small">${active.length} on the team · add kids, grandparents, friends</div>
              <div class="mt"><${AvatarStack} users=${active.slice(0, 10)} size="sm" /></div>
            </div>
            <span class="muted">›</span>
          </a>

          <div class="card">
            <h2>🗓️ Tours</h2>
            ${d.tours.length === 0 && html`<p class="muted">No tours yet — create this year's below.</p>`}
            <div class="list">
              ${d.tours.map(
                (t) => html`<a class="item" key=${t.id} href=${`#/admin/tour/${t.id}`}>
                  <div class="bold" style="font-size:20px;min-width:56px">${t.year}</div>
                  <div class="grow">
                    <div class="title">${t.name}</div>
                    <div class="row wrap" style="gap:6px;margin-top:4px">
                      ${t.id === s.boot.activeTourId && html`<span class="chip green">★ Current</span>`}
                      <span class="chip">${STATUS_LABEL[t.status]}</span>
                      <span class="chip">📍 ${t.stops}</span>
                    </div>
                  </div>
                  <span class="muted">›</span>
                </a>`,
              )}
            </div>
            <form onSubmit=${create} class="mt">
              <h3>New tour</h3>
              <div class="grid2">
                <label class="field"><span>Year</span>
                  <input type="number" value=${form.year} onInput=${(e) => setForm({ ...form, year: e.target.value })} required />
                </label>
                <label class="field"><span>Name (optional)</span>
                  <input value=${form.name} maxlength="60" onInput=${(e) => setForm({ ...form, name: e.target.value })} placeholder=${`${form.year} Lights Tour`} />
                </label>
              </div>
              <label class="field"><span>Link to the news list (optional)</span>
                <input type="url" value=${form.source_url} onInput=${(e) => setForm({ ...form, source_url: e.target.value })} placeholder="https://…" />
              </label>
              <button class="btn primary block" disabled=${busy}>➕ Create tour</button>
              ${d.tours.length > 0 && html`<p class="muted tiny">Scoring categories and bingo squares are copied from your latest tour.</p>`}
            </form>
          </div>

          <${AppSettings} />

          <div class="card">
            <h2>💾 Backup</h2>
            <p class="muted small">Download everything (tours, scores, games) as a file. Photos live in the server's data folder.</p>
            <a class="btn ghost" href="/api/export" download>⬇️ Download backup</a>
          </div>
        `;
      }}
    <//>
  <//>`;
}

// ---------------------------------------------------------------- people ----

function PersonModal({ person, onClose, onSaved }) {
  const isNew = !person;
  const [form, setForm] = useState({
    name: person?.name || '',
    avatar: person?.avatar || '🧝',
    color: person?.color || '#06d6a0',
    is_admin: person?.is_admin || false,
    active: person ? person.active : true,
    pin_required: person?.pin_required || false,
    secret: '',
  });
  const [busy, run] = useAction();
  const set = (k, v) => setForm({ ...form, [k]: v });
  const promoting = form.is_admin && !person?.is_admin;
  const demoting = !form.is_admin && !!person?.is_admin;
  // Grown-ups always have a password; a child's PIN is optional.
  const askSecret = form.is_admin || form.pin_required;
  const needSecret = form.is_admin ? isNew || promoting : isNew || demoting || !person?.has_pin;

  const save = (e) => {
    e.preventDefault();
    run(async () => {
      const body = { ...form };
      if (!body.secret || !askSecret) delete body.secret;
      if (isNew) await api.post('/users', body);
      else await api.put(`/users/${person.id}`, body);
      onSaved();
    }, { success: isNew ? `🎉 ${form.name} has joined the tour!` : 'Saved' });
  };

  return html`<${Modal} title=${isNew ? 'Add a person' : `Edit ${person.name}`} onClose=${onClose}>
    <form onSubmit=${save}>
      <div class="center"><${Avatar} user=${{ ...form, name: form.name || '?' }} size="xl" /></div>
      <label class="field"><span>Name</span>
        <input value=${form.name} maxlength="40" required onInput=${(e) => set('name', e.target.value)} placeholder="e.g. Ellie" />
      </label>
      <div class="field"><span class="muted small bold">Avatar</span><div class="mt"><${AvatarPicker} value=${form.avatar} onChange=${(v) => set('avatar', v)} /></div></div>
      <div class="field"><span class="muted small bold">Colour</span><div class="mt"><${ColorPicker} value=${form.color} onChange=${(v) => set('color', v)} /></div></div>
      <label class="check"><input type="checkbox" checked=${form.is_admin} onChange=${(e) => set('is_admin', e.target.checked)} />
        <span>Grown-up (admin)<div class="muted small">Can manage tours and people, and play for others on one phone.</div></span>
      </label>
      ${!form.is_admin &&
      html`<label class="check"><input type="checkbox" checked=${form.pin_required} onChange=${(e) => set('pin_required', e.target.checked)} />
        <span>Needs a PIN to log in
          <div class="muted small">
            ${form.pin_required
              ? 'They type a 4–8 digit PIN after tapping their face.'
              : 'They just tap their face to log in. Anyone who can open the app could log in as them.'}
          </div>
        </span>
      </label>`}
      ${askSecret &&
      html`<label class="field"><span>${form.is_admin ? 'Password (6+ characters)' : 'PIN (4–8 digits)'}${!needSecret ? ' — leave blank to keep the current one' : ''}</span>
        ${form.is_admin
          ? html`<input
              key="password"
              type="password"
              minlength="6"
              maxlength="200"
              autocomplete="new-password"
              required=${needSecret}
              value=${form.secret}
              onInput=${(e) => set('secret', e.target.value)}
            />`
          : html`<input
              key="pin"
              type="text"
              inputmode="numeric"
              pattern="[0-9]{4,8}"
              maxlength="8"
              autocomplete="new-password"
              required=${needSecret}
              value=${form.secret}
              onInput=${(e) => set('secret', e.target.value)}
            />`}
      </label>`}
      ${!isNew &&
      html`<label class="check"><input type="checkbox" checked=${form.active} onChange=${(e) => set('active', e.target.checked)} />
        <span>Active<div class="muted small">Untick to hide someone from the login screen. Their history is kept.</div></span>
      </label>`}
      <button class="btn primary block mt" disabled=${busy}>${isNew ? 'Add to the tour' : 'Save'}</button>
    </form>
  <//>`;
}

export function AdminPeople() {
  const q = useApi(() => api.get('/users'), []);
  const [editing, setEditing] = useState(undefined);
  return html`<${Page} title="👪 People" back="/admin" actions=${html`<button class="btn small primary" onClick=${() => setEditing(null)}>+ Add</button>`}>
    <p class="muted">Everyone gets their own login so their scores and trophies follow them year after year. Grown-ups use a password; kids just tap their face, or type a PIN if you switch one on for them.</p>
    <${Loaded} q=${q}>
      ${(d) => html`<div class="list">
        ${d.users.map(
          (u) => html`<button key=${u.id} class="item" style="font:inherit;text-align:left;cursor:pointer" onClick=${() => setEditing(u)}>
            <${Avatar} user=${u} dim=${!u.active} />
            <div class="grow"><div class="title">${u.name}</div>
              <div class="row" style="gap:6px;margin-top:4px">
                ${u.is_admin
                  ? html`<span class="chip gold">Grown-up</span>`
                  : u.pin_required
                    ? html`<span class="chip">🔢 PIN</span>`
                    : html`<span class="chip">👆 No PIN</span>`}
                ${!u.active && html`<span class="chip">Inactive</span>`}
              </div>
            </div>
            <span class="muted">✏️</span>
          </button>`,
        )}
      </div>`}
    <//>
    ${editing !== undefined &&
    html`<${PersonModal}
      person=${editing}
      onClose=${() => setEditing(undefined)}
      onSaved=${() => {
        setEditing(undefined);
        q.reload();
      }}
    />`}
  <//>`;
}

// ------------------------------------------------------------------ tour ----

function StopModal({ tour, stop, onClose, onSaved }) {
  const isNew = !stop;
  const [form, setForm] = useState({
    name: stop?.name || '',
    address: stop?.address || '',
    blurb: stop?.blurb || '',
    lat: stop?.lat ?? '',
    lng: stop?.lng ?? '',
  });
  const [results, setResults] = useState(null);
  const [busy, run] = useAction();
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const num = (v) => (v === '' || v == null ? null : Number(v));

  const lookup = () => run(async () => {
    const query = [form.address || form.name, tour.geo_hint].filter(Boolean).join(', ');
    const found = await geocode(query);
    if (!found.length) toast(`Couldn't find "${query}". Try adding the town, or tap the map.`, 'error', 5000);
    if (found.length === 1) {
      setForm((f) => ({ ...f, lat: found[0].lat, lng: found[0].lng }));
      setResults(null);
    } else setResults(found);
  });

  const here = () => {
    if (!navigator.geolocation) return toast('This device can’t share its location', 'error');
    navigator.geolocation.getCurrentPosition(
      (p) => setForm((f) => ({ ...f, lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6) })),
      () => toast("Couldn't get your location", 'error'),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const save = (e) => {
    e.preventDefault();
    run(async () => {
      const body = { ...form, lat: num(form.lat), lng: num(form.lng) };
      if (isNew) await api.post(`/tours/${tour.id}/stops`, body);
      else await api.put(`/stops/${stop.id}`, body);
      onSaved();
    }, { success: isNew ? '🏠 Stop added' : 'Saved' });
  };

  const remove = () => {
    if (!confirm(`Remove ${stop.name} from this tour? Its scores and challenges for this year will be deleted.`)) return;
    run(async () => {
      await api.del(`/stops/${stop.id}`);
      onSaved();
    }, { success: 'Stop removed' });
  };

  return html`<${Modal} title=${isNew ? '🏠 Add a stop' : `✏️ ${stop.name}`} onClose=${onClose}>
    <form onSubmit=${save}>
      <label class="field"><span>Name</span>
        <input value=${form.name} maxlength="120" onInput=${(e) => set('name', e.target.value)} placeholder="The Candy Cane House" />
      </label>
      <label class="field"><span>Address</span>
        <input value=${form.address} maxlength="200" onInput=${(e) => set('address', e.target.value)} placeholder="12 Holly Street" />
      </label>
      <label class="field"><span>What the news list says (optional)</span>
        <textarea maxlength="2000" value=${form.blurb} onInput=${(e) => set('blurb', e.target.value)} placeholder="50,000 lights synced to music, every night 6–10pm"></textarea>
      </label>
      <div class="field"><span class="muted small bold">Map pin</span>
        <div class="row wrap mt">
          <button type="button" class="btn small" disabled=${busy || !(form.address || form.name)} onClick=${lookup}>🔎 Look up address</button>
          <button type="button" class="btn small ghost" onClick=${here}>📍 I'm standing here</button>
        </div>
        ${results &&
        html`<div class="list mt">
          ${results.map(
            (r, i) => html`<button
              type="button"
              key=${i}
              class="item small"
              style="font:inherit;text-align:left;cursor:pointer"
              onClick=${() => {
                setForm((f) => ({ ...f, lat: r.lat, lng: r.lng }));
                setResults(null);
              }}
            >📍 ${r.label}</button>`,
          )}
        </div>`}
        <div class="mt"><${PinPicker} lat=${num(form.lat)} lng=${num(form.lng)} onChange=${(lat, lng) => setForm((f) => ({ ...f, lat, lng }))} /></div>
        <p class="muted tiny">Tap the map or drag the pin to fine-tune.</p>
        <div class="grid2">
          <input inputmode="decimal" placeholder="Latitude" value=${form.lat} onInput=${(e) => set('lat', e.target.value)} aria-label="Latitude" />
          <input inputmode="decimal" placeholder="Longitude" value=${form.lng} onInput=${(e) => set('lng', e.target.value)} aria-label="Longitude" />
        </div>
      </div>
      <button class="btn primary block mt" disabled=${busy || !(form.name || form.address)}>${isNew ? 'Add stop' : 'Save'}</button>
      ${!isNew && html`<button type="button" class="btn danger block mt" disabled=${busy} onClick=${remove}>Remove from this tour</button>`}
    </form>
  <//>`;
}

function ImportModal({ tour, onClose, onDone }) {
  const [text, setText] = useState('');
  const [rows, setRows] = useState(null);
  const [busy, run] = useAction();
  const update = (i, k, v) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const doImport = () => run(async () => {
    const r = await api.post(`/tours/${tour.id}/stops/import`, { rows });
    const bits = [`${r.added + r.matched} stops added`];
    if (r.matched) bits.push(`${r.matched} recognised from earlier years`);
    if (r.duplicates) bits.push(`${r.duplicates} already on the tour`);
    toast(`📋 ${bits.join(' · ')}`, 'success', 5000);
    onDone();
  });

  return html`<${Modal} title="📋 Paste a list" onClose=${onClose}>
    ${!rows
      ? html`
          <p class="muted small">
            Copy the houses from the news article and paste them below — <b>one house per line</b>. Any of these work:
          </p>
          <pre class="card tight small" style="white-space:pre-wrap;margin:8px 0">12 Holly St – 50,000 lights synced to music
The Frost Family | 8 Snowy Lane | Giant inflatables
3 Elf Road</pre>
          <p class="muted tiny">You can also paste columns straight from a spreadsheet (Name, Address, Description).</p>
          <textarea style="min-height:200px" value=${text} onInput=${(e) => setText(e.target.value)} placeholder="Paste here…"></textarea>
          <button class="btn primary block mt" disabled=${!text.trim()} onClick=${() => setRows(parseList(text))}>Preview ›</button>
        `
      : html`
          <p class="muted small">Check these look right. Edit anything that got muddled.</p>
          <div class="list">
            ${rows.map(
              (r, i) => html`<div class="card tight col" key=${i} style="margin:0;gap:6px">
                <div class="row between">
                  <span class="stop-num" style="width:28px;height:28px;font-size:13px">${i + 1}</span>
                  <button class="btn icon ghost small" onClick=${() => setRows(rows.filter((_, j) => j !== i))} aria-label="Remove">✕</button>
                </div>
                <input value=${r.name} placeholder="Name" aria-label="Name" onInput=${(e) => update(i, 'name', e.target.value)} />
                <input value=${r.address} placeholder="Address" aria-label="Address" onInput=${(e) => update(i, 'address', e.target.value)} />
                <input value=${r.blurb} placeholder="Description (optional)" aria-label="Description" onInput=${(e) => update(i, 'blurb', e.target.value)} />
              </div>`,
            )}
          </div>
          <div class="grid2 mt">
            <button class="btn ghost" onClick=${() => setRows(null)}>‹ Back</button>
            <button class="btn primary" disabled=${busy || !rows.length} onClick=${doImport}>Import ${rows.length}</button>
          </div>
        `}
  <//>`;
}

function CopyModal({ tour, tours, onClose, onDone }) {
  const others = tours.filter((t) => t.id !== tour.id && t.stops > 0);
  const [from, setFrom] = useState(others[0]?.id ?? null);
  const [busy, run] = useAction();
  const copy = () => run(async () => {
    const r = await api.post(`/tours/${tour.id}/stops/copy`, { fromTourId: from });
    toast(`⤵️ ${r.added} stops brought back`, 'success');
    onDone();
  });
  return html`<${Modal} title="⤵️ Bring back last year's houses" onClose=${onClose}>
    <p class="muted">Copies every stop from another year (skipping any already on this tour). Their scores history links up automatically.</p>
    <div class="list mt">
      ${others.map(
        (t) => html`<label class="item" key=${t.id} style="cursor:pointer">
          <input type="radio" name="from" checked=${from === t.id} onChange=${() => setFrom(t.id)} />
          <div class="grow"><div class="title">${t.year} · ${t.name}</div><div class="sub">${t.stops} stops</div></div>
        </label>`,
      )}
    </div>
    <button class="btn primary block mt" disabled=${busy || !from} onClick=${copy}>Copy stops</button>
  <//>`;
}

function StopsTab({ d, reload, editId }) {
  const { tour } = d;
  const [modal, setModal] = useState(null);
  const [busy, run] = useAction();
  const [geo, setGeo] = useState(null);
  const stops = d.stops;
  const missing = stops.filter((s) => s.lat == null || s.lng == null);

  useEffect(() => {
    if (editId) {
      const s = stops.find((x) => x.id === editId);
      if (s) setModal({ type: 'edit', stop: s });
    }
  }, [editId]);

  const move = (i, dir) => {
    const ids = stops.map((s) => s.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    run(async () => {
      await api.put(`/tours/${tour.id}/stops/order`, { ids });
      reload();
    });
  };

  const findPins = async () => {
    setGeo({ done: 0, total: missing.length, failed: 0 });
    let failed = 0;
    for (let i = 0; i < missing.length; i++) {
      const s = missing[i];
      try {
        const [hit] = await geocode([s.address || s.name, tour.geo_hint].filter(Boolean).join(', '));
        if (hit) await api.put(`/stops/${s.id}`, { lat: hit.lat, lng: hit.lng });
        else failed++;
      } catch {
        failed++;
      }
      setGeo({ done: i + 1, total: missing.length, failed });
      if (i < missing.length - 1) await sleep(1100); // be polite to the free lookup service
    }
    setGeo(null);
    toast(
      failed ? `📍 Found ${missing.length - failed}. ${failed} need a hand — open them and tap the map.` : '📍 All stops are on the map!',
      failed ? 'info' : 'success',
      6000,
    );
    reload();
  };

  const optimise = () => {
    const pts = stops.filter((s) => s.lat != null && s.lng != null);
    if (pts.length < 3) return toast('Put at least 3 stops on the map first', 'error');
    const best = optimiseRoute(pts);
    const before = routeLength(pts);
    const after = routeLength(best);
    if (after >= before - 0.05) return toast('👍 Your order is already about as short as it gets!', 'success');
    if (!confirm(`Reorder to save driving?\n\nStraight-line route: ${before.toFixed(1)} km → ${after.toFixed(1)} km.\nThe first stop stays first. Stops without a pin go at the end.`)) return;
    const ids = [...best.map((s) => s.id), ...stops.filter((s) => s.lat == null || s.lng == null).map((s) => s.id)];
    run(async () => {
      await api.put(`/tours/${tour.id}/stops/order`, { ids });
      reload();
    }, { success: '🧭 Route reordered' });
  };

  const close = (changed) => {
    setModal(null);
    if (editId) navigate(`/admin/tour/${tour.id}`, { replace: true });
    if (changed) reload();
  };

  return html`
    ${tour.source_url && html`<p class="small"><a href=${tour.source_url} target="_blank" rel="noopener">📰 Open the news list ↗</a></p>`}
    <div class="grid2">
      <button class="btn primary" onClick=${() => setModal({ type: 'add' })}>➕ Add a stop</button>
      <button class="btn" onClick=${() => setModal({ type: 'import' })}>📋 Paste a list</button>
      ${d.tours.some((t) => t.id !== tour.id && t.stops > 0) && html`<button class="btn" onClick=${() => setModal({ type: 'copy' })}>⤵️ Last year's</button>`}
      ${missing.length > 0 &&
      html`<button class="btn" disabled=${!!geo} onClick=${findPins}>
        ${geo ? `📍 ${geo.done}/${geo.total}…` : `📍 Find ${missing.length} pin${missing.length > 1 ? 's' : ''}`}
      </button>`}
      ${stops.length - missing.length >= 3 && html`<button class="btn" disabled=${busy} onClick=${optimise}>🧭 Best route order</button>`}
    </div>
    ${stops.length === 0
      ? html`<${Empty} emoji="🏠" title="No stops yet">Paste the list from the news site to add them all at once.<//>`
      : html`<div class="list mt">
          ${stops.map(
            (s, i) => html`<div class="item" key=${s.id}>
              <div class=${`stop-num ${s.status}`}>${i + 1}</div>
              <div class="grow" style="cursor:pointer" onClick=${() => setModal({ type: 'edit', stop: s })}>
                <div class="title">${s.name}</div>
                <div class="sub ellipsis">${s.address !== s.name ? s.address : ''}</div>
                <div class="row" style="gap:6px;margin-top:4px">
                  ${(s.lat == null || s.lng == null) && html`<span class="chip red">No map pin</span>`}
                  ${i > 0 && s.lat != null && stops[i - 1].lat != null && html`<span class="chip">${km(stops[i - 1], s).toFixed(1)} km</span>`}
                </div>
              </div>
              <div class="col" style="gap:4px">
                <button class="btn icon ghost small" disabled=${busy || i === 0} onClick=${() => move(i, -1)} aria-label="Move up">↑</button>
                <button class="btn icon ghost small" disabled=${busy || i === stops.length - 1} onClick=${() => move(i, 1)} aria-label="Move down">↓</button>
              </div>
            </div>`,
          )}
        </div>`}
    ${modal?.type === 'add' && html`<${StopModal} tour=${tour} onClose=${() => close(false)} onSaved=${() => close(true)} />`}
    ${modal?.type === 'edit' && html`<${StopModal} tour=${tour} stop=${modal.stop} onClose=${() => close(false)} onSaved=${() => close(true)} />`}
    ${modal?.type === 'import' && html`<${ImportModal} tour=${tour} onClose=${() => close(false)} onDone=${() => close(true)} />`}
    ${modal?.type === 'copy' && html`<${CopyModal} tour=${tour} tours=${d.tours} onClose=${() => close(false)} onDone=${() => close(true)} />`}
  `;
}

function PlayersTab({ d, reload }) {
  const [ids, setIds] = useState(d.participants.map((p) => p.id));
  const [busy, run] = useAction();
  const people = d.users.filter((u) => u.active || ids.includes(u.id));
  const toggle = (id) => setIds(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
  const save = () => run(async () => {
    await api.put(`/tours/${d.tour.id}/participants`, { userIds: ids });
    reload();
  }, { success: 'Players saved' });
  return html`<div class="card">
    <h2>Who's on this tour?</h2>
    <p class="muted small">Scores are revealed once every player has voted. Anyone who scores or plays gets added automatically.</p>
    <div class="list mt">
      ${people.map(
        (u) => html`<label class="item" key=${u.id} style="cursor:pointer">
          <input type="checkbox" checked=${ids.includes(u.id)} onChange=${() => toggle(u.id)} />
          <${Avatar} user=${u} size="sm" />
          <span class="grow bold">${u.name}</span>
        </label>`,
      )}
    </div>
    <button class="btn primary block mt" disabled=${busy} onClick=${save}>Save players</button>
    <p class="muted tiny mt"><a href="#/admin/people">Add someone new ›</a></p>
  </div>`;
}

function SettingsTab({ d, reload }) {
  const { tour } = d;
  const s = useStore();
  const [form, setForm] = useState({
    name: tour.name,
    year: tour.year,
    status: tour.status,
    source_url: tour.source_url || '',
    geo_hint: tour.geo_hint || '',
    notes: tour.notes || '',
    categories: tour.categories,
    bingo: tour.bingo_items.join('\n'),
  });
  const [busy, run] = useAction();
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const setCat = (i, k, v) => set('categories', form.categories.map((c, j) => (j === i ? { ...c, [k]: v } : c)));
  const bingoCount = form.bingo.split('\n').filter((l) => l.trim()).length;
  const isActive = tour.id === s.boot.activeTourId;

  const save = (e) => {
    e.preventDefault();
    run(async () => {
      const { bingo, ...rest } = form;
      await api.put(`/tours/${tour.id}`, { ...rest, bingo_items: bingo });
      await refreshBoot();
      reload();
    }, { success: 'Settings saved' });
  };
  const activate = () => run(async () => {
    await api.post(`/tours/${tour.id}/activate`);
    await refreshBoot();
    reload();
  }, { success: '★ This is now the current tour' });
  const remove = () => {
    const typed = prompt(`This deletes the tour, all its scores, games and photos. It can't be undone.\n\nType the tour name to confirm:\n${tour.name}`);
    if (typed == null) return;
    run(async () => {
      await api.del(`/tours/${tour.id}`, { confirm: typed });
      await refreshBoot();
      navigate('/admin', { replace: true });
    }, { success: 'Tour deleted' });
  };

  return html`<form onSubmit=${save}>
    ${!isActive &&
    html`<div class="card gold row">
      <div class="grow"><b>Not the current tour.</b><div class="small muted">The home screen shows the current tour.</div></div>
      <button type="button" class="btn gold small" disabled=${busy} onClick=${activate}>★ Make current</button>
    </div>`}
    <div class="card">
      <h2>Basics</h2>
      <div class="grid2">
        <label class="field"><span>Name</span><input value=${form.name} maxlength="60" onInput=${(e) => set('name', e.target.value)} /></label>
        <label class="field"><span>Year</span><input type="number" value=${form.year} onInput=${(e) => set('year', e.target.value)} /></label>
      </div>
      <label class="field"><span>Status</span>
        <select value=${form.status} onChange=${(e) => set('status', e.target.value)}>
          <option value="planning">📝 Planning — still adding houses</option>
          <option value="active">🚗 Tour night — let's go!</option>
          <option value="finished">🏁 Finished — lock the scores</option>
        </select>
      </label>
      <label class="field"><span>Link to the news list</span><input type="url" value=${form.source_url} onInput=${(e) => set('source_url', e.target.value)} placeholder="https://…" /></label>
      <label class="field"><span>Town or area (helps the address lookup)</span><input value=${form.geo_hint} maxlength="100" onInput=${(e) => set('geo_hint', e.target.value)} placeholder="e.g. Springfield" /></label>
      <label class="field"><span>Notes & memories</span><textarea maxlength="5000" value=${form.notes} onInput=${(e) => set('notes', e.target.value)} placeholder="Hot chocolate at the first stop, the car broke down at stop 7…"></textarea></label>
    </div>

    <div class="card">
      <h2>⭐ Scoring categories</h2>
      <p class="muted small">Each judge scores every category from 1 to 10. Once scores exist you can rename categories but not add or remove them.</p>
      ${form.categories.map(
        (c, i) => html`<div class="row" key=${i} style="margin:8px 0">
          <input style="width:56px;text-align:center;font-size:20px" value=${c.emoji} maxlength="8" onInput=${(e) => setCat(i, 'emoji', e.target.value)} aria-label="Emoji" />
          <div class="grow col" style="gap:4px">
            <input value=${c.label} maxlength="30" onInput=${(e) => setCat(i, 'label', e.target.value)} placeholder="Category" aria-label="Category name" />
            <input value=${c.hint} maxlength="80" onInput=${(e) => setCat(i, 'hint', e.target.value)} placeholder="Hint for judges" aria-label="Hint" style="font-size:14px;padding:8px" />
          </div>
          <button type="button" class="btn icon ghost small" disabled=${form.categories.length <= 1} onClick=${() => set('categories', form.categories.filter((_, j) => j !== i))} aria-label="Remove category">✕</button>
        </div>`,
      )}
      ${form.categories.length < 8 &&
      html`<button type="button" class="btn small ghost" onClick=${() => set('categories', [...form.categories, { key: '', emoji: '⭐', label: '', hint: '' }])}>+ Add category</button>`}
    </div>

    <div class="card">
      <h2>🎱 Bingo squares</h2>
      <p class="muted small">One per line. Each player's card picks 24 at random. (${bingoCount} squares)</p>
      <textarea style="min-height:220px" value=${form.bingo} onInput=${(e) => set('bingo', e.target.value)}></textarea>
    </div>

    <button class="btn primary block big" disabled=${busy}>Save settings</button>

    <div class="card red mt">
      <h2>Danger zone</h2>
      <button type="button" class="btn danger" disabled=${busy} onClick=${remove}>🗑 Delete this tour</button>
    </div>
  </form>`;
}

export function AdminTour({ id, tab, editId }) {
  const s = useStore();
  const q = useApi(async () => {
    const [t, st, tours, users] = await Promise.all([
      api.get(`/tours/${id}`),
      api.get(`/tours/${id}/stops`),
      api.get('/tours'),
      api.get('/users'),
    ]);
    return { ...t, stops: st.stops, tours: tours.tours, users: users.users };
  }, [id]);
  const setTab = (t) => navigate(`/admin/tour/${id}?tab=${t}`, { replace: true });
  return html`<${Loaded} q=${q}>
    ${(d) => html`<${Page} title=${d.tour.name} back="/admin">
      <div class="row wrap" style="gap:6px">
        ${d.tour.id === s.boot.activeTourId && html`<span class="chip green">★ Current tour</span>`}
        <span class="chip">${STATUS_LABEL[d.tour.status]}</span>
        <a class="chip blue" href=${`#/stops?tour=${d.tour.id}`}>👀 View as player</a>
      </div>
      <${Tabs} tabs=${[['stops', `📍 Stops (${d.stops.length})`], ['players', `👪 Players (${d.participants.length})`], ['settings', '⚙️ Settings']]} value=${tab} onChange=${setTab} />
      ${tab === 'stops' && html`<${StopsTab} d=${d} reload=${q.reload} editId=${editId} />`}
      ${tab === 'players' && html`<${PlayersTab} d=${d} reload=${q.reload} key=${d.participants.map((p) => p.id).join(',')} />`}
      ${tab === 'settings' && html`<${SettingsTab} d=${d} reload=${q.reload} key=${`${d.tour.id}`} />`}
    <//>`}
  <//>`;
}
