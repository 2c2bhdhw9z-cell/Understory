// The grid: only the cells in view are drawn. Selection, fill handle, resizing and the cell editor live here.
import { html, useState, useEffect, useRef, useLayoutEffect, cls } from '@os/ui';
import { cellName, colName } from './formula.js';
import { COL_W, ROW_H, display, rect, extent } from './model.js';
import { ChartCard } from './charts.js';
import { isTouch } from '/core/device.js';

export const HEAD_W = 46;
export const HEAD_H = 24;

let pen;
export function textWidth(text, bold) {
  pen = pen || document.createElement('canvas').getContext('2d');
  pen.font = `${bold ? '700 ' : ''}13px Figtree, system-ui, sans-serif`;
  return pen.measureText(text).width;
}

export function offsets(sheet, resizing) {
  const x = [0];
  for (let c = 0; c < sheet.ncols; c++) x.push(x[c] + (resizing?.c === c ? resizing.w : sheet.cols[c] || COL_W));
  return x;
}
const indexAt = (x, px) => {
  let lo = 0;
  let hi = x.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (x[mid] <= px) lo = mid; else hi = mid - 1;
  }
  return lo;
};
/** Dark or light text for a filled cell, so it stays readable in both themes. */
const inkOn = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 140 ? '#17241b' : '#f4f8f1';
};

