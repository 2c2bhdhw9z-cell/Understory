/** The UI kit every app imports: `import { html, useState, Button, ... } from '@os/ui'` */
import { h, render, Fragment } from 'preact';
import { useState, useEffect, useRef, useMemo, useCallback, useLayoutEffect, useReducer } from 'preact/hooks';
import htm from 'htm';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import ICONS from '/vendor/icons.js';
import { applyChange } from './data.js';
import { settings } from './state.js';

export const html = htm.bind(h);
export { h, render, Fragment, useState, useEffect, useRef, useMemo, useCallback, useLayoutEffect, useReducer };
export const cls = (...a) => a.filter(Boolean).join(' ');

export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Markdown may come from anywhere (an import, an upload), so it must not borrow the OS's classes to fake a
// lock screen or dialog. Only the classes the renderers themselves add survive. A caller that passes its own
// allow-list (the Writer editor) filters for itself.
DOMPurify.addHook('uponSanitizeAttribute', (node, data, config) => {
  if (config?.ALLOWED_ATTR) return;
  if (data.attrName === 'class') {
    data.attrValue = data.attrValue.split(/\s+/).filter((c) => /^(language-|notes-)/.test(c)).join(' ');
    data.keepAttr = !!data.attrValue;
  } else if (data.attrName === 'xlink:href' || (data.attrName === 'href' && node.nodeName === 'AREA')) {
    data.keepAttr = false; // link forms the previews' click handlers would miss
  }
});

/** Safe HTML from Markdown: no scripts, no restyling of the page, nothing that posts or navigates this tab away. */
export const markdown = (text) => DOMPurify.sanitize(marked.parse(String(text || ''), { gfm: true, breaks: true }), {
  ADD_ATTR: ['target', 'data-wiki'],
  FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select', 'option', 'dialog', 'iframe', 'map', 'area', 'svg', 'math'],
  FORBID_ATTR: ['style', 'action', 'formaction', 'form', 'popover', 'popovertarget', 'autofocus'],
});

export const iconNames = Object.keys(ICONS);
export function iconSvg(name, size = 18) {
  return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.info}</svg>`;
}
/** Lucide icon by name, e.g. <${Icon} name="trash-2" /> */
export function Icon({ name, size = 18, class: c, style }) {
  return html`<svg class=${cls('icon', c)} style=${style} width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" dangerouslySetInnerHTML=${{ __html: ICONS[name] || ICONS.info }}></svg>`;
}

export function Button({ icon, children, variant = 'default', small, active, class: c, ...rest }) {
  return html`<button type="button" class=${cls('btn', variant !== 'default' && 'btn-' + variant, small && 'btn-small', active && 'active', c)} ...${rest}>${icon && html`<${Icon} name=${icon} size=${small ? 14 : 16} />`}${children}</button>`;
}

/** title is required: it is the tooltip and the accessible name. */
export function IconButton({ icon, title, active, size = 17, class: c, ...rest }) {
  return html`<button type="button" class=${cls('iconbtn', active && 'active', c)} title=${title} aria-label=${title} aria-pressed=${active === undefined ? undefined : !!active} ...${rest}><${Icon} name=${icon} size=${size} /></button>`;
}

export const Toolbar = ({ children, class: c }) => html`<div class=${cls('toolbar', c)}>${children}</div>`;
export const Spacer = () => html`<div class="spacer"></div>`;
export const Sep = () => html`<div class="sep"></div>`;
export const Sidebar = ({ children, style }) => html`<nav class="sidebar" style=${style}>${children}</nav>`;
export const SideTitle = ({ children }) => html`<div class="side-title">${children}</div>`;
export function SideItem({ icon, label, active, count, color, ...rest }) {
  return html`<button type="button" class=${cls('side-item', active && 'active')} ...${rest}>${icon && html`<${Icon} name=${icon} size=${15} style=${color ? `color:${color}` : ''} />`}<span class="grow ellipsis">${label}</span>${count !== undefined && html`<span class="count">${count}</span>`}</button>`;
}

export function EmptyState({ icon = 'leaf', title, hint, children }) {
  return html`<div class="empty"><${Icon} name=${icon} size=${38} /><h3>${title}</h3>${hint && html`<div>${hint}</div>`}${children}</div>`;
}

export function SearchBox({ value, onInput, placeholder = 'Search', inputRef, style }) {
  return html`<div class="search" style=${style}><${Icon} name="search" size=${14} />
    <input ref=${inputRef} type="text" value=${value} placeholder=${placeholder} aria-label=${placeholder}
      onInput=${(e) => onInput(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Escape' && value) { e.stopPropagation(); onInput(''); } }} />
    ${value && html`<${IconButton} icon="x" title="Clear search" size=${13} onClick=${() => onInput('')} />`}</div>`;
}

