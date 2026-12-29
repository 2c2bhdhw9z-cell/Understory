import { html, render, useState, useEffect, useRef, Icon, IconButton, cls } from '@os/ui';
import { fs, paths } from './data.js';
import { isTouch } from './device.js';

const layer = (name) => {
  let el = document.getElementById(name);
  if (!el) {
    el = Object.assign(document.createElement('div'), { id: name });
    document.body.append(el);
  }
  return el;
};

// ---------------------------------------------------------------- toasts

let toasts = [];
let toastSeq = 0;
function drawToasts() {
  render(html`<div class="toasts" role="status">${toasts.map((t) => html`
    <div class="toast" key=${t.id}>
      <div>${t.title && html`<strong>${t.title}</strong>`}<span>${t.message}</span></div>
      ${t.action && html`<button class="btn btn-small" onClick=${() => { dismiss(t.id); t.onAction?.(); }}>${t.action}</button>`}
      <${IconButton} icon="x" title="Dismiss" size=${13} onClick=${() => dismiss(t.id)} />
    </div>`)}</div>`, layer('toast-layer'));
}
function dismiss(id) { toasts = toasts.filter((t) => t.id !== id); drawToasts(); }
export function toast(message, { title, action, onAction, duration } = {}) {
  const id = ++toastSeq;
  toasts = [...toasts.slice(-3), { id, message, title, action, onAction }];
  drawToasts();
  setTimeout(() => dismiss(id), duration || (action ? 8000 : 3500));
  return id;
}

// ---------------------------------------------------------------- modals

/** Shows Body({close}) in a modal and resolves with the value passed to close (null on Escape). */
export function modal(Body, { wide } = {}) {
  return new Promise((resolve) => {
    const host = document.createElement('div');
    document.body.append(host);
    const previous = document.activeElement;
    const close = (value = null) => {
      render(null, host);
      host.remove();
      document.removeEventListener('keydown', onKey, true);
      previous?.focus?.();
      resolve(value);
    };
    const onKey = (e) => {
      const all = [...document.querySelectorAll('.modal-back')];
      if (e.key === 'Escape' && all.pop()?.parentElement === host) { e.stopPropagation(); e.preventDefault(); close(null); }
    };
    document.addEventListener('keydown', onKey, true);
    render(html`<div class="modal-back" onPointerDown=${(e) => e.target === e.currentTarget && close(null)}>
      <div class=${cls('modal', wide && 'wide')} role="dialog" aria-modal="true"><${Body} close=${close} /></div></div>`, host);
  });
}

export function confirm(message, { title = 'Are you sure?', ok = 'OK', danger = false } = {}) {
  return modal(({ close }) => {
    const ref = useRef();
    useEffect(() => ref.current.focus(), []);
    return html`<h3>${title}</h3><div>${message}</div><div class="actions">
      <button class="btn" onClick=${() => close(false)}>Cancel</button>
      <button ref=${ref} class=${cls('btn', danger ? 'btn-danger' : 'btn-primary')} onClick=${() => close(true)}>${ok}</button></div>`;
  }).then(Boolean);
}

export function alert(message, { title = 'Understory' } = {}) {
  return modal(({ close }) => html`<h3>${title}</h3><div>${message}</div><div class="actions"><button class="btn btn-primary" onClick=${() => close(true)}>OK</button></div>`);
}

/** Resolves with the entered string, or null when cancelled. */
export function prompt(label, { title, value = '', placeholder = '', ok = 'OK', type = 'text', allowEmpty = false } = {}) {
  return modal(({ close }) => {
    const ref = useRef();
    const [text, setText] = useState(value);
    useEffect(() => {
      ref.current.focus();
      const dot = value.lastIndexOf('.');
      if (['text', 'password', 'search', 'url', 'tel'].includes(type)) ref.current.setSelectionRange(0, dot > 0 ? dot : String(value).length);
    }, []);
    return html`<form class="col" onSubmit=${(e) => { e.preventDefault(); if (allowEmpty || String(text).trim()) close(text); }}>
      ${title && html`<h3>${title}</h3>`}<label class="col">${label}<input ref=${ref} class="input" type=${type} value=${text} placeholder=${placeholder} onInput=${(e) => setText(e.target.value)} /></label>
      <div class="actions"><button type="button" class="btn" onClick=${() => close(null)}>Cancel</button><button class="btn btn-primary" disabled=${!allowEmpty && !String(text).trim()}>${ok}</button></div></form>`;
  });
}

// ---------------------------------------------------------------- context menu