export function Grid({ ctx, ctl }) {
  const { S, dom } = ctl;
  const sheet = ctl.sheet();
  const calc = ctl.values();
  const scroller = useRef();
  const layer = useRef();
  const [view, setView] = useState({ top: 0, left: 0, w: 900, h: 500 });
  const [resizing, setResizing] = useState(null);
  const [preview, setPreview] = useState(null);
  const byTouch = useRef(false);
  const touch = isTouch();
  const x = offsets(sheet, resizing);
  const width = x[sheet.ncols];
  const height = sheet.rows * ROW_H;
  const sel = rect(S.sel);
  const edit = S.edit && S.edit.sheet === sheet.id ? S.edit : null;

  const measure = () => {
    const el = scroller.current;
    if (el) setView({ top: el.scrollTop, left: el.scrollLeft, w: el.clientWidth, h: el.clientHeight });
  };
  useLayoutEffect(() => {
    dom.scroll = scroller.current;
    measure();
    // When the on-screen keyboard shrinks the grid, the cell being typed in stays in view.
    const watch = new ResizeObserver(() => { if (touch && S.edit) dom.reveal = true; measure(); });
    watch.observe(scroller.current);
    return () => watch.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (dom.wantCaret) {
      const { el, at } = dom.wantCaret;
      dom.wantCaret = null;
      if (el?.isConnected) { el.focus({ preventScroll: true }); el.setSelectionRange(at, at); }
    }
    if (dom.reveal) {
      dom.reveal = false;
      const el = scroller.current;
      const r = edit ? edit.r : S.sel.r2;
      const c = edit ? edit.c : S.sel.c2;
      const top = r * ROW_H;
      const h = el.clientHeight - HEAD_H;
      const w = el.clientWidth - HEAD_W;
      if (top < el.scrollTop) el.scrollTop = top;
      else if (top + ROW_H > el.scrollTop + h) el.scrollTop = top + ROW_H - h;
      if (x[c] < el.scrollLeft) el.scrollLeft = x[c];
      else if (x[c + 1] > el.scrollLeft + w) el.scrollLeft = Math.min(x[c], x[c + 1] - w);
      measure();
    }
  });

  // ---------------------------------------------------------------- pointer

  const cellAt = (e) => {
    const box = layer.current.getBoundingClientRect();
    const px = e.clientX - box.left;
    const py = e.clientY - box.top;
    return { r: Math.max(0, Math.min(sheet.rows - 1, Math.floor(py / ROW_H))), c: indexAt(x, Math.max(0, px)), px, py };
  };
  /** Follows the pointer until release, scrolling when it nears an edge. */
  const drag = (onMove, onEnd) => {
    let last = null;
    const move = (ev) => { last = ev; onMove(ev); };
    const timer = setInterval(() => {
      if (!last) return;
      const box = scroller.current.getBoundingClientRect();
      const dy = last.clientY > box.bottom - 18 ? 22 : last.clientY < box.top + HEAD_H + 4 ? -22 : 0;
      const dx = last.clientX > box.right - 18 ? 30 : last.clientX < box.left + HEAD_W + 4 ? -30 : 0;
      if (dx || dy) { scroller.current.scrollBy(dx, dy); onMove(last); }
    }, 60);
    const up = (ev) => {
      clearInterval(timer);
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      onEnd?.(ev);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  };

  const startFill = (e) => {
    e.preventDefault();
    e.stopPropagation();
    ctl.commit();
    const src = rect(S.sel);
    let dest = null;
    drag((ev) => {
      const p = cellAt(ev);
      const far = [
        [p.py - (src.r2 + 1) * ROW_H, { ...src, r2: p.r }, p.r > src.r2],
        [src.r1 * ROW_H - p.py, { ...src, r1: p.r }, p.r < src.r1],
        [p.px - x[src.c2 + 1], { ...src, c2: p.c }, p.c > src.c2],
        [x[src.c1] - p.px, { ...src, c1: p.c }, p.c < src.c1],
      ].filter((f) => f[2]).sort((a, b) => b[0] - a[0])[0];
      dest = far ? far[1] : null;
      setPreview(dest);
    }, () => {
      setPreview(null);
      if (dest) ctl.fillDrag(src, dest);
      ctl.focusGrid();
    });
  };
  /** Double-click the handle: fill down as far as the column beside it goes. */
  const fillToEnd = () => {
    const src = rect(S.sel);
    const full = (r, c) => c >= 0 && !!sheet.cells[cellName(r, c)]?.v;
    const beside = full(src.r2 + 1, src.c1 - 1) ? src.c1 - 1 : src.c2 + 1;
    let last = src.r2;
    while (full(last + 1, beside)) last++;
    if (last > src.r2) ctl.fillDrag(src, { ...src, r2: last });
  };

  const cellsDown = (e) => {
    byTouch.current = e.pointerType === 'touch';
    if (e.button !== 0 || e.target.closest('.sheets-chart')) return;
    // A finger on a cell may be starting a scroll, so it selects on the tap (below). While a formula
    // waits for a reference, holding on to the focus keeps the keyboard up.
    if (byTouch.current) { if (ctl.canPoint() && e.target !== dom.editor) e.preventDefault(); return undefined; }
    if (e.target.closest('.sheets-handle')) return startFill(e);
    if (e.target === dom.editor && S.edit) return undefined; // placing the caret
    const at = cellAt(e);
    if (S.edit && ctl.canPoint()) {
      e.preventDefault();
      ctl.pointAt(at.r, at.c, e.shiftKey);
      return drag((ev) => { const p = cellAt(ev); ctl.pointAt(p.r, p.c, true); });
    }
    e.preventDefault();
    ctl.commit();
    S.tabStart = null;
    ctl.select(at.r, at.c, e.shiftKey);
    dom.reveal = false;
    ctl.focusGrid();
    return drag((ev) => {
      const p = cellAt(ev);
      if (p.r !== S.sel.r2 || p.c !== S.sel.c2) ctl.selectArea(S.sel.r, S.sel.c, p.r, p.c);
    });
  };
  const tap = (e) => {
    if (!byTouch.current || e.target.closest('.sheets-chart, .sheets-grip') || (S.edit && e.target === dom.editor)) return;
    const at = cellAt(e);
    if (ctl.canPoint()) { ctl.pointAt(at.r, at.c); return; }
    // Tapping the selected cell again opens it, with the keyboard.
    if (!S.edit && !S.chart && S.sel.r === at.r && S.sel.c === at.c && S.sel.r2 === at.r && S.sel.c2 === at.c) {
      dom.editor.focus({ preventScroll: true });
      ctl.startEdit('edit');
      return;
    }
    ctl.commit();
    S.tabStart = null;
    ctl.select(at.r, at.c);
    dom.reveal = false;
    ctl.focusGrid();
  };
  /** The dots at the corners of a selection: drag one to stretch the range from the opposite corner. */
  const stretch = (r, c) => (e) => {
    e.preventDefault();
    e.stopPropagation();
    byTouch.current = true;
    ctl.commit();
    drag((ev) => { const p = cellAt(ev); ctl.selectArea(r, c, p.r, p.c); });
  };
  const stretchPoint = (e) => {
    e.preventDefault();
    e.stopPropagation();
    drag((ev) => { const p = cellAt(ev); ctl.pointAt(p.r, p.c, true); });
  };
  const doubleClick = (e) => {
    if (byTouch.current) return; // tap() handles a finger
    if (e.target.closest('.sheets-chart, .sheets-handle, .sheets-grip') || (S.edit && (e.target === dom.editor || S.edit.point))) return;
    const at = cellAt(e);
    ctl.commit();
    ctl.select(at.r, at.c);
    ctl.startEdit('edit');
  };

  const inside = (r, c) => r >= sel.r1 && r <= sel.r2 && c >= sel.c1 && c <= sel.c2;
  const clipItems = [
    { label: 'Cut', icon: 'scissors', hint: 'Ctrl+X', onClick: () => ctl.copy(true) },
    { label: 'Copy', icon: 'copy', hint: 'Ctrl+C', onClick: () => ctl.copy(false) },
    { label: 'Paste', icon: 'clipboard', hint: 'Ctrl+V', onClick: () => ctl.pasteFromMenu() },
  ];
  const rowItems = () => {
    const a = rect(S.sel);
    const n = a.r2 - a.r1 + 1;
    const many = n > 1 ? `${n} rows` : 'row';
    return [
      { label: `Insert ${many} above`, icon: 'plus', onClick: () => ctl.lines('r', 'before') },
      { label: `Insert ${many} below`, icon: 'plus', onClick: () => ctl.lines('r', 'after') },
      { label: `Delete ${many}`, icon: 'trash-2', danger: true, onClick: () => ctl.lines('r', 'delete') },
    ];
  };
  const colItems = () => {
    const a = rect(S.sel);
    const n = a.c2 - a.c1 + 1;
    const many = n > 1 ? `${n} columns` : 'column';
    return [
      { label: `Insert ${many} left`, icon: 'plus', onClick: () => ctl.lines('c', 'before') },
      { label: `Insert ${many} right`, icon: 'plus', onClick: () => ctl.lines('c', 'after') },
      { label: `Delete ${many}`, icon: 'trash-2', danger: true, onClick: () => ctl.lines('c', 'delete') },
    ];
  };
  const sortItems = () => [
    { label: 'Sort A to Z', icon: 'sort-asc', onClick: () => ctl.sort(false) },
    { label: 'Sort Z to A', icon: 'arrow-up-down', onClick: () => ctl.sort(true) },
  ];
  const clearItems = [
    { label: 'Clear contents', icon: 'eraser', hint: 'Delete', onClick: () => ctl.clearSelection('content') },
    { label: 'Clear formatting', onClick: () => ctl.clearSelection('format') },
  ];

  const cellMenu = (e) => {
    if (e.target.closest('.sheets-chart') || (S.edit && e.target === dom.editor)) return;
    e.preventDefault();
    const at = cellAt(e);
    if (!inside(at.r, at.c)) { ctl.commit(); ctl.select(at.r, at.c); dom.reveal = false; } else ctl.commit();
    const a = rect(S.sel);
    const fills = !touch ? [] : [
      ...(a.r2 > a.r1 ? [{ label: 'Fill down', icon: 'copy', onClick: ctl.fillDown }] : []),
      ...(a.c2 > a.c1 ? [{ label: 'Fill right', icon: 'copy', onClick: () => ctl.fillDrag({ ...a, c2: a.c1 }, a) }] : []),
    ];
    ctx.contextMenu(e, [...clipItems, ...fills, 'separator', ...rowItems(), ...colItems(), 'separator', ...sortItems(), 'separator', ...clearItems]);
  };

  const headerTap = (axis, i) => () => {
    if (!byTouch.current) return;
    ctl.commit();
    if (axis === 'c') ctl.selectArea(0, i, sheet.rows - 1, i);
    else ctl.selectArea(i, 0, i, sheet.ncols - 1);
    ctl.focusGrid();
  };
  const headerDown = (axis, i) => (e) => {
    byTouch.current = e.pointerType === 'touch';
    if (e.button !== 0 || byTouch.current) return;
    e.preventDefault();
    ctl.commit();
    S.tabStart = null;
    const from = e.shiftKey ? (axis === 'c' ? S.sel.c : S.sel.r) : i;
    const span = (to) => (axis === 'c' ? ctl.selectArea(0, from, sheet.rows - 1, to) : ctl.selectArea(from, 0, to, sheet.ncols - 1));
    span(i);
    ctl.focusGrid();
    drag((ev) => { const p = cellAt(ev); span(axis === 'c' ? p.c : p.r); });
  };
  const headerMenu = (axis, i) => (e) => {
    e.preventDefault();
    ctl.commit();
    const whole = axis === 'c' ? sel.r1 === 0 && sel.r2 >= sheet.rows - 1 && i >= sel.c1 && i <= sel.c2 : sel.c1 === 0 && sel.c2 >= sheet.ncols - 1 && i >= sel.r1 && i <= sel.r2;
    if (!whole) {
      if (axis === 'c') ctl.selectArea(0, i, sheet.rows - 1, i);
      else ctl.selectArea(i, 0, i, sheet.ncols - 1);
    }
    ctx.contextMenu(e, axis === 'c'
      ? [...colItems(), 'separator', ...sortItems(), { label: 'Fit width to contents', icon: 'columns-2', onClick: () => autofit(i) }, 'separator', ...clipItems, ...clearItems]
      : [...rowItems(), 'separator', ...clipItems, ...clearItems]);
  };

  const resizeDown = (c) => (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const start = x[c + 1] - x[c];
    const from = e.clientX;
    let w = start;
    drag((ev) => { w = Math.max(36, Math.min(640, start + ev.clientX - from)); setResizing({ c, w }); }, () => {
      setResizing(null);
      if (w !== start) ctl.setWidth(c, w);
      ctl.focusGrid();
    });
  };
  const autofit = (c) => {
    let w = 0;
    for (const { r } of calc.occupied({ sheet, r1: 0, r2: Math.max(0, extent(sheet).r), c1: c, c2: c })) {
      const cell = sheet.cells[cellName(r, c)];
      w = Math.max(w, textWidth(display(calc.value(sheet, r, c), cell.s, cell.v).text, cell.s?.b));
    }
    ctl.setWidth(c, w ? Math.max(48, Math.min(420, Math.ceil(w) + 16)) : COL_W);
  };

  // ---------------------------------------------------------------- what to draw

  const r0 = Math.max(0, Math.floor(view.top / ROW_H) - 3);
  const r1 = Math.min(sheet.rows - 1, Math.ceil((view.top + view.h) / ROW_H) + 3);
  const c0 = Math.max(0, indexAt(x, view.left) - 1);
  const c1 = Math.min(sheet.ncols - 1, indexAt(x, view.left + view.w) + 1);

  const found = new Set(ctl.matches().filter((m) => m.sheet === sheet.id).map((m) => cellName(m.r, m.c)));
  const cells = [];
  for (let r = r0; r <= r1; r++) {
    // Start far enough left that long text flowing into view is still drawn.
    let first = c0;
    for (let c = c0 - 1; c >= 0 && c >= c0 - 8; c--) if (sheet.cells[cellName(r, c)]?.v) { first = c; break; }
    for (let c = first; c <= c1; c++) {
      const name = cellName(r, c);
      const cell = sheet.cells[name];
      const s = cell?.s || {};
      let text = '';
      let kind = 'empty';
      if (cell?.v) ({ text, kind } = display(calc.value(sheet, r, c), s, cell.v));
      let w = x[c + 1] - x[c];
      let spill = false;
      if (kind === 'number' && textWidth(text, s.b) > w - 8) text = '#'.repeat(Math.max(1, Math.floor((w - 8) / 8)));
      if (kind === 'text' && (!s.al || s.al === 'left')) {
        const need = textWidth(text, s.b) + 12;
        for (let k = c + 1; need > w && k < sheet.ncols && !sheet.cells[cellName(r, k)]?.v; k++) { w = x[k + 1] - x[c]; spill = true; }
      }
      cells.push(html`<div key=${name} data-cell=${name} role="gridcell" aria-label=${name}
        class=${cls('sheets-cell', 'sheets-' + kind, spill && 'sheets-spill', found.has(name) && 'sheets-found')}
        title=${kind === 'error' ? ERRORS[text] : kind === 'number' && text[0] === '#' ? 'Widen the column to see this number' : undefined}
        style=${{ left: x[c] + 'px', top: r * ROW_H + 'px', width: w + 'px', textAlign: s.al, fontWeight: s.b ? 700 : undefined, fontStyle: s.i ? 'italic' : undefined,
          color: s.fg || (s.bg ? inkOn(s.bg) : undefined), backgroundColor: s.bg }}>${text}</div>`);
    }
  }

  const box = (a) => ({ left: x[a.c1] + 'px', top: a.r1 * ROW_H + 'px', width: x[Math.min(a.c2, sheet.ncols - 1) + 1] - x[a.c1] + 'px', height: (a.r2 - a.r1 + 1) * ROW_H + 'px' });
  const single = sel.r1 === sel.r2 && sel.c1 === sel.c2;
  const at = edit || S.sel;
  const style = ctl.styleAt(at.r, at.c);
  const draft = edit ? edit.draft : '';
  const lineCount = draft.split('\n').length;
  const editorWidth = edit ? Math.max(x[at.c + 1] - x[at.c], Math.min(Math.max(120, view.w - HEAD_W - 20), Math.max(...draft.split('\n').map((l) => textWidth(l, style.b))) + 24)) : x[at.c + 1] - x[at.c];
  const clip = S.clip && S.clip.sheetId === sheet.id ? S.clip.area : null;
  const point = edit?.point ? rect(edit.point) : null;

  const cols = [];
  for (let c = c0; c <= c1; c++) {
    cols.push(html`<div key=${c} class=${cls('sheets-colh', c >= sel.c1 && c <= sel.c2 && 'on')} role="columnheader" aria-label=${'Column ' + colName(c)}
      style=${{ left: HEAD_W + x[c] + 'px', width: x[c + 1] - x[c] + 'px' }} onPointerDown=${headerDown('c', c)} onClick=${headerTap('c', c)} onContextMenu=${headerMenu('c', c)}>
      ${colName(c)}<span class="sheets-resize" title="Drag to resize, double-click to fit" onPointerDown=${resizeDown(c)} onDblClick=${(e) => { e.stopPropagation(); autofit(c); }}></span></div>`);
  }
  const rows = [];
  for (let r = r0; r <= r1; r++) {
    rows.push(html`<div key=${r} class=${cls('sheets-rowh', r >= sel.r1 && r <= sel.r2 && 'on')} role="rowheader" aria-label=${'Row ' + (r + 1)}
      style=${{ top: r * ROW_H + 'px' }} onPointerDown=${headerDown('r', r)} onClick=${headerTap('r', r)} onContextMenu=${headerMenu('r', r)}>${r + 1}</div>`);
  }

  return html`<div class="sheets-scroll" ref=${scroller} onScroll=${measure}>
    <div class="sheets-canvas" style=${{ width: width + HEAD_W + 60 + 'px', height: height + HEAD_H + 'px' }}>
      <div class="sheets-head" style=${{ width: width + HEAD_W + 'px' }}>
        <button type="button" class="sheets-corner" title="Select all" aria-label="Select all" onMouseDown=${(e) => e.preventDefault()}
          onClick=${() => { ctl.commit(); ctl.selectArea(0, 0, sheet.rows - 1, sheet.ncols - 1); ctl.focusGrid(); }}></button>
        ${cols}
      </div>
      <div class="sheets-side" style=${{ height: height + 'px' }}>${rows}</div>
      <div class="sheets-cells" ref=${layer} role="grid" style=${{ width: width + 'px', height: height + 'px' }}
        onPointerDown=${cellsDown} onClick=${tap} onDblClick=${doubleClick} onContextMenu=${cellMenu}>
        ${cells}
        ${!single && html`<div class="sheets-range" style=${box(sel)}></div>`}
        <div class="sheets-active" style=${box({ r1: S.sel.r, c1: S.sel.c, r2: S.sel.r, c2: S.sel.c })}></div>
        ${clip && html`<div class="sheets-marquee" style=${box(clip)}></div>`}
        ${point && html`<div class="sheets-point" style=${box(point)}></div>`}
        ${preview && html`<div class="sheets-preview" style=${box(preview)}></div>`}
        ${touch && !edit && [[sel.c1, sel.r1, stretch(sel.r2, sel.c2), 'Stretch selection from the start'], [sel.c2 + 1, sel.r2 + 1, stretch(sel.r1, sel.c1), 'Stretch selection']].map(([cx, cy, down, label]) => html`
          <div class="sheets-grip" aria-label=${label} role="button" data-no-longpress style=${{ left: x[Math.min(cx, sheet.ncols)] + 'px', top: cy * ROW_H + 'px' }} onPointerDown=${down}></div>`)}
        ${touch && point && html`<div class="sheets-grip" aria-label="Stretch reference" role="button" data-no-longpress style=${{ left: x[Math.min(point.c2 + 1, sheet.ncols)] + 'px', top: (point.r2 + 1) * ROW_H + 'px' }} onPointerDown=${stretchPoint}></div>`}
        ${!edit && !touch && html`<div class="sheets-handle" title="Drag to fill" style=${{ left: x[Math.min(sel.c2, sheet.ncols - 1) + 1] - 5 + 'px', top: (sel.r2 + 1) * ROW_H - 5 + 'px' }} onDblClick=${(e) => { e.stopPropagation(); fillToEnd(); }}></div>`}
        <textarea class=${cls('sheets-editor', edit && 'on')} aria-label="Cell editor" spellcheck="false" autocomplete="off" wrap="off" rows="1"
          ref=${(el) => { dom.editor = el; }} value=${draft}
          style=${{ left: x[at.c] + 'px', top: at.r * ROW_H + 'px', width: editorWidth + 'px', height: (lineCount > 1 ? lineCount * 18 + 8 : ROW_H) + 'px', fontWeight: style.b ? 700 : 400, fontStyle: style.i ? 'italic' : 'normal' }}
          onInput=${(e) => ctl.type(e.target.value, e.target)}
          onKeyDown=${ctl.keydown}
          onPointerUp=${(e) => { if (edit) { edit.input = e.target; edit.point = null; edit.mode = 'edit'; } }}
          onCopy=${(e) => { if (!S.edit) ctl.copy(false, e); }}
          onCut=${(e) => { if (!S.edit) ctl.copy(true, e); }}
          onPaste=${(e) => { if (!S.edit) { e.preventDefault(); ctl.paste(e.clipboardData.getData('text/plain')); } }}></textarea>
        ${sheet.charts.map((chart) => html`<${ChartCard} key=${chart.id} ctx=${ctx} ctl=${ctl} chart=${chart} />`)}
      </div>
    </div>
  </div>`;
}

const ERRORS = {
  '#DIV/0!': 'Divided by zero (or nothing to average)',
  '#REF!': 'Refers to a cell that no longer exists',
  '#NAME?': 'Unknown function or name',
  '#CIRC!': 'The formula depends on itself',
  '#VALUE!': 'Text where a number was expected',
  '#N/A': 'Nothing matched',
  '#NUM!': 'The result is not a usable number',
  '#ERROR!': 'The formula could not be read',
};
