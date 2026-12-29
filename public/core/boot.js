import './device.js';
import { api } from './api.js';
import { session, settings, applyTheme } from './state.js';
import { showAuth, showLock } from './auth-ui.js';
import { startShell } from './shell.js';

const root = document.getElementById('root');
applyTheme({ theme: 'dark', accent: 'moss' });

async function enter(me) {
  session.user = me.user;
  if (me.settings) settings.prime(me.settings);
  if (me.locked) {
    root.innerHTML = '';
    showLock(root, me.user, { onUnlock: () => startShell(root) });
    return;
  }
  await startShell(root);
}

try {
  await enter(await api.get('/api/auth/me'));
} catch (e) {
  if (e.status === 401) showAuth(root, enter);
  else {
    root.textContent = `Understory could not start: ${e.message}`;
    console.error(e);
  }
}
