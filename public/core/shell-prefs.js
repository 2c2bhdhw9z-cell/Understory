/** The shell's own per-user preferences (window session, dock, tour). One writer, flushed before the page goes. */
import { api } from './api.js';
import { loadPrefs } from './state.js';

let data = {};
let timer = null;

function write() {
  clearTimeout(timer);
  timer = null;
  return api.put('/api/prefs/shell', data).catch((e) => console.warn('Could not save the desktop layout:', e.message));
}

export const shellPrefs = {
  async load() { data = await loadPrefs('shell'); },
  get: (key, fallback) => data[key] ?? fallback,
  set(key, value) {
    data[key] = value;
    clearTimeout(timer);
    timer = setTimeout(write, 250);
  },
  /** Writes right away and resolves when the server has it. */
  save(key, value) {
    data[key] = value;
    return write();
  },
  flush: () => (timer === null ? Promise.resolve() : write()),
};

addEventListener('pagehide', () => shellPrefs.flush());
