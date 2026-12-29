// Terminal: a shell for the user's own files. This file holds the window: tabs, text size and what is
// remembered. The shell itself is in shell/, the commands in commands/.
import { html, render, useState, useEffect, useRef, useLayoutEffect, IconButton, cls } from '@os/ui';
import { createShell } from './shell/run.js';
import { createHistory } from './shell/history.js';
import { createTab, shellPath } from './tab.js';
import { dirname, tilde } from './shell/paths.js';
import { stat } from './commands/util.js';
import { isTouch } from '/core/device.js';

const DEFAULT_ALIASES = { ll: 'ls -l', la: 'ls -a' };
const SIZE = { min: 10, max: 28, normal: 14 };
const clampSize = (n) => Math.min(SIZE.max, Math.max(SIZE.min, Math.round(Number(n) || SIZE.normal)));

function loadCss() {
  if (document.getElementById('css-terminal')) return;
  document.head.append(Object.assign(document.createElement('link'), { id: 'css-terminal', rel: 'stylesheet', href: '/apps/terminal/style.css' }));
}

async function createTerminal(ctx) {
  const history = await createHistory(ctx);
  const env = { ...ctx.prefs.get('env', {}) };
  const aliases = { ...ctx.prefs.get('aliases', DEFAULT_ALIASES) };
  let size = clampSize(ctx.prefs.get('fontSize', SIZE.normal));
  const tabs = [];
  const listeners = new Set();
  let active = null;
  let host = null;
  let restoring = true;

  // Everything remembered between visits, saved on the server.
  const snapshot = () => ({
    tabs: tabs.map((t) => ({ cwd: t.scope.cwd, cwdId: t.scope.cwdId })),
    active: Math.max(0, tabs.indexOf(active)),
    fontSize: size,
    env: { ...env },
    aliases: { ...aliases },
  });
  let unsaved = false;
  let timer = null;
  const save = () => {
    if (restoring) return;
    unsaved = true;
    for (const [key, value] of Object.entries(snapshot())) ctx.prefs.set(key, value);
    clearTimeout(timer);
    timer = setTimeout(() => { unsaved = false; }, 600); // the preferences have been sent by then
  };
  const flush = () => {
    if (unsaved) ctx.api.put(`/api/prefs/${ctx.appId}`, snapshot()).catch(() => {});
  };

  const changed = () => {
    if (active) ctx.setTitle(tilde(active.scope.cwd));
    save();
    for (const fn of listeners) fn();
  };

  const shell = createShell({ ctx, env, aliases, history: history.lines, persist: save, clearHistory: () => history.clear() });

  const term = {
    ctx,
    shell,
    history,
    tabs,
    changed,
    active: () => active,
    size: () => size,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    fontSize(next) {
      if (next !== undefined) {
        size = clampSize(next);
        changed();
        requestAnimationFrame(() => active?.scrollToEnd());
      }
      return size;
    },
    select(tab) {
      active = tab;
      for (const t of tabs) t.root.classList.toggle('active', t === tab);
      changed();
      tab.scrollToEnd();
      if (ctx.window.isFocused()) tab.focus();
    },
    newTab(where) {
      const from = where || (active ? { cwd: active.scope.cwd, cwdId: active.scope.cwdId } : {});
      const tab = createTab({ app: term, ...from });
      tabs.push(tab);
      host?.append(tab.root);
      tab.greet();
      term.select(tab);
      return tab;
    },
    closeTab(tab) {
      if (tabs.length === 1) return void ctx.window.close(); // its folder is remembered for next time
      const i = tabs.indexOf(tab);
      tabs.splice(i, 1);
      tab.destroy();
      if (active === tab) term.select(tabs[Math.min(i, tabs.length - 1)]);
      else changed();
    },
    attach(element) {
      host = element;
      for (const t of tabs) host.append(t.root);
      if (ctx.window.isFocused()) active.focus();
      active.scrollToEnd();
    },
    /** {path} from "open with", Files or search; {command} to put on the input line. */
    async handleArgs(args) {
      if (!args?.path && !args?.command) return;
      ctx.remember({}); // a reload must not do this again
      if (args.path) {
        const info = await stat(ctx, args.path);
        if (!info) return void ctx.toast(`${args.path} is no longer there.`);
        const folder = info.type === 'dir' ? info : await stat(ctx, dirname(info.path));
        let tab = active;
        if (tab.isFresh()) tab.scope.setCwd(folder);
        else tab = term.newTab({ cwd: folder.path, cwdId: folder.id });
        if (info.type === 'file') tab.prefill(`${info.name.endsWith('.sh') ? 'sh' : 'cat'} ${shellPath(info.path, folder.path)}`);
      }
      if (args.command) active.prefill(String(args.command));
      active.focus();
    },
    dispose() {
      flush();
      removeEventListener('pagehide', flush);
      for (const t of tabs) t.destroy();
      shell.dispose();
    },
  };

  const saved = ctx.prefs.get('tabs', []);
  for (const t of (saved.length ? saved : [{ cwd: '/', cwdId: 'root' }]).slice(0, 12)) term.newTab(t);
  term.select(tabs[ctx.prefs.get('active', 0)] || tabs[0]);
  restoring = false;
  changed();
  addEventListener('pagehide', flush);
  return term;
}

