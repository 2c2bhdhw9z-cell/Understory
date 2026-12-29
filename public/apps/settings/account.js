import { html, useState, useEffect, useRef, Button, Icon, fmt, cls } from '@os/ui';
import { Group, Choices, useLoad, plural } from './parts.js';

const COLOR_NAMES = { '#7fb069': 'Leaf', '#e8a33d': 'Amber', '#c0567a': 'Berry', '#4e9fbf': 'Lake', '#cc7a52': 'Clay', '#8f7cc9': 'Violet', '#d9c36a': 'Sand', '#5fb3a1': 'Teal', '#e58f9c': 'Rose', '#9fb3c8': 'Slate' };
const initial = (name) => ([...name.trim()][0] || '?').toUpperCase();

function Profile({ ctx }) {
  const [info] = useLoad(() => ctx.api.get('/api/account'));
  const [name, setName] = useState(ctx.user.displayName);
  const [saved, setSaved] = useState(ctx.user.displayName);
  const [color, setColor] = useState(ctx.user.color);
  const [error, setError] = useState('');
  const savedRef = useRef(saved);

  // Takes a profile from the server without overwriting a name that is being typed.
  const adopt = (user) => {
    const before = savedRef.current;
    savedRef.current = user.displayName;
    setName((draft) => (draft === before ? user.displayName : draft));
    setSaved(user.displayName);
    setColor(user.color);
    Object.assign(ctx.user, user);
    ctx.setTitle('Account'); // redraws the top bar with the new name and colour
  };
  useEffect(() => ctx.on('account', ({ user }) => adopt(user)), []);

  const update = async (patch) => {
    try {
      const { user } = await ctx.api.patch('/api/account/profile', patch);
      setError('');
      adopt(user);
      return user;
    } catch (e) { setError(e.message); }
  };
  const saveName = async (e) => {
    e.preventDefault();
    const user = await update({ displayName: name });
    if (!user) return;
    setName(user.displayName);
    ctx.toast('Name saved');
  };

  return html`<${Group} title="Profile">
    <div class="settings-profile">
      <div class="avatar big" style=${`background:${color}`} aria-hidden="true">${initial(name)}</div>
      <form class="col grow" onSubmit=${saveName}>
        <label class="col">Display name
          <span class="row"><input class="input grow" maxlength="40" value=${name} onInput=${(e) => { setName(e.target.value); setError(''); }} />
          <button class="btn btn-primary" disabled=${!name.trim() || name.trim() === saved}>Save name</button></span></label>
        <span class="muted small">Signed in as <strong>@${ctx.user.username}</strong>${ctx.user.createdAt ? `, member since ${fmt.date(ctx.user.createdAt)}` : ''}</span>
      </form>
    </div>
    <div class="settings-label">Avatar colour</div>
    <${Choices} label="Avatar colour" class="dots" value=${color} options=${(info?.colors || []).map((id) => ({ id, name: COLOR_NAMES[id] || id }))} onPick=${(c) => update({ color: c })}>
      ${(o) => html`<span class="settings-dot" style=${`background:${o.id}`}>${o.id === color && html`<${Icon} name="check" size=${14} />`}</span>`}
    <//>
    <div class="settings-error" role="alert">${error}</div>
  <//>`;
}

const EMPTY = { current: '', next: '', again: '' };

function Password({ ctx, onChanged }) {
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const field = (key, label, autocomplete) => html`<label class="col">${label}
    <input class="input" type="password" autocomplete=${autocomplete} value=${form[key]}
      onInput=${(e) => { const { value } = e.target; setForm((f) => ({ ...f, [key]: value })); setError(''); }} /></label>`;
  const submit = async (e) => {
    e.preventDefault();
    if (form.next.length < 4) return setError('The new password needs at least 4 characters.');
    if (form.next !== form.again) return setError('The two new passwords do not match.');
    setBusy(true);
    try {
      const { signedOut } = await ctx.api.post('/api/account/password', { current: form.current, password: form.next });
      setForm(EMPTY);
      ctx.toast(signedOut ? `Password changed. ${plural(signedOut, 'other session')} signed out.` : 'Password changed.');
      onChanged();
    } catch (err) { setError(err.message); }
    setBusy(false);
  };

  return html`<${Group} title="Password" hint="Changing it keeps you signed in here and signs out every other browser.">
    <form class="col settings-form" onSubmit=${submit}>
      <input type="text" autocomplete="username" value=${ctx.user.username} hidden readOnly />
      ${field('current', 'Current password', 'current-password')}
      ${field('next', 'New password', 'new-password')}
      ${field('again', 'Repeat new password', 'new-password')}
      <div class="settings-error" role="alert">${error}</div>
      <div><button class="btn btn-primary" disabled=${busy || !form.current || !form.next || !form.again}>Change password</button></div>
    </form>
  <//>`;
}

