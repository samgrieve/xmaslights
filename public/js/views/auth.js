import { html, useEffect, useState } from '../lib.js';
import { api } from '../api.js';
import { navigate } from '../router.js';
import { store, useStore } from '../store.js';
import { Avatar, AvatarPicker, ColorPicker, Lights, Loading, Modal, useAction } from '../ui.js';
import { refreshBoot } from '../boot.js';

export function Setup() {
  const { boot } = useStore();
  const [form, setForm] = useState({ appName: '', name: '', password: '', avatar: '🎅', color: '#e63946' });
  const [busy, run] = useAction();
  const set = (k) => (e) => setForm({ ...form, [k]: e?.target ? e.target.value : e });

  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      const { user } = await api.post('/setup', form);
      store.set({ user, boot: { ...boot, needsSetup: false } });
      await refreshBoot();
      navigate('/admin');
    });
  };

  return html`<div style="padding-top:20px">
    <${Lights} />
    <div class="center" style="margin:22px 0 8px">
      <div style="font-size:64px">🎄✨🏠</div>
      <h1 class="mt">Let's light up the tour!</h1>
      <p class="muted">First, set up the grown-up (admin) account. You'll add the rest of the family next.</p>
    </div>
    <form class="card" onSubmit=${submit}>
      <label class="field"><span>What should we call this tour?</span>
        <input value=${form.appName} onInput=${set('appName')} placeholder="e.g. The Smith Family Lights Tour" maxlength="60" />
      </label>
      <label class="field"><span>Your name</span>
        <input value=${form.name} onInput=${set('name')} placeholder="e.g. Dad" required maxlength="40" autocomplete="nickname" />
      </label>
      <label class="field"><span>Password (6+ characters — keep this one secret from the elves!)</span>
        <input type="password" value=${form.password} onInput=${set('password')} required minlength="6" autocomplete="new-password" />
      </label>
      <div class="field"><span class="muted small bold">Pick your avatar</span>
        <div class="row mt mb"><${Avatar} user=${{ ...form, name: form.name || 'You' }} size="lg" /><span class="muted">Looking good!</span></div>
        <${AvatarPicker} value=${form.avatar} onChange=${set('avatar')} />
      </div>
      <div class="field"><span class="muted small bold">And a colour</span>
        <div class="mt"><${ColorPicker} value=${form.color} onChange=${set('color')} /></div>
      </div>
      <button class="btn primary block big mt" disabled=${busy}>Start the tour 🚗</button>
    </form>
  </div>`;
}

async function logIn(userId, secret) {
  const { user: me } = await api.post('/login', { userId, secret });
  store.set({ user: me, actingAs: null });
  await refreshBoot();
  navigate('/', { replace: true });
}

function PinPad({ user, onCancel }) {
  const [secret, setSecret] = useState('');
  const [shake, setShake] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (value = secret) => {
    if (!value || busy) return;
    setBusy(true);
    setError('');
    try {
      await logIn(user.id, value);
    } catch (err) {
      setError(err.message);
      setSecret('');
      setShake(true);
      setTimeout(() => setShake(false), 450);
    } finally {
      setBusy(false);
    }
  };

  const press = (d) => {
    if (secret.length < 8) setSecret(secret + d);
  };

  useEffect(() => {
    if (user.is_admin) return undefined;
    const onKey = (e) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') setSecret((s) => s.slice(0, -1));
      else if (e.key === 'Enter') submit();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  return html`<${Modal} title=${`Hi ${user.name}!`} onClose=${onCancel}>
    <div class="center">
      <${Avatar} user=${user} size="xl" />
      ${user.is_admin
        ? html`<form
            class="mt"
            onSubmit=${(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <label class="field"><span>Grown-up password</span>
              <input
                type="password"
                autofocus
                class=${shake ? 'shake' : ''}
                value=${secret}
                onInput=${(e) => setSecret(e.target.value)}
                autocomplete="current-password"
              />
            </label>
            ${error && html`<p class="bold" style="color:#ff8b96">${error}</p>`}
            <button class="btn green block big" disabled=${busy || !secret}>Let me in</button>
          </form>`
        : html`<p class="muted mt">Type your secret PIN</p>
            <div class=${`pin-dots ${shake ? 'shake' : ''}`}>
              ${secret ? [...secret].map((_, i) => html`<i key=${i} />`) : html`<span class="muted">• • • •</span>`}
            </div>
            ${error && html`<p class="bold" style="color:#ff8b96">${error}</p>`}
            <div class="pinpad">
              ${['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(
                (d) => html`<button key=${d} onClick=${() => press(d)} aria-label=${d}>${d}</button>`,
              )}
              <button onClick=${() => setSecret(secret.slice(0, -1))} aria-label="Delete">⌫</button>
              <button onClick=${() => press('0')} aria-label="0">0</button>
              <button class="go" onClick=${() => submit()} disabled=${busy} aria-label="Go">✓</button>
            </div>`}
    </div>
  <//>`;
}

export function Login() {
  const { boot } = useStore();
  const [users, setUsers] = useState(null);
  const [picked, setPicked] = useState(null);
  const [busy, run] = useAction();

  // Children without a PIN go straight in.
  const choose = (u) => (u.needs_secret ? setPicked(u) : run(() => logIn(u.id)));

  useEffect(() => {
    api.get('/login-users').then((d) => setUsers(d.users));
  }, []);

  return html`<div style="padding-top:20px">
    <${Lights} />
    <div class="center" style="margin:26px 0 12px">
      <div style="font-size:60px">🎅🏠✨</div>
      <h1 class="mt">${boot.appName}</h1>
      <p class="muted">Who's coming on the tour?</p>
    </div>
    ${!users
      ? html`<${Loading} />`
      : html`<div class="who-grid">
          ${users.map(
            (u) => html`<button key=${u.id} class="who" disabled=${busy} onClick=${() => choose(u)}>
              <${Avatar} user=${u} size="lg" />
              <span>${u.name}</span>
            </button>`,
          )}
        </div>`}
    ${picked && html`<${PinPad} user=${picked} onCancel=${() => setPicked(null)} />`}
  </div>`;
}
