// Watches what the person does and ticks discoveries off; progress is stored on the server.
// The shell starts this at sign-in, so things count with the guide closed.
import { api } from '/core/api.js';
import { bus } from '/core/bus.js';
import { toast } from '/core/dialogs.js';
import { prefsFor } from '/core/state.js';
import { apps } from '/core/apps.js';
import { isPhone } from '/core/device.js';
import { DISCOVERIES } from './discoveries.js';

const prefs = prefsFor('guide');
const listeners = new Set();
let started = false;
let timer = null;
let scanning = false;
const queued = new Set();
let wasLocked = false;
let news = [];
let newsTimer = null;

export const found = () => prefs.get('found', {});
export const available = () => DISCOVERIES.filter((d) => (!d.app || apps.get(d.app)) && !(d.wide && isPhone() && !found()[d.id]));
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const tell = () => { for (const fn of listeners) fn(); };

const RANKS = [[0, 'Bare soil'], [0.01, 'Seedling'], [0.25, 'Sapling'], [0.5, 'Young oak'], [0.75, 'Old growth'], [1, 'Keeper of the forest']];
export const rankOf = (fraction) => RANKS.filter(([at]) => fraction >= at).pop()[1];

function announce() {
  const list = news.splice(0);
  // Someone who has never opened the guide is not interrupted; the discovery is still kept.
  if (!list.length || !prefs.get('opened')) return;
  const all = available();
  const count = all.filter((d) => found()[d.id]).length;
  const rank = rankOf(count / all.length);
  const rose = rank !== rankOf(Math.max(0, count - list.length) / all.length);
  toast(`${list.length === 1 ? list[0].title : `${list[0].title}, and ${list.length - 1} more`} (${count} of ${all.length})${rose ? `. You are now: ${rank}` : ''}`, {
    title: 'Field Guide · discovered', action: 'See your grove', onAction: () => apps.open('guide', { page: 'grove' }), duration: rose ? 7000 : 4500,
  });
}

export function mark(id) {
  const d = available().find((x) => x.id === id);
  if (!d || found()[id]) return;
  prefs.set('found', { ...found(), [id]: Date.now() });
  news.push(d);
  clearTimeout(newsTimer);
  newsTimer = setTimeout(announce, 500);
  tell();
}

const LOADERS = {
  files: () => api.get('/api/fs/all'),
  trash: () => api.get('/api/fs/trash'),
  links: async () => (await api.get('/api/links')).links,
  settings: () => api.get('/api/settings'),
  forage: () => api.get('/api/prefs/forage'),
  shell: () => api.get('/api/prefs/shell'),
};
const load = (key) => (key.startsWith('db:') ? api.get(`/api/db/${key.slice(3)}`) : LOADERS[key]());
const locked = () => document.body.classList.contains('locked');
const COLLECTIONS = ['notes', 'tasks', 'events', 'contacts', 'habits', 'journal'];
const ALL = [...COLLECTIONS.map((c) => `db:${c}`), 'files', 'trash', 'links', 'settings', 'forage', 'shell'];

/** Answers what the server knows. `keys` limits the work to what changed; none means everything. */
export async function scan(keys) {
  for (const k of keys || ALL) queued.add(k);
  if (scanning || locked()) return;
  scanning = true;
  try {
    while (queued.size) {
      const now = new Set(queued);
      queued.clear();
      const need = available().filter((d) => d.test && !found()[d.id] && d.needs.some((k) => now.has(k)));
      const state = {};
      await Promise.all([...new Set(need.flatMap((d) => d.needs))].map(async (key) => { state[key] = await load(key).catch(() => null); }));
      for (const d of need) if (d.test(state)) mark(d.id);
      if (now.has('files') && !found().version) await lookForRings();
    }
  } finally {
    scanning = false;
  }
}

/** A file has a ring once an older version of it is kept. Only a few recently changed files are asked about. */
const asked = new Map(); // file id → modification time already checked
async function lookForRings() {
  const files = (await api.get('/api/fs/all').catch(() => []))
    .filter((f) => f.type === 'file' && f.modified > f.created && asked.get(f.id) !== f.modified)
    .sort((a, b) => b.modified - a.modified).slice(0, 6);
  for (const f of files) {
    asked.set(f.id, f.modified);
    const versions = await api.get(`/api/fs/versions?path=${encodeURIComponent(f.path)}`).catch(() => []);
    if (versions.length) return mark('version');
  }
}

const later = new Set();
function schedule(...keys) {
  for (const k of keys) later.add(k);
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    const now = [...later];
    later.clear();
    scan(now);
  }, 700);
}

/** Things that only show on screen: panels, clearings, snapped windows, open apps. */
function look() {
  if (locked()) { wasLocked = true; return; }
  if (wasLocked) { wasLocked = false; mark('lock'); }
  const on = (selector) => document.querySelector(selector);
  if (on('.chrome .palette')) mark('forage');
  if (on('.chrome .canopy')) mark('canopy');
  if (on('.chrome .sheet-back')) mark('shortcuts');
  if (on('.chrome .launcher')) mark('launcher');
  const clearing = on('.chrome .clearing.active');
  if (clearing && clearing.dataset.clearing !== '1') mark('clearing');
  if (on('.window.snapped')) mark('snap');
  for (const d of DISCOVERIES) if (d.window && on(`.window[data-app="${d.window}"]`)) mark(d.id);
}

export function start() {
  if (started) return;
  started = true;
  for (const c of COLLECTIONS) bus.on(`db:${c}`, () => schedule(`db:${c}`));
  bus.on('fs', () => schedule('files', 'trash'));
  bus.on('links', () => schedule('links'));
  bus.on('settings:changed', () => schedule('settings'));
  bus.on('unlocked', () => scan());
  bus.on('apps', () => { schedule(...ALL); tell(); });
  const watcher = new MutationObserver(look);
  const chrome = document.querySelector('.chrome');
  if (chrome) watcher.observe(chrome, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  watcher.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  setInterval(look, 1000);
  document.addEventListener('click', (e) => { if (e.target.closest?.('.garden-plant')) mark('plant'); }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.closest?.('.window[data-app="terminal"]') && String(e.target.value ?? e.target.textContent ?? '').trim()) mark('terminal');
  }, true);
  look();
}