/** The keys a phone keyboard does not have. Pressing one leaves the keyboard as it was. */
function Keys({ term }) {
  const key = (label, name, act) => html`<button type="button" class="btn" aria-label=${name} onPointerDown=${(e) => e.preventDefault()} onClick=${() => act(term.active())}>${label}</button>`;
  return html`<div class="terminal-keys" role="toolbar" aria-label="Terminal keys">
    ${key('Tab', 'Tab: complete', (t) => t.complete())}
    ${key('↑', 'Earlier command', (t) => t.recall(-1))}
    ${key('↓', 'Later command', (t) => t.recall(1))}
    ${key('Ctrl+C', 'Ctrl+C: stop', (t) => t.interrupt())}
    <button type="button" class="btn btn-primary" aria-label="Run command" onPointerDown=${(e) => e.preventDefault()} onClick=${() => term.active().send()}>Send</button>
  </div>`;
}

function Terminal({ term }) {
  const [, setTick] = useState(0);
  const host = useRef();
  useEffect(() => term.subscribe(() => setTick((n) => n + 1)), []);
  useLayoutEffect(() => term.attach(host.current), []);
  const active = term.active();
  const back = (fn) => () => {
    fn();
    term.active().focus();
  };
  return html`<div class="app terminal" style=${`--terminal-size: ${term.size()}px`}>
    <div class="terminal-bar">
      <div class="terminal-tabs" role="tablist" aria-label="Tabs">
        ${term.tabs.map((t) => html`<div key=${t.id} class=${cls('terminal-tab', t === active && 'active')}>
          <button type="button" role="tab" aria-selected=${t === active} title=${tilde(t.scope.cwd)} onClick=${back(() => term.select(t))}>${t.title()}</button>
          ${term.tabs.length > 1 && html`<${IconButton} icon="x" title="Close tab" size=${12} onClick=${back(() => term.closeTab(t))} />`}
        </div>`)}
      </div>
      <${IconButton} icon="plus" title="New tab (Alt+T)" onClick=${back(() => term.newTab())} />
      <span class="spacer"></span>
      <button type="button" class="iconbtn terminal-size" title="Smaller text (Ctrl -)" aria-label="Smaller text" disabled=${term.size() <= SIZE.min} onClick=${back(() => term.fontSize(term.size() - 1))}>A−</button>
      <button type="button" class="iconbtn terminal-size" title="Larger text (Ctrl +)" aria-label="Larger text" disabled=${term.size() >= SIZE.max} onClick=${back(() => term.fontSize(term.size() + 1))}>A+</button>
      <${IconButton} icon="eraser" title="Clear screen (Ctrl+L)" onClick=${back(() => active.clear())} />
      <${IconButton} icon="help-circle" title="Help" onClick=${back(() => active.submit('help'))} />
    </div>
    <div class="terminal-body" ref=${host}></div>
    ${isTouch() && html`<${Keys} term=${term} />`}
  </div>`;
}

export default async function mount(el, ctx) {
  loadCss();
  const term = await createTerminal(ctx);
  render(html`<${Terminal} term=${term} />`, el);

  /** Keys that work anywhere in the window, and typing that finds its way back to the input line. */
  const onKey = (e) => {
    const tab = term.active();
    const ctrl = (e.ctrlKey || e.metaKey) && !e.altKey;
    const inField = e.target.matches('input, textarea');
    if (ctrl && (e.key === '=' || e.key === '+')) term.fontSize(term.size() + 1);
    else if (ctrl && e.key === '-') term.fontSize(term.size() - 1);
    else if (ctrl && e.key === '0') term.fontSize(SIZE.normal);
    else if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyT') term.newTab().focus();
    else if (inField || e.defaultPrevented) return;
    else if (ctrl && e.key.toLowerCase() === 'l') tab.clear();
    else if (e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'c' && window.getSelection().isCollapsed) tab.interrupt();
    else if ((ctrl && e.key.toLowerCase() === 'v') || (!ctrl && !e.altKey && e.key.length === 1 && !(e.key === ' ' && e.target.matches('button')))) {
      return void tab.focus(); // the key then lands in the input
    } else return;
    e.preventDefault();
  };
  // The shell focuses the window frame (title bar, dock): carry on to the input line.
  const onFocus = (e) => {
    if (e.target === ctx.window.el && window.getSelection().isCollapsed) term.active().focus();
  };
  ctx.window.el.addEventListener('keydown', onKey);
  ctx.window.el.addEventListener('focus', onFocus);

  // Back from the lock screen, the keyboard returns to the input line.
  ctx.on('unlocked', () => { if (ctx.window.isFocused()) term.active().focus(); });

  await term.handleArgs(ctx.args);
  ctx.onArgs((args) => term.handleArgs(args));

  return () => {
    ctx.window.el.removeEventListener('keydown', onKey);
    ctx.window.el.removeEventListener('focus', onFocus);
    term.dispose();
    render(null, el);
  };
}
