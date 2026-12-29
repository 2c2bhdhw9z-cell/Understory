/** Sign-in and lock screens. */
import { html, render, useState, useEffect, useRef, Button, fmt } from '@os/ui';
import { api } from './api.js';
import { settings } from './state.js';
import { createScene } from './garden-scene.js';
import { isTouch } from './device.js';

const Logo = () => html`<img src="/favicon.svg" alt="" width="64" height="64" />`;

/** The forest behind the sign-in and lock cards. */
function Scene({ seed, weather }) {
  const ref = useRef();
  useEffect(() => {
    const scene = createScene(ref.current, { seed, weather });
    return () => scene.destroy();
  }, []);
  return html`<div class="gate-scene" ref=${ref} aria-hidden="true"></div>`;
}

function useClock() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  return now;
}

export function showAuth(root, onDone) {
  function Auth() {
    const [mode, setMode] = useState('login');
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const userRef = useRef();
    useEffect(() => { if (!isTouch()) userRef.current.focus(); }, []); // no keyboard unasked
    const run = async (fn) => {
      setError('');
      setBusy(true);
      try {
        const me = await fn();
        render(null, root);
        onDone(me);
      } catch (e) {
        setError(e.message);
        setBusy(false);
      }
    };
    const submit = (e) => {
      e.preventDefault();
      run(() => api.post(mode === 'login' ? '/api/auth/login' : '/api/auth/register', { username, password }));
    };
    const demo = () => run(async () => {
      const cred = { username: 'demo', password: 'understory', displayName: 'Demo' };
      try { return await api.post('/api/auth/login', cred); } catch (e) {
        if (e.status !== 401) throw e;
        return api.post('/api/auth/register', cred);
      }
    });
    return html`<div class="gate">
      <${Scene} seed="understory" />
      <form class="gate-card" onSubmit=${submit}>
        <${Logo} />
        <h1>Understory</h1>
        <p class="muted">A quiet place under the canopy where your work grows.</p>
        <input ref=${userRef} class="input" name="username" autocomplete="username" placeholder="Username" aria-label="Username" value=${username} onInput=${(e) => setUsername(e.target.value)} />
        <input class="input" name="password" type="password" autocomplete=${mode === 'login' ? 'current-password' : 'new-password'} placeholder="Password" aria-label="Password" value=${password} onInput=${(e) => setPassword(e.target.value)} />
        <div class="gate-error" role="alert">${error}</div>
        <button class="btn btn-primary" disabled=${busy || !username || !password}>${mode === 'login' ? 'Sign in' : 'Create account'}</button>
        <button type="button" class="btn btn-ghost" onClick=${() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); }}>${mode === 'login' ? 'Create an account' : 'I already have an account'}</button>
        <${Button} variant="ghost" icon="sprout" onClick=${demo} disabled=${busy}>Explore with the demo account<//>
      </form>
    </div>`;
  }
  render(html`<${Auth} />`, root);
}

export function showLock(host, user, { onUnlock }) {
  const el = document.createElement('div');
  host.append(el);
  function Lock() {
    const now = useClock();
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const ref = useRef();
    useEffect(() => { if (!isTouch()) ref.current.focus(); }, []);
    const submit = async (e) => {
      e.preventDefault();
      try {
        await api.post('/api/auth/unlock', { password });
        render(null, el);
        el.remove();
        onUnlock();
      } catch (err) {
        if (err.status === 401) return location.reload();
        setError(err.status === 403 ? 'Wrong password. Try again.' : err.message);
        setPassword('');
        ref.current.focus();
      }
    };
    return html`<div class="gate lock-screen">
      <${Scene} seed=${user.id} weather=${settings.get('wallpaper', 'forest')} />
      <div class="lock-clock"><div class="big">${fmt.time(now)}</div><div>${new Date(now).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</div></div>
      <form class="gate-card" onSubmit=${submit}>
        <div class="avatar big" style=${`background:${user.color}`}>${user.displayName[0].toUpperCase()}</div>
        <h2>${user.displayName}</h2>
        <p class="muted">Locked</p>
        ${user.username === 'demo' && html`<p class="muted small">The demo account's password is <strong>understory</strong></p>`}
        <input ref=${ref} class="input" type="password" placeholder="Password" aria-label="Password" value=${password} onInput=${(e) => setPassword(e.target.value)} />
        <div class="gate-error" role="alert">${error}</div>
        <button class="btn btn-primary" disabled=${!password}>Unlock</button>
        <button type="button" class="btn btn-ghost" onClick=${async () => { await api.post('/api/auth/logout').catch(() => {}); location.reload(); }}>Sign out</button>
      </form>
    </div>`;
  }
  render(html`<${Lock} />`, el);
}
