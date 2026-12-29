// One tab: its scrollback, its input line and the keys that drive them.
import { createScreen, element } from './shell/screen.js';
import { Scope } from './shell/run.js';
import { parse, Incomplete, oneLine } from './shell/parse.js';
import { expandHistory } from './shell/history.js';
import { complete } from './shell/complete.js';
import { tilde, dirname, join, isInside } from './shell/paths.js';
import { stat, human } from './commands/util.js';
import { isTouch } from '/core/device.js';

let tabSeq = 0;

/** A path as a person would type it: relative to the folder when inside it, quoted when needed. */
export function shellPath(path, cwd) {
  let shown = path;
  if (path === cwd) shown = '.';
  else if (isInside(path, cwd)) shown = path.slice(cwd === '/' ? 1 : cwd.length + 1);
  if (shown.startsWith('-')) shown = `./${shown}`;
  return /^[\w./~%+,:=@-]+$/u.test(shown) && !shown.startsWith('~') ? shown : `'${shown.replace(/'/g, `'\\''`)}'`;
}

export function createTab({ app, cwd = '/', cwdId = 'root' }) {
  const { ctx, shell, history } = app;
  const id = ++tabSeq;

  const root = element('div', 'terminal-scroll');
  root.tabIndex = -1;
  const scrollback = element('div', 'terminal-screen');
  scrollback.setAttribute('role', 'log');
  scrollback.setAttribute('aria-label', 'Terminal output');
  const line = element('div', 'terminal-inputline');
  const prompt = element('label', 'terminal-prompt');
  const input = element('input', 'terminal-input');
  input.id = `terminal-${ctx.window.id}-${id}`;
  prompt.htmlFor = input.id;
  Object.assign(input, { type: 'text', spellcheck: false, autocomplete: 'off' });
  input.setAttribute('autocapitalize', 'off');
  input.setAttribute('autocorrect', 'off');
  input.setAttribute('aria-label', 'Command line');
  const choices = element('div', 'terminal-choices');
  line.append(prompt, input);
  root.append(scrollback, line, choices);
  const screen = createScreen(scrollback);

  const listed = {}; // the ids behind the numbers of "task list", "note list" and "remind list"
  const scope = new Scope({ cwd, cwdId, env: shell.env, aliases: shell.aliases, onCwd: () => { updatePrompt(); app.changed(); } });
  let queue = Promise.resolve();
  let generation = 0; // Ctrl+C moves on; older work is dropped
  let waiting = 0;
  let controller = null;
  let pending = ''; // an unfinished line (open quote or pipe)
  let position = null; // where Up/Down is in history
  let draft = '';
  let search = null; // Ctrl+R: { query, index, original }
  let stick = true; // follow new output
  let used = false;

  // ---------------------------------------------------------------- prompt and scrolling

  function promptNodes() {
    const node = element('span', 'terminal-prompt');
    if (pending) node.textContent = '>';
    else node.append(element('span', 'terminal-user', `${ctx.user.username}@understory`), ':', element('span', 'terminal-path', tilde(scope.cwd)), '$');
    return node;
  }
  function updatePrompt() {
    if (search) prompt.textContent = `(search '${search.query}')`;
    else prompt.replaceChildren(...promptNodes().childNodes);
  }

  const toBottom = () => { root.scrollTop = root.scrollHeight; };
  root.addEventListener('scroll', () => { stick = root.scrollHeight - root.scrollTop - root.clientHeight < 30; });
  const mutations = new MutationObserver(() => { if (stick) toBottom(); });
  mutations.observe(root, { childList: true, subtree: true, characterData: true });
  const resizes = new ResizeObserver(() => { if (stick) toBottom(); });
  resizes.observe(root);

  const busy = (on) => line.classList.toggle('busy', on);
  const mark = () => { root.dataset.pending = waiting; };
  mark();

  // ---------------------------------------------------------------- running lines

  /** The folder may have been renamed or removed here or in another app since the last line. */
  async function checkFolder(sink) {
    if (scope.cwd === '/') return;
    let info = await ctx.fs.statId(scope.cwdId).catch(() => null);
    if (info?.type !== 'dir') info = await stat(ctx, scope.cwd);
    if (info?.type === 'dir') {
      scope.cwd = info.path;
      scope.cwdId = info.id;
    } else {
      let path = scope.cwd;
      do {
        path = dirname(path);
        info = await stat(ctx, path);
      } while (path !== '/' && info?.type !== 'dir');
      sink.error(`sh: ${tilde(scope.cwd)} is gone; now in ${tilde(path)}`);
      scope.cwd = path;
      scope.cwdId = info?.id || 'root';
    }
  }

  async function process(text) {
    const mine = generation;
    const continued = !!pending;
    const head = promptNodes();
    let typed = text;
    let recalled = false;
    // In JavaScript and in "task add ... !high" the ! means something else.
    if (!continued && !/^\s*(js|task\s+(add|new))\s/.test(text)) {
      try {
        ({ line: typed, changed: recalled } = expandHistory(text, history.lines));
      } catch (e) {
        screen.block(head, text).error(`sh: ${e.message}`);
        scope.status = 1;
        return;
      }
    }
    const sink = screen.block(head, text);
    if (recalled) {
      sink.span(typed, 'terminal-muted');
      sink.write('\n');
    }
    const source = continued ? `${pending}\n${typed}` : typed;
    if (!source.trim()) return;
    let list;
    try {
      list = parse(source, scope.aliases);
    } catch (e) {
      pending = e instanceof Incomplete ? source : '';
      updatePrompt();
      if (pending) return;
      history.add(oneLine(source));
      sink.error(`sh: ${e.message}`);
      scope.status = 2;
      return;
    }
    pending = '';
    history.add(oneLine(source));
    busy(true);
    controller = new AbortController();
    const { signal } = controller;
    signal.addEventListener('abort', () => sink.close());
    try {
      await checkFolder(sink);
      const io = { out: sink, err: (message) => sink.error(message), stdin: null, signal, term };
      if (!signal.aborted) scope.status = await shell.execute(list, scope, io);
      if (!signal.aborted) await checkFolder(sink);
    } catch (e) {
      sink.error(`sh: ${e.message}`);
    } finally {
      if (mine === generation) {
        controller = null;
        busy(false);
      }
      updatePrompt();
      app.changed();
    }
  }

  /** Lines run one after another, so typing ahead works. */
  function submit(text) {
    const mine = generation;
    stick = true;
    used = true;
    waiting++;
    mark();
    queue = queue
      .then(() => (mine === generation ? process(text) : null))
      .catch((e) => console.error(e))
      .finally(() => {
        waiting--;
        mark();
      });
    toBottom();
    return queue;
  }

  /** Ctrl+C: stop what runs, forget what was typed ahead. */
  function interrupt() {
    const running = !!controller;
    const head = running ? null : promptNodes();
    generation++;
    queue = Promise.resolve();
    controller?.abort();
    controller = null;
    busy(false);
    const sink = screen.block(head, `${input.value}^C`);
    if (running) sink.write('^C\n');
    pending = '';
    input.value = '';
    position = null;
    scope.status = 130;
    stick = true;
    updatePrompt();
    toBottom();
  }

  const clear = () => {
    screen.clear();
    stick = true;
  };

  const term = { clear, close: () => app.closeTab(api), fontSize: (size) => app.fontSize(size), listed };

  // ---------------------------------------------------------------- keys

  function recall(step) {
    const lines = history.lines;
    if (position === null) {
      if (step > 0 || !lines.length) return;
      draft = input.value;
      position = lines.length;
    }
    position = Math.max(0, position + step);
    if (position >= lines.length) {
      position = null;
      input.value = draft;
    } else input.value = lines[position];
    input.setSelectionRange(input.value.length, input.value.length);
  }

  function findBack(from) {
    const lines = history.lines;
    for (let i = Math.min(from, lines.length - 1); i >= 0; i--) {
      if (lines[i].includes(search.query)) {
        search.index = i;
        input.value = lines[i];
        return;
      }
    }
  }
  function endSearch(keep) {
    if (!keep) input.value = search.original;
    search = null;
    updatePrompt();
  }
  /** Returns true when the key belonged to the search. */
  function searchKey(e) {
    const ctrl = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (['shift', 'control', 'alt', 'meta', 'capslock'].includes(key)) return true;
    if (ctrl && key === 'r') findBack(search.index - 1);
    else if (key === 'escape' || (ctrl && (key === 'g' || key === 'c'))) endSearch(false);
    else if (key === 'backspace') {
      search.query = search.query.slice(0, -1);
      findBack(history.lines.length - 1);
      updatePrompt();
    } else if (e.key.length === 1 && !ctrl) {
      search.query += e.key;
      findBack(search.index);
      updatePrompt();
    } else {
      endSearch(true); // Enter runs the match; other keys edit it
      return false;
    }
    e.preventDefault();
    return true;
  }

  async function completeAtCursor() {
    const text = input.value;
    const cursor = input.selectionStart;
    const result = await complete({ text, cursor, scope, ctx, commands: shell.commands });
    if (input.value !== text) return; // the person kept typing
    choices.textContent = '';
    if (result.insert !== undefined) {
      input.value = text.slice(0, result.start) + result.insert + text.slice(cursor);
      const at = result.start + result.insert.length;
      input.setSelectionRange(at, at);
    }
    if (result.choices) for (const choice of result.choices) choices.append(element('span', '', choice));
  }

  const hasSelection = () => input.selectionStart !== input.selectionEnd;

  /** Return: run what is on the line. */
  function send() {
    const text = input.value;
    input.value = '';
    position = null;
    choices.textContent = '';
    if (search) endSearch(true);
    submit(text);
  }

  // A finger can pick one of the offered completions.
  if (isTouch()) {
    input.setAttribute('enterkeyhint', 'send');
    choices.addEventListener('click', (e) => {
      const label = e.target.closest('span')?.textContent;
      if (!label) return;
      const head = input.value.slice(0, input.selectionStart);
      const quote = ['"', "'"].find((q) => head.split(q).length % 2 === 0);
      const cut = Math.max(head.lastIndexOf(quote || ' '), head.lastIndexOf('/')) + 1;
      const word = head.slice(0, cut) + (quote ? label : label.replace(/ /g, '\\ ')) + (label.endsWith('/') ? '' : `${quote || ''} `);
      input.value = word + input.value.slice(head.length);
      input.setSelectionRange(word.length, word.length);
      choices.textContent = '';
    });
  }

  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key !== 'Tab') choices.textContent = '';
    if (search && searchKey(e)) return;
    const ctrl = e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey;
    const key = e.key.toLowerCase();
    if (e.key === 'Enter' && !e.altKey && !e.ctrlKey && !e.metaKey) send();
    else if (e.key === 'ArrowUp' && !e.altKey && !e.ctrlKey) recall(-1);
    else if (e.key === 'ArrowDown' && !e.altKey && !e.ctrlKey) recall(1);
    else if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey) completeAtCursor();
    else if (e.key === 'PageUp' || e.key === 'PageDown') root.scrollBy({ top: (e.key === 'PageUp' ? -0.9 : 0.9) * root.clientHeight });
    else if (e.ctrlKey && !e.altKey && !e.shiftKey && key === 'c') { // Cmd+C on a Mac stays "copy"
      if (hasSelection()) return; // copy
      interrupt();
    } else if (ctrl && key === 'l') clear();
    else if (ctrl && key === 'd') {
      if (!input.value && !pending) app.closeTab(api);
    } else if (ctrl && key === 'u') {
      input.value = input.value.slice(input.selectionStart);
      input.setSelectionRange(0, 0);
    } else if (ctrl && key === 'a') input.setSelectionRange(0, 0);
    else if (ctrl && key === 'e') input.setSelectionRange(input.value.length, input.value.length);
    else if (ctrl && key === 'r') {
      search = { query: '', index: history.lines.length, original: input.value };
      updatePrompt();
    } else return;
    e.preventDefault();
  });

  // Pasting several lines runs them; the last one, without a newline, stays for editing.
  input.addEventListener('paste', (e) => {
    const text = (e.clipboardData?.getData('text') || '').replace(/\r\n?/g, '\n');
    if (!text.includes('\n')) return;
    e.preventDefault();
    const rows = (input.value.slice(0, input.selectionStart) + text + input.value.slice(input.selectionEnd)).split('\n');
    input.value = rows.pop();
    for (const row of rows) submit(row);
  });

  // ---------------------------------------------------------------- the mouse

  const focus = () => input.focus({ preventScroll: true });

  function activate(data) {
    // Tapping a link runs it without raising the on-screen keyboard.
    const focus = () => { if (!isTouch() || data.fill) input.focus({ preventScroll: true }); };
    if (data.run) submit(data.run);
    else if (data.fill) input.value = data.fill;
    else if (data.app) return void ctx.openApp(data.app, data.args ? JSON.parse(data.args) : undefined);
    else if (data.type === 'dir') submit(`cd ${shellPath(data.path, scope.cwd)} && ls`);
    else return void submit(`open ${shellPath(data.path, scope.cwd)}`); // the other app takes the focus
    focus();
  }

  function menu(event, data) {
    const { path, type } = data;
    const arg = shellPath(path, scope.cwd);
    ctx.contextMenu(event, [
      { label: 'Open', icon: type === 'dir' ? 'folder-open' : 'external-link', onClick: () => activate(data) },
      type === 'dir'
        ? { label: 'Open in Files', icon: 'folder', onClick: () => submit(`open ${arg}`) }
        : { label: 'Print here (cat)', icon: 'file-text', onClick: () => { submit(`cat ${arg}`); focus(); } },
      { label: 'Copy path', icon: 'copy', onClick: () => navigator.clipboard.writeText(path).then(() => ctx.toast('Path copied'), () => ctx.toast(path, { title: 'Path' })) },
      { label: 'Download', icon: 'download', onClick: () => { submit(`download ${arg}`); focus(); } },
      'separator',
      { label: 'Move to Trash', icon: 'trash-2', danger: true, onClick: () => { submit(`rm ${type === 'dir' ? '-r ' : ''}-v ${arg}`); focus(); } },
    ]);
  }

  scrollback.addEventListener('click', (e) => {
    const link = e.target.closest('.terminal-link');
    if (link && window.getSelection().isCollapsed) activate(link.dataset);
  });
  scrollback.addEventListener('contextmenu', (e) => {
    const link = e.target.closest('.terminal-link[data-path]');
    if (link) menu(e, { ...link.dataset });
  });
  // A click that selects nothing goes back to the input line.
  root.addEventListener('pointerup', (e) => {
    if (e.button === 0 && !e.target.closest('button, input') && window.getSelection().isCollapsed) focus();
  });

  /** Files dropped from the computer are uploaded here; files dragged from Files become their paths. */
  async function upload(files) {
    const sink = screen.block(null);
    stick = true;
    for (const file of files) {
      try {
        const dot = file.name.lastIndexOf('.');
        const [stem, ext] = dot > 0 ? [file.name.slice(0, dot), file.name.slice(dot)] : [file.name, ''];
        let path = join(scope.cwd, file.name);
        for (let n = 2; await stat(ctx, path); n++) path = join(scope.cwd, `${stem} (${n})${ext}`);
        const info = await ctx.fs.write(path, file, { overwrite: false });
        sink.write('Uploaded ');
        sink.link(info.name, { path: info.path, type: 'file' });
        sink.write(` (${human(info.size)})\n`);
      } catch (e) {
        sink.error(`upload: ${file.name}: ${e.message}`);
      }
    }
  }
  root.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  root.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const files = [...(e.dataTransfer?.files || [])];
    if (files.length) return void upload(files);
    const dropped = (e.dataTransfer?.getData('text/plain') || '').split('\n').filter(Boolean);
    if (!dropped.length) return;
    const words = dropped.every((w) => w.startsWith('/')) ? dropped.map((w) => shellPath(w, scope.cwd)) : dropped;
    const at = input.selectionStart;
    const before = input.value.slice(0, at);
    const insert = `${before && !before.endsWith(' ') ? ' ' : ''}${words.join(' ')} `;
    input.value = before + insert + input.value.slice(input.selectionEnd);
    focus();
    input.setSelectionRange(at + insert.length, at + insert.length);
  });

  updatePrompt();

  const api = {
    id,
    root,
    input,
    scope,
    submit,
    focus,
    interrupt,
    clear,
    send,
    recall,
    complete: completeAtCursor,
    title: () => (scope.cwd === '/' ? '~' : scope.cwd.split('/').pop()),
    isFresh: () => !used && !input.value,
    prefill(text) {
      input.value = text;
      input.setSelectionRange(text.length, text.length);
    },
    greet() {
      const sink = screen.block(null);
      sink.span('Understory shell. Type ', 'terminal-muted');
      sink.link('help', { run: 'help' }, 'terminal-command');
      sink.span(' to see what you can do.\n', 'terminal-muted');
    },
    scrollToEnd() {
      if (stick) toBottom();
    },
    destroy() {
      generation++;
      controller?.abort();
      mutations.disconnect();
      resizes.disconnect();
      root.remove();
    },
  };
  return api;
}
