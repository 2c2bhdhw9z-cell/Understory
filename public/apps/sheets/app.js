// Sheets: a spreadsheet on the user's files. Workbooks are .sheet (JSON) files; .csv files open and save too.
import {
  html, render, useState, useEffect, useLayoutEffect, useRef, useAutosave, Button, IconButton, Icon, cls, downloadBlob, fmt,
} from '@os/ui';
import { createController } from './controller.js';
import { Grid, offsets, HEAD_W } from './grid.js';
import { CHART_TYPES } from './charts.js';
import { FORMATS, ROW_H, stats, rect, rectName, sheetRows, toDelimited, newBook, newSheet, writeRows, parseDelimited, detectSeparator, serialize } from './model.js';
import { parseName, general, FUNCTION_NAMES } from './formula.js';
import { isTouch, isPhone } from '/core/device.js';

const TEXT_COLORS = [['Default', ''], ['Red', '#e0584f'], ['Orange', '#d9822b'], ['Green', '#3d9a50'], ['Teal', '#2f9c95'], ['Blue', '#3f86cf'], ['Purple', '#8e6fd0'], ['Pink', '#d0608f'], ['Grey', '#85927f']];
const FILL_COLORS = [['No fill', ''], ['Yellow', '#fdedab'], ['Green', '#cfe6c4'], ['Blue', '#cfe3f5'], ['Pink', '#f6d3e0'], ['Orange', '#fbdcbc'], ['Purple', '#e2d8f4'], ['Grey', '#e3e6df'], ['Red', '#f6c6c1']];
const ALIGN = { left: 'M3 6h18M3 12h11M3 18h15', center: 'M3 6h18M6.5 12h11M4.500 18h15', right: 'M3 6h18M10 12h11M6 18h15' };
const keepFocus = (e) => { if (!e.target.closest('input, select, textarea')) e.preventDefault(); };
const isField = (el) => el?.matches?.('input, select, textarea:not(.sheets-editor)');

const AlignButton = ({ side, active, onClick }) => html`<button type="button" class=${cls('iconbtn', active && 'active')} title=${'Align ' + side} aria-label=${'Align ' + side} aria-pressed=${active} onClick=${onClick}>
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d=${ALIGN[side]} /></svg></button>`;