function Sessions({ ctx, refresh }) {
  const [sessions, reload, error] = useLoad(() => ctx.api.get('/api/account/sessions'), 5000);
  useEffect(() => { if (refresh) reload(); }, [refresh]);
  const others = (sessions || []).filter((s) => !s.current);
  const end = async (s) => {
    try {
      await ctx.api.del(`/api/account/sessions/${s.id}`);
      ctx.toast(`Signed out ${s.device}.`);
    } catch (e) { ctx.toast(e.message); }
    reload();
  };
  const endOthers = async () => {
    if (!(await ctx.confirm('Every other browser and device will have to sign in again.', { title: 'Sign out all other sessions?', ok: 'Sign out others', danger: true }))) return;
    try {
      const { signedOut } = await ctx.api.post('/api/account/sessions/end-others');
      ctx.toast(`Signed out ${plural(signedOut, 'other session')}.`);
    } catch (e) { ctx.toast(e.message); }
    reload();
  };

  return html`<${Group} title="Where you are signed in">
    ${error && html`<div class="settings-error" role="alert">${error}</div>`}
    <ul class="settings-list" aria-label="Sessions">
      ${(sessions || []).map((s) => html`<li class="settings-item" key=${s.id}>
        <${Icon} name=${s.mobile ? 'phone' : 'monitor'} size=${22} />
        <div class="grow">
          <div class="row wrap"><strong>${s.device}</strong>${s.current && html`<span class="chip settings-chip-on">This session</span>`}${s.locked && html`<span class="chip">Locked</span>`}</div>
          <div class="muted small">${s.active ? 'Active now' : `Last seen ${fmt.ago(s.lastSeen)}`} · signed in ${fmt.dateTime(s.createdAt)}</div>
        </div>
        ${!s.current && html`<${Button} small onClick=${() => end(s)}>Sign out<//>`}
      </li>`)}
    </ul>
    <div><${Button} icon="log-out" disabled=${!others.length} onClick=${endOthers}>Sign out all other sessions<//></div>
  <//>`;
}

function DeleteDialog({ ctx, close }) {
  const [password, setPassword] = useState('');
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const first = useRef();
  useEffect(() => first.current.focus(), []);
  const matches = typed.trim().toLowerCase() === ctx.user.username.toLowerCase();
  const submit = async (e) => {
    e.preventDefault();
    if (!password || !matches) return;
    setBusy(true);
    try {
      await ctx.api.post('/api/account/delete', { password, confirm: typed });
      location.reload();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  return html`<form class="col settings-dialog" onSubmit=${submit}>
    <h3>Delete your account?</h3>
    <p>Your files, notes and every other item, your settings and your sessions are removed for good. Mail and chat messages you already sent are not taken back. This cannot be undone. To keep a copy, export your data first.</p>
    <label class="col">Password
      <input ref=${first} class="input" type="password" autocomplete="current-password" value=${password} onInput=${(e) => { setPassword(e.target.value); setError(''); }} /></label>
    <label class="col"><span>Type <strong>${ctx.user.username}</strong> to confirm</span>
      <input class="input" autocomplete="off" spellcheck="false" value=${typed} onInput=${(e) => { setTyped(e.target.value); setError(''); }} /></label>
    <div class="settings-error" role="alert">${error}</div>
    <div class="actions">
      <button type="button" class="btn" onClick=${() => close(null)}>Cancel</button>
      <button class=${cls('btn', 'btn-danger')} disabled=${busy || !password || !matches}>Delete my account</button>
    </div>
  </form>`;
}

export function Account({ ctx }) {
  const [changes, setChanges] = useState(0);
  return html`
    <${Profile} ctx=${ctx} />
    <${Password} ctx=${ctx} onChanged=${() => setChanges((n) => n + 1)} />
    <${Sessions} ctx=${ctx} refresh=${changes} />
    <${Group} title="Delete account" class="danger" hint="Removes your account and everything in it.">
      <div><${Button} variant="danger" icon="trash-2" onClick=${() => ctx.modal(({ close }) => html`<${DeleteDialog} ctx=${ctx} close=${close} />`)}>Delete account…<//></div>
    <//>`;
}
