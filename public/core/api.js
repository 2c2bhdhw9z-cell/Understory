import { bus } from './bus.js';

export const clientId = Math.random().toString(36).slice(2) + Date.now().toString(36);

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

let unloading = false;
addEventListener('pagehide', () => { unloading = true; }, { capture: true });
addEventListener('pageshow', () => { unloading = false; });

export async function request(method, url, { json, body, headers = {} } = {}) {
  const opts = { method, headers: { 'X-Understory': '1', 'X-Client-Id': clientId, ...headers }, credentials: 'same-origin' };
  if (json !== undefined) {
    opts.body = JSON.stringify(json);
    opts.headers['Content-Type'] = 'application/json';
  } else if (body !== undefined) opts.body = body;
  // Lets a last autosave finish while the page is closing (browsers cap keepalive bodies at 64 KB).
  if (unloading && (!opts.body || (opts.body.size ?? opts.body.length) < 60_000)) opts.keepalive = true;
  const res = await fetch(url, opts);
  if (res.ok) return res;
  let message = res.statusText;
  try { message = (await res.json()).error || message; } catch {}
  if (res.status === 401 && !url.startsWith('/api/auth/')) bus.emit('auth:required');
  if (res.status === 423) bus.emit('auth:locked');
  throw new ApiError(res.status, message);
}

const jsonOf = async (p) => (await p).json();

export const api = {
  get: (url) => jsonOf(request('GET', url)),
  post: (url, json = {}) => jsonOf(request('POST', url, { json })),
  patch: (url, json) => jsonOf(request('PATCH', url, { json })),
  put: (url, json) => jsonOf(request('PUT', url, { json })),
  del: (url) => jsonOf(request('DELETE', url)),
};

/** One EventSource per page; server events are re-published on the bus. */
export function connectEvents() {
  const source = new EventSource(`/api/events?client=${clientId}`);
  source.onmessage = (e) => {
    const ev = JSON.parse(e.data);
    if (ev.type === 'db') bus.emit('db:' + ev.collection, ev);
    bus.emit(ev.type, ev);
  };
  return source;
}