function ToolbarRow({ ctx, ctl, saver, actions }) {
  const { S } = ctl;
  const custom = useRef();
  const customKey = useRef('fg');
  const style = ctl.styleAt(S.sel.r, S.sel.c);
  const menuAt = (e, items) => {
    const r = e.currentTarget.getBoundingClientRect();
    ctx.contextMenu({ x: r.left, y: r.bottom + 4 }, items);
  };
  const colors = (key, list) => (e) => menuAt(e, [
    ...list.map(([label, value]) => ({ label, color: value || 'transparent', onClick: () => ctl.setStyle({ [key]: value }) })),
    'separator', { label: 'Custom colour…', icon: 'type', onClick: () => { customKey.current = key; custom.current.value = style[key] || '#3d9a50'; custom.current.click(); } },
  ]);
  const swatch = (color) => html`<span class="sheets-swatch" style=${{ background: color || 'transparent' }}></span>`;

  return html`<div class="toolbar sheets-toolbar" onMouseDown=${keepFocus}>
    <${Button} small icon="file-text" onClick=${(e) => menuAt(e, actions.fileMenu())}>File<//>
    <div class="sep"></div>
    <${IconButton} icon="undo-2" title="Undo (Ctrl+Z)" disabled=${!S.undo.length} onClick=${() => { ctl.undo(); ctl.focusGrid(); }} />
    <${IconButton} icon="redo-2" title="Redo (Ctrl+Y)" disabled=${!S.redo.length} onClick=${() => { ctl.redo(); ctl.focusGrid(); }} />
    <div class="sep"></div>
    <${IconButton} icon="bold" title="Bold (Ctrl+B)" active=${!!style.b} onClick=${() => ctl.toggle('b')} />
    <${IconButton} icon="italic" title="Italic (Ctrl+I)" active=${!!style.i} onClick=${() => ctl.toggle('i')} />
    ${['left', 'center', 'right'].map((side) => html`<${AlignButton} side=${side} active=${style.al === side} onClick=${() => ctl.setStyle({ al: style.al === side ? '' : side })} />`)}
    <button type="button" class="iconbtn sheets-color" title="Text colour" aria-label="Text colour" onClick=${colors('fg', TEXT_COLORS)}><${Icon} name="type" size=${15} />${swatch(style.fg || 'var(--text)')}</button>
    <button type="button" class="iconbtn sheets-color" title="Fill colour" aria-label="Fill colour" onClick=${colors('bg', FILL_COLORS)}><${Icon} name="paint-bucket" size=${15} />${swatch(style.bg)}</button>
    <div class="sep"></div>
    <select class="input sheets-format" aria-label="Number format" value=${style.fmt || ''} onChange=${(e) => ctl.setStyle({ fmt: e.target.value })}>
      ${FORMATS.map(([value, label]) => html`<option value=${value}>${label}</option>`)}
    </select>
    <button type="button" class="iconbtn sheets-dec" title="Fewer decimal places" aria-label="Fewer decimal places" onClick=${() => ctl.decimals(-1)}>.0−</button>
    <button type="button" class="iconbtn sheets-dec" title="More decimal places" aria-label="More decimal places" onClick=${() => ctl.decimals(1)}>.0+</button>
    <div class="sep"></div>
    <${IconButton} icon="sort-asc" title="Sort A to Z by this column" onClick=${() => ctl.sort(false)} />
    <${IconButton} icon="arrow-up-down" title="Sort Z to A by this column" onClick=${() => ctl.sort(true)} />
    <${Button} small variant="ghost" icon="plus" title="Insert or delete rows and columns" aria-label="Rows & columns" onClick=${(e) => menuAt(e, actions.linesMenu())}><span class="sheets-label">Rows & columns</span><//>
    <${Button} small variant="ghost" icon="bar-chart-3" title="Chart the selected cells" onClick=${(e) => menuAt(e, CHART_TYPES.map(([type, label, icon]) => ({ label, icon, onClick: () => ctl.addChart(type, actions.placeChart) })))} aria-label="Chart"><span class="sheets-label">Chart</span><//>
    <${IconButton} icon="search" title="Find and replace (Ctrl+F)" active=${!!S.find} onClick=${() => (S.find ? ctl.closeFind() : ctl.openFind())} />
    <div class="spacer"></div>
    <span class="muted small sheets-saved" role="status">${S.file?.trashed ? 'Not saved' : saver.status === 'saved' ? 'Saved' : saver.status === 'error' ? 'Not saved' : 'Saving…'}</span>
    <input type="color" ref=${custom} class="sheets-hidden" aria-label="Custom colour" aria-hidden="true" tabindex="-1" onChange=${(e) => ctl.setStyle({ [customKey.current]: e.target.value })} />
  </div>`;
}