export function Segmented({ options, value, onChange }) {
  return html`<div class="segmented" role="tablist">${options.map((o) => {
    const opt = typeof o === 'string' ? { value: o, label: o } : o;
    return html`<button type="button" role="tab" aria-selected=${value === opt.value} class=${value === opt.value ? 'active' : ''} title=${opt.title} onClick=${() => onChange(opt.value)}>${opt.icon && html`<${Icon} name=${opt.icon} size=${14} />`}${opt.label}</button>`;
  })}</div>`;
}

export function Switch({ checked, onChange, label }) {
  return html`<label class="switch"><input type="checkbox" checked=${!!checked} onChange=${(e) => onChange(e.target.checked)} />${label && html`<span>${label}</span>`}</label>`;
}

/** Live view of a collection: const [docs, col] = useCollection(ctx, 'notes'). docs is null while loading. */
export function useCollection(ctx, name) {
  const col = useMemo(() => ctx.db(name), [name]);
  const [docs, setDocs] = useState(null);
  useEffect(() => {
    let alive = true;
    const early = [];
    let loaded = false;
    const off = col.subscribe((ev) => (loaded ? setDocs((d) => applyChange(d, ev)) : early.push(ev)));
    col.list().then((list) => {
      if (!alive) return;
      loaded = true;
      setDocs(early.reduce(applyChange, list));
    }).catch((e) => ctx.toast(e.message));
    return () => { alive = false; off(); };
  }, [name]);
  return [docs, col];
}

/** Per-user, per-app preference kept on the server: const [view, setView] = usePref(ctx, 'view', 'grid') */
export function usePref(ctx, key, initial) {
  const [value, setValue] = useState(() => ctx.prefs.get(key, initial));
  const set = useCallback((v) => setValue((old) => {
    const next = typeof v === 'function' ? v(old) : v;
    ctx.prefs.set(key, next);
    return next;
  }), [key]);
  return [value, set];
}

/**
 * Debounced, ordered autosave that also flushes on window close and page unload.
 * const saver = useAutosave(ctx, (value) => col.update(id, value)); saver.queue(value); saver.status
 * queue() may get a per-call save function as second argument, so switching documents never writes to the wrong one.
 */
export function useAutosave(ctx, save, delay = 600) {
  const s = useRef({ timer: null, pending: null, jobs: [], chain: Promise.resolve() }).current;
  const saveRef = useRef(save);
  saveRef.current = save;
  const [status, setStatus] = useState('saved');
  const exec = useCallback(async (job) => {
    if (job.started) return;
    job.started = true;
    try {
      await job.fn(job.value);
      if (!s.pending) setStatus('saved');
    } catch (e) {
      // Refused by the lock screen: keep the edit and send it after unlocking.
      if (e.status === 423) s.pending ||= { value: job.value, fn: job.fn, key: job.key };
      else ctx.toast('Could not save: ' + e.message);
      setStatus(e.status === 423 ? 'dirty' : 'error');
    }
    s.jobs = s.jobs.filter((j) => j !== job);
  }, []);
  const flush = useCallback((ev) => {
    clearTimeout(s.timer);
    const job = s.pending;
    s.pending = null;
    if (job) {
      setStatus('saving');
      s.jobs.push(job);
      s.chain = s.chain.then(() => exec(job));
    }
    // While the page closes, promise callbacks no longer run: send everything still waiting right now.
    if (ev?.type === 'pagehide') for (const j of [...s.jobs]) exec(j);
    return s.chain;
  }, []);
  const queue = useCallback((value, fn) => {
    const target = fn || saveRef.current;
    if (s.pending && fn && s.pending.fn !== fn && s.pending.key !== fn.key) flush();
    s.pending = { value, fn: target, key: fn?.key };
    setStatus('dirty');
    clearTimeout(s.timer);
    s.timer = setTimeout(flush, delay);
  }, [flush, delay]);
  useEffect(() => {
    const off = ctx.onClose(flush);
    const offUnlock = ctx.on('unlocked', () => flush());
    addEventListener('pagehide', flush);
    return () => { off(); offUnlock(); removeEventListener('pagehide', flush); flush(); };
  }, [flush]);
  return { queue, flush, status, get dirty() { return !!s.pending; } };
}

export const SaveState = ({ status }) => html`<span class="muted small">${status === 'saved' ? 'Saved' : status === 'error' ? 'Not saved' : 'Saving…'}</span>`;

/** Date helpers shared by apps. */
export const fmt = {
  time: (t) => new Date(t).toLocaleTimeString([], settings.get('clock24', true)
    ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
    : { hour: 'numeric', minute: '2-digit', hourCycle: 'h12' }),
  date: (t) => new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }),
  shortDate: (t) => new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' }),
  dateTime: (t) => `${fmt.shortDate(t)}, ${fmt.time(t)}`,
  /** local YYYY-MM-DD */
  iso: (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; },
  /** A stored YYYY-MM-DD as people say it; anything else comes back unchanged. */
  isoDay: (s) => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s); return m ? new Date(m[1], m[2] - 1, m[3]).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : s; },
  ago: (t) => {
    const s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 45) return 'just now';
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    return fmt.shortDate(t);
  },
  bytes: (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`),
};

export function downloadBlob(name, data, type = 'application/octet-stream') {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
