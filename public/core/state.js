/** Signed-in user, settings and per-app preferences (all stored on the server). */
import { api } from './api.js';
import { bus } from './bus.js';

export const session = { user: null };

export const ACCENTS = {
  moss: { color: '#8cc474', on: '#10200f' },
  amber: { color: '#edae49', on: '#241700' },
  berry: { color: '#e07a9d', on: '#2b0713' },
  lake: { color: '#6cbfdc', on: '#062330' },
  clay: { color: '#e29066', on: '#2a0f02' },
  violet: { color: '#ab9ae8', on: '#160d38' },
};

let current = { theme: 'dark', accent: 'moss' };

export function applyTheme(s) {
  const root = document.documentElement;
  const dark = s.theme === 'auto' ? matchMedia('(prefers-color-scheme: dark)').matches : s.theme !== 'light';
  root.dataset.theme = dark ? 'dark' : 'light';
  const accent = ACCENTS[s.accent] || ACCENTS.moss;
  root.style.setProperty('--accent', accent.color);
  root.style.setProperty('--on-accent', accent.on);
}

export const settings = {
  get: (key, fallback) => (key === undefined ? current : current[key] ?? fallback),
  async set(key, value) {
    const patch = typeof key === 'object' ? key : { [key]: value };
    current = { ...current, ...patch };
    applyTheme(current);
    bus.emit('settings:changed', current);
    current = await api.patch('/api/settings', patch);
  },
  subscribe: (fn) => bus.on('settings:changed', fn),
  /** Appearance known before the full settings can be read (lock screen). */
  prime(s) { current = { ...current, ...s }; applyTheme(current); },
  async load() {
    current = await api.get('/api/settings');
    applyTheme(current);
    bus.on('settings', (ev) => { current = ev.settings; applyTheme(current); bus.emit('settings:changed', current); });
    return current;
  },
};

const cache = new Map();
const timers = new Map();

export async function loadPrefs(appId) {
  if (!cache.has(appId)) cache.set(appId, await api.get(`/api/prefs/${appId}`).catch(() => ({})));
  return cache.get(appId);
}

const dirty = new Set();
const savePrefs = (appId) => {
  clearTimeout(timers.get(appId));
  if (!dirty.delete(appId)) return;
  api.put(`/api/prefs/${appId}`, cache.get(appId)).catch((e) => console.warn(e.message));
};
// A preference changed just before a reload must not be lost.
addEventListener('pagehide', () => { for (const appId of [...dirty]) savePrefs(appId); });

export function prefsFor(appId) {
  return {
    get: (key, fallback) => cache.get(appId)?.[key] ?? fallback,
    set(key, value) {
      const obj = cache.get(appId) || {};
      obj[key] = value;
      cache.set(appId, obj);
      dirty.add(appId);
      clearTimeout(timers.get(appId));
      timers.set(appId, setTimeout(() => savePrefs(appId), 250));
    },
  };
}