function FormulaBar({ ctl }) {
  const { S } = ctl;
  const [jump, setJump] = useState(null);
  const here = rect(S.sel);
  const name = S.sel.r === S.sel.r2 && S.sel.c === S.sel.c2 ? rectName(here) : rectName(here);
  const value = S.edit ? S.edit.draft : ctl.rawAt(S.sel.r, S.sel.c);
  const go = () => {
    const text = (jump || '').trim();
    const bang = text.lastIndexOf('!');
    const wanted = bang > 0 ? text.slice(0, bang).replace(/^'|'$/g, '').toLowerCase() : null;
    const [a, b] = text.slice(bang + 1).split(':').map(parseName);
    const sheet = wanted && S.book.sheets.find((s) => s.name.toLowerCase() === wanted);
    if (!a || (wanted && !sheet) || (text.includes(':') && !b)) return false;
    if (sheet) ctl.goSheet(sheet.id);
    ctl.commit();
    ctl.select(a.r, a.c);
    if (b) ctl.select(b.r, b.c, true);
    setTimeout(ctl.focusGrid, 10);
    return true;
  };
  return html`<div class="sheets-bar">
    <input class="input sheets-name" aria-label="Name box" title="Type a cell like B12 and press Enter to go there" value=${jump ?? name}
      onFocus=${(e) => { ctl.commit(); setJump(name); setTimeout(() => e.target.select()); }} onBlur=${() => setJump(null)}
      onInput=${(e) => setJump(e.target.value)}
      onKeyDown=${(e) => {
        if (e.key === 'Enter') { e.preventDefault(); if (go()) setJump(null); else e.target.select(); }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setJump(null); ctl.focusGrid(); }
      }} />
    <span class="sheets-fx" aria-hidden="true">fx</span>
    <input class="input sheets-formula" aria-label="Formula bar" spellcheck="false" autocomplete="off" list="sheets-fns" value=${value}
      onFocus=${(e) => { if (!S.edit) ctl.startEdit('bar', undefined, false); S.edit.input = e.target; S.edit.mode = 'bar'; }}
      onInput=${(e) => ctl.type(e.target.value, e.target)}
      onPointerUp=${(e) => { if (S.edit) { S.edit.input = e.target; S.edit.point = null; } }}
      onKeyDown=${ctl.keydown} />
    ${S.edit && html`<span class="sheets-barbtns" onMouseDown=${(e) => e.preventDefault()}>
      <${IconButton} icon="check" title="Enter" onClick=${() => { ctl.commit(); ctl.focusGrid(); }} />
      <${IconButton} icon="x" title="Cancel (Esc)" onClick=${() => { ctl.cancel(); ctl.focusGrid(); }} />
    </span>`}
  </div>`;
}

/** While a function name is being typed, offer the ones that start that way. */
function Suggest({ ctl }) {
  const { S } = ctl;
  const e = S.edit;
  if (!e || e.draft[0] !== '=') return null;
  const caret = e.input?.selectionStart ?? e.draft.length;
  const word = /[=(,+\-*/^&<>\s]([A-Za-z]{2,12})$/.exec(e.draft.slice(0, caret))?.[1];
  if (!word) return null;
  const list = FUNCTION_NAMES.filter((n) => n.startsWith(word.toUpperCase()) && n !== 'CONCATENATE').slice(0, 6);
  if (!list.length || (list.length === 1 && list[0] === word.toUpperCase())) return null;
  const use = (name) => {
    const head = e.draft.slice(0, caret - word.length) + name + '(';
    e.draft = head + e.draft.slice(caret);
    e.point = null;
    ctl.dom.wantCaret = { el: e.input, at: head.length };
    ctl.redraw();
  };
  // Just under whatever is being typed in, kept inside the grid.
  const field = e.input?.getBoundingClientRect();
  const main = ctl.dom.scroll?.parentElement.getBoundingClientRect();
  const spot = field && main ? { left: Math.max(6, Math.min(field.left - main.left, main.width - 270)) + 'px', top: Math.max(4, Math.min(field.bottom - main.top + 4, main.height - 70)) + 'px' } : {};
  return html`<div class="sheets-suggest" role="listbox" aria-label="Functions" style=${spot} onMouseDown=${(ev) => ev.preventDefault()}>
    ${list.map((name) => html`<button type="button" role="option" class="btn btn-small" onClick=${() => use(name)}>${name}</button>`)}</div>`;
}

function FindBar({ ctl }) {
  const { S } = ctl;
  const input = useRef();
  useLayoutEffect(() => { if (S.find.focus) { S.find.focus = false; input.current.focus(); input.current.select(); } });
  const list = ctl.matches();
  const at = list.findIndex((m) => m.sheet === S.book.active && m.r === S.sel.r && m.c === S.sel.c);
  const escape = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); ctl.closeFind(); } };
  return html`<div class="sheets-findbar" onKeyDown=${escape}>
    <div class="row">
      <input class="input grow" ref=${input} aria-label="Find" placeholder="Find in all sheets" value=${S.find.q}
        onInput=${(e) => { S.find.q = e.target.value; ctl.goMatch(1, true); }}
        onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); ctl.goMatch(e.shiftKey ? -1 : 1); } }} />
      <span class="muted small sheets-count">${!S.find.q ? '' : !list.length ? 'No matches' : at >= 0 ? `${at + 1} of ${list.length}` : `${list.length} found`}</span>
      <${IconButton} icon="chevron-up" title="Previous match" onClick=${() => ctl.goMatch(-1)} />
      <${IconButton} icon="chevron-down" title="Next match" onClick=${() => ctl.goMatch(1)} />
      <${IconButton} icon="x" title="Close find" onClick=${ctl.closeFind} />
    </div>
    <div class="row">
      <input class="input grow" aria-label="Replace with" placeholder="Replace with" value=${S.find.with} onInput=${(e) => { S.find.with = e.target.value; ctl.redraw(); }}
        onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); ctl.replace(false); } }} />
      <${Button} small disabled=${at < 0} onClick=${() => { ctl.replace(false); if (!ctl.matches().length) ctl.focusGrid(); }}>Replace<//>
      <${Button} small disabled=${!list.length} onClick=${() => { ctl.replace(true); ctl.focusGrid(); }}>Replace all<//>
    </div>
  </div>`;
}