let closeMenu = null;
/** items: [{ label, icon, onClick, disabled, danger, hint, checked }, 'separator', ...]. at = MouseEvent or {x, y}. */
export function contextMenu(at, items) {
  at.preventDefault?.();
  at.stopPropagation?.();
  closeMenu?.();
  const x = at.clientX ?? at.x;
  const y = at.clientY ?? at.y;
  const host = document.createElement('div');
  document.body.append(host);
  const close = () => {
    render(null, host);
    host.remove();
    removeEventListener('pointerdown', outside, true);
    removeEventListener('keydown', onKey, true);
    removeEventListener('blur', close);
    if (closeMenu === close) closeMenu = null;
  };
  const outside = (e) => { if (!host.contains(e.target)) close(); };
  const onKey = (e) => {
    const buttons = [...host.querySelectorAll('button:not(:disabled)')];
    const i = buttons.indexOf(document.activeElement);
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowDown') buttons[(i + 1) % buttons.length]?.focus();
    else if (e.key === 'ArrowUp') buttons[(i - 1 + buttons.length) % buttons.length]?.focus();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  render(html`<div class="menu" role="menu">${items.filter(Boolean).map((it) => (it === 'separator' || it.separator
    ? html`<hr />`
    : html`<button role="menuitem" class=${it.danger ? 'danger' : ''} disabled=${it.disabled} onClick=${() => { close(); it.onClick?.(); }}>
        ${it.checked !== undefined ? html`<${Icon} name="check" size=${14} style=${it.checked ? '' : 'visibility:hidden'} />` : it.icon && html`<${Icon} name=${it.icon} size=${15} />`}
        ${it.color && html`<span style=${`width:12px;height:12px;border-radius:50%;background:${it.color}`}></span>`}
        <span>${it.label}</span>${it.hint && html`<span class="hint">${it.hint}</span>`}</button>`))}</div>`, host);
  const menu = host.firstChild;
  const r = menu.getBoundingClientRect();
  menu.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 6)) + 'px';
  menu.style.top = Math.max(4, Math.min(y, innerHeight - r.height - 6)) + 'px';
  setTimeout(() => {
    addEventListener('pointerdown', outside, true);
    addEventListener('keydown', onKey, true);
    addEventListener('blur', close);
  });
  closeMenu = close;
  return close;
}

// ---------------------------------------------------------------- file picker

/**
 * mode 'open' | 'save' | 'folder'. extensions like ['.md', '.txt']. Resolves with a path or null.
 */
export function filePicker({ mode = 'open', title, extensions, defaultName = '', folder = '/Documents' } = {}) {
  return modal(({ close }) => {
    const [dir, setDir] = useState(folder);
    const [items, setItems] = useState(null);
    const [picked, setPicked] = useState('');
    const [name, setName] = useState(defaultName);
    const nameRef = useRef();
    const load = () => fs.list(dir).then(setItems).catch(() => setDir('/'));
    useEffect(() => { setPicked(''); load(); }, [dir]);
    // A finger can press Save on the suggested name; the keyboard comes up only if it taps the field.
    useEffect(() => { if (mode === 'save' && !(isTouch() && defaultName)) { nameRef.current.focus(); nameRef.current.select(); } }, []);
    const fits = (f) => f.type === 'dir' || (mode !== 'folder' && (!extensions || extensions.includes(paths.extname(f.name))));
    const accept = async () => {
      if (mode === 'folder') return close(dir);
      if (mode === 'open') return picked && close(picked);
      let n = name.trim();
      if (!n || n.includes('/')) return;
      if (extensions && !extensions.includes(paths.extname(n))) n += extensions[0];
      const path = paths.join(dir, n);
      if (await fs.exists(path)) {
        if (!(await confirm(`${n} already exists in this folder. Replace it?`, { title: 'Replace file?', ok: 'Replace', danger: true }))) return;
      }
      close(path);
    };
    return html`
      <h3>${title || (mode === 'save' ? 'Save as' : mode === 'folder' ? 'Choose a folder' : 'Open a file')}</h3>
      <div class="row">
        <${IconButton} icon="arrow-up" title="Up one folder" disabled=${dir === '/'} onClick=${() => setDir(paths.dirname(dir))} />
        <span class="grow ellipsis muted">${dir === '/' ? 'Home' : 'Home' + dir.split('/').join(' / ')}</span>
        <button class="btn btn-small" onClick=${async () => {
          const n = await prompt('Folder name', { title: 'New folder', ok: 'Create' });
          if (n) { await fs.mkdir(paths.join(dir, n), { exclusive: true }).catch((e) => toast(e.message)); load(); }
        }}>New folder</button>
      </div>
      <div class="file-picker">
        ${items && !items.filter(fits).length && html`<div class="empty">Nothing here yet</div>`}
        ${items?.filter(fits).map((f) => html`<button class=${cls('list-item', picked === f.path && 'active')} key=${f.id}
          onClick=${() => { if (f.type === 'dir') setDir(f.path); else { setPicked(f.path); setName(f.name); } }}
          onDblClick=${() => { if (f.type !== 'dir' && mode === 'open') close(f.path); }}>
          <${Icon} name=${f.type === 'dir' ? 'folder' : 'file-text'} size=${16} /><span class="grow ellipsis">${f.name}</span></button>`)}
      </div>
      <form class="row" onSubmit=${(e) => { e.preventDefault(); accept(); }}>
        ${mode === 'save' && html`<input ref=${nameRef} class="input grow" aria-label="File name" value=${name} placeholder="File name" onInput=${(e) => setName(e.target.value)} />`}
        <div class="spacer"></div>
        <button type="button" class="btn" onClick=${() => close(null)}>Cancel</button>
        <button class="btn btn-primary" disabled=${mode === 'open' ? !picked : mode === 'save' ? !name.trim() : false}>${mode === 'save' ? 'Save' : mode === 'folder' ? 'Choose' : 'Open'}</button>
      </form>`;
  }, { wide: true });
}