function Footer({ ctx, ctl }) {
  const { S } = ctl;
  const sheet = ctl.sheet();
  const a = rect(S.sel);
  const many = a.r1 !== a.r2 || a.c1 !== a.c2;
  const sum = many ? stats(ctl.values(), sheet, a) : null;
  const show = (n) => general(Math.round(n * 1e6) / 1e6);
  const tabMenu = (e, s) => ctx.contextMenu(e, [
    { label: 'Rename', icon: 'pencil', onClick: () => { S.renaming = s.id; ctl.redraw(); } },
    { label: 'Duplicate', icon: 'copy', onClick: () => ctl.duplicateSheet(s.id) },
    { label: 'Delete', icon: 'trash-2', danger: true, disabled: S.book.sheets.length < 2, onClick: () => ctl.deleteSheet(s.id) },
  ]);
  const finishRename = (s, value, keep) => {
    if (S.renaming !== s.id) return;
    S.renaming = null;
    if (value !== null && !ctl.renameSheet(s.id, value) && keep) S.renaming = s.id;
    ctl.redraw();
    if (!S.renaming) ctl.focusGrid();
  };
  return html`<div class="statusbar sheets-foot" onMouseDown=${keepFocus}>
    <div class="sheets-tabs" role="tablist">
      ${S.book.sheets.map((s) => (S.renaming === s.id
        ? html`<input key=${s.id} class="input sheets-rename" aria-label="Sheet name" defaultValue=${s.name} maxlength="40"
            ref=${(el) => { if (el && !el.dataset.ready) { el.dataset.ready = '1'; el.value = s.name; el.focus(); el.select(); } }}
            onKeyDown=${(e) => {
              if (e.key === 'Enter') { e.preventDefault(); finishRename(s, e.target.value, true); }
              if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finishRename(s, null); }
            }}
            onBlur=${(e) => finishRename(s, e.target.value)} />`
        : html`<button type="button" key=${s.id} role="tab" aria-selected=${s.id === sheet.id} class=${cls('sheets-tab', s.id === sheet.id && 'on')} title="Double-click to rename, right-click for more"
            onClick=${() => ctl.goSheet(s.id)} onDblClick=${() => { S.renaming = s.id; ctl.redraw(); }} onContextMenu=${(e) => { ctl.goSheet(s.id); tabMenu(e, s); }}>${s.name}</button>`))}
      <${IconButton} icon="plus" title="Add sheet" size=${15} onClick=${ctl.addSheet} />
    </div>
    <div class="sheets-stats" aria-label="Selection summary">
      ${sum ? html`${sum.nums > 0 && html`<span>Sum <b>${show(sum.sum)}</b></span><span>Average <b>${show(sum.avg)}</b></span>`}<span>Count <b>${sum.count}</b></span>` : html`<span>${isTouch() ? 'Drag a dot to select more cells' : 'Select several cells for sum, average and count'}</span>`}
    </div>
  </div>`;
}

function Start({ ctx, ctl, actions }) {
  const { S } = ctl;
  const [files, setFiles] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = () => ctx.fs.all().then((all) => {
      if (alive) setFiles(all.filter((f) => f.type !== 'dir' && /\.(sheet|csv)$/i.test(f.name)).sort((a, b) => b.modified - a.modified).slice(0, 30));
    }).catch((e) => ctx.toast(e.message));
    load();
    const off = ctx.fs.subscribe(load);
    return () => { alive = false; off(); };
  }, []);
  const card = (icon, title, hint, onClick) => html`<button type="button" class="card sheets-card" onClick=${onClick}><${Icon} name=${icon} size=${24} /><strong>${title}</strong><span class="muted small">${hint}</span></button>`;
  return html`<div class="sheets-start">
    ${S.error && html`<div class="sheets-banner" role="alert">${S.error}</div>`}
    <h2>Sheets</h2>
    <div class="sheets-cards">
      ${card('file-plus', 'Blank workbook', 'Start with an empty grid', () => ctl.create('blank'))}
      ${card('wallet', 'Budget', 'Planned against actual, with a chart', () => ctl.create('budget'))}
      ${card('graduation-cap', 'Gradebook', 'Averages, letter grades, a chart', () => ctl.create('gradebook'))}
      ${card('folder-open', 'Open…', 'A .sheet or .csv file', ctl.open)}
      ${card('upload', 'Import CSV', 'From this computer', actions.importFromComputer)}
    </div>
    ${files?.length > 0 && html`<h3>Your spreadsheets</h3>
      <div class="sheets-files">${files.map((f) => html`<button type="button" class="list-item" key=${f.id} onClick=${() => ctl.load(f.path)}>
        <${Icon} name=${/csv$/i.test(f.name) ? 'file-text' : 'table'} size=${16} /><span class="grow ellipsis">${f.name}</span>
        <span class="muted small ellipsis">${ctx.paths.dirname(f.path).slice(1).split('/').join(' / ') || 'Home'}</span><span class="muted small">${fmt.ago(f.modified)}</span></button>`)}</div>`}
  </div>`;
}

function Sheets({ ctx }) {
  const [, setTick] = useState(0);
  const ref = useRef();
  if (!ref.current) ref.current = createController(ctx, () => setTick((t) => t + 1));
  const ctl = ref.current;
  const { S, dom } = ctl;
  const upload = useRef();

  // A cell still being typed is entered before the autosave below flushes on close or reload.
  useEffect(() => {
    const finish = () => { ctl.commit(); };
    const off = ctx.onClose(finish);
    addEventListener('pagehide', finish);
    return () => { off(); removeEventListener('pagehide', finish); };
  }, []);
  const saver = useAutosave(ctx, async () => {}, 500);
  ctl.saver = saver;

  useEffect(() => {
    const opened = (args) => {
      if (!args?.path) return;
      // Asked for the file already on screen: keep the selection and undo history.
      if (S.file?.path === args.path && !S.file.trashed) ctl.focusGrid();
      else ctl.load(args.path);
    };
    opened(ctx.args);
    const offs = [ctx.onArgs(opened), ctx.fs.subscribe((ev) => ctl.fileChanged(ev))];
    ctx.shortcut('ctrl+s', () => { if (!S.book) return false; return ctl.save(); });
    ctx.shortcut('ctrl+f', () => { if (!S.book) return false; return ctl.openFind(); });
    ctx.shortcut('ctrl+z', (e) => { if (!S.book || isField(e.target)) return false; return ctl.undo(); });
    ctx.shortcut('ctrl+y', (e) => { if (!S.book || isField(e.target)) return false; return ctl.redo(); });
    // Coming back to the window puts the keyboard back in the grid.
    const back = (e) => { if (e.target === ctx.window.el) ctl.focusGrid(); };
    ctx.window.el.addEventListener('focusin', back);
    return () => { offs.forEach((off) => off()); ctx.window.el.removeEventListener('focusin', back); };
  }, []);

  const stem = () => S.file.name.replace(/\.(sheet|csv)$/i, '');
  const csvOfSheet = () => toDelimited(sheetRows(S.book, S.book.active, true), ',');

  const importText = async (name, text) => {
    if (S.book) return ctl.importRows(name, text);
    // Nothing open: the CSV becomes a new workbook.
    const base = name.replace(/\.[^.]*$/, '') || 'Imported';
    const blank = newBook([newSheet(base.replace(/[!:\[\]*?/\\]/g, ' ').slice(0, 30))]);
    const book = writeRows(blank, blank.sheets[0].id, parseDelimited(text, detectSeparator(text)));
    let path = `/Documents/${base}.sheet`;
    for (let i = 2; await ctx.fs.exists(path); i++) path = `/Documents/${base} ${i}.sheet`;
    await ctx.fs.write(path, serialize(book), { overwrite: false });
    return ctl.load(path);
  };

  const actions = {
    importFromComputer: () => upload.current.click(),
    placeChart: (range, count) => {
      const x = offsets(ctl.sheet());
      const seen = (dom.scroll?.scrollLeft || 0) + (dom.scroll?.clientWidth || 800) - HEAD_W;
      const beside = x[Math.min(range.c2 + 1, x.length - 1)] + 20;
      const at = beside + 420 <= seen ? { x: beside, y: range.r1 * ROW_H + 4 } : { x: x[range.c1] + 8, y: (range.r2 + 1) * ROW_H + 12 };
      // A phone has no room beside the data: put it under the range, as wide as the screen.
      if (isPhone()) return { x: (dom.scroll?.scrollLeft || 0) + 4 + count * 8, y: (range.r2 + 1) * ROW_H + 12 + count * 24, w: (dom.scroll?.clientWidth || 390) - HEAD_W - 12, h: 250 };
      return { x: at.x + count * 24, y: at.y + count * 24 };
    },
    linesMenu: () => {
      const a = rect(S.sel);
      const rows = a.r2 - a.r1 + 1;
      const cols = a.c2 - a.c1 + 1;
      const r = rows > 1 ? `${rows} rows` : 'row';
      const c = cols > 1 ? `${cols} columns` : 'column';
      return [
        { label: `Insert ${r} above`, onClick: () => ctl.lines('r', 'before') },
        { label: `Insert ${r} below`, onClick: () => ctl.lines('r', 'after') },
        { label: `Delete ${r}`, danger: true, onClick: () => ctl.lines('r', 'delete') },
        'separator',
        { label: `Insert ${c} left`, onClick: () => ctl.lines('c', 'before') },
        { label: `Insert ${c} right`, onClick: () => ctl.lines('c', 'after') },
        { label: `Delete ${c}`, danger: true, onClick: () => ctl.lines('c', 'delete') },
      ];
    },
    fileMenu: () => [
      { label: 'New blank workbook', icon: 'file-plus', onClick: () => ctl.create('blank') },
      { label: 'New budget', icon: 'wallet', onClick: () => ctl.create('budget') },
      { label: 'New gradebook', icon: 'graduation-cap', onClick: () => ctl.create('gradebook') },
      { label: 'Open…', icon: 'folder-open', onClick: ctl.open },
      { label: 'Save as…', icon: 'save', onClick: ctl.saveAs },
      'separator',
      { label: 'Import CSV from this computer…', icon: 'upload', onClick: actions.importFromComputer },
      { label: 'Import CSV from your files…', icon: 'folder-open', onClick: async () => {
        const path = await ctx.pickFile({ extensions: ['.csv', '.tsv', '.txt'] });
        if (path) importText(ctx.paths.basename(path), await ctx.fs.readText(path));
      } },
      { label: 'Download as CSV', icon: 'download', onClick: () => { ctl.commit(); downloadBlob(`${stem()}.csv`, csvOfSheet(), 'text/csv'); } },
      { label: 'Export CSV to your files…', icon: 'save', onClick: async () => {
        ctl.commit();
        const path = await ctx.saveFile({ defaultName: `${stem()}.csv`, extensions: ['.csv'], folder: ctx.paths.dirname(S.file.path) });
        if (!path) return;
        if (path === S.file.path) return ctx.toast('That is the file you are editing; it is already saved.');
        try { await ctx.fs.write(path, csvOfSheet()); ctx.toast(`Exported ${ctx.paths.basename(path)}`); } catch (e) { ctx.toast('Could not export: ' + e.message); }
      } },
      'separator',
      { label: 'Close workbook', icon: 'x', onClick: ctl.close },
    ],
  };

  const lossy = S.file?.csv && S.book && (S.book.sheets.length > 1 || S.book.sheets[0].charts.length || Object.values(S.book.sheets[0].cells).some((c) => c.s));

  return html`<div class="app sheets" onDragOver=${(e) => e.preventDefault()}>
    <input type="file" ref=${upload} class="sheets-hidden" aria-label="CSV file from this computer" aria-hidden="true" accept=".csv,.tsv,.txt,text/csv" tabindex="-1"
      onChange=${async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) await importText(f.name, await f.text()); }} />
    <datalist id="sheets-fns"></datalist>
    ${S.book ? html`
      <${ToolbarRow} ctx=${ctx} ctl=${ctl} saver=${saver} actions=${actions} />
      <${FormulaBar} ctl=${ctl} />
      ${S.file.trashed && html`<div class="sheets-banner" role="alert"><span class="grow">${S.file.name} is in the Trash, so changes are not being saved.</span>
        <${Button} small onClick=${ctl.recover}>Restore<//><${Button} small onClick=${ctl.saveAs}>Save as…<//></div>`}
      ${lossy && html`<div class="sheets-banner"><span class="grow">A .csv file keeps only the text of one sheet. Formatting, charts and extra tabs will not be saved.</span>
        <${Button} small onClick=${ctl.saveAs}>Save as .sheet<//></div>`}
      <div class="sheets-main">
        <${Grid} key=${S.file.id} ctx=${ctx} ctl=${ctl} />
        <${Suggest} ctl=${ctl} />
        ${S.find && html`<${FindBar} ctl=${ctl} />`}
      </div>
      <${Footer} ctx=${ctx} ctl=${ctl} />`
    : S.loading ? html`<div class="app-loading">Opening…</div>` : html`<${Start} ctx=${ctx} ctl=${ctl} actions=${actions} />`}
  </div>`;
}

export default function mount(el, ctx) {
  const ready = () => render(html`<${Sheets} ctx=${ctx} />`, el);
  if (document.getElementById('css-sheets')) ready();
  else {
    const link = Object.assign(document.createElement('link'), { id: 'css-sheets', rel: 'stylesheet', href: '/apps/sheets/style.css' });
    link.onload = link.onerror = ready;
    document.head.append(link);
  }
  return () => render(null, el);
}
