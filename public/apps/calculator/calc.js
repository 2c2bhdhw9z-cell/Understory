// Standard and scientific keypad around one editable expression, with history and memory.
import { html, useState, useEffect, useRef, usePref, Segmented, IconButton, Button, cls } from '@os/ui';
import { evaluate, format, grouped } from './engine.js';
import { BACKSPACE, SQRT, CBRT } from './glyphs.js';
import { isTouch, isPhone } from '/core/device.js';

// [label, text to insert | {do}, kind, accessible name]
const K = (label, v, kind, name) => ({ label, v: v ?? label, kind, name: name || label });
const fn = (label, text = label) => K(label, { fn: text }, 'fn');
const BASIC = [
  K('MC', { do: 'mc' }, 'mem', 'Memory clear'), K('MR', { do: 'mr' }, 'mem', 'Memory recall'), K('M+', { do: 'madd' }, 'mem', 'Memory add'), K('M−', { do: 'msub' }, 'mem', 'Memory subtract'), K('MS', { do: 'ms' }, 'mem', 'Memory store'),
  K('(', '(', 'op'), K(')', ')', 'op'), K('%', '%', 'op', 'Percent'), K('C', { do: 'clear' }, 'op', 'Clear'), K(BACKSPACE, { do: 'back' }, 'op', 'Backspace'),
  K('7'), K('8'), K('9'), K('÷', '÷', 'op', 'Divide'), K('x²', { post: '^2' }, 'op', 'Square'),
  K('4'), K('5'), K('6'), K('×', '×', 'op', 'Multiply'), K(SQRT, { fn: 'sqrt' }, 'op', 'Square root'),
  K('1'), K('2'), K('3'), K('−', '−', 'op', 'Minus'), K('1/x', { do: 'recip' }, 'op', 'Reciprocal'),
  K('±', { do: 'negate' }, 'op', 'Change sign'), K('0'), K('.', '.', undefined, 'Decimal point'), K('+', '+', 'op', 'Plus'), K('=', { do: 'equals' }, 'eq', 'Equals'),
];
const SCIENCE = [
  fn('sin'), fn('cos'), fn('tan'), K('π', 'π', 'fn', 'Pi'), K('e', 'e', 'fn', 'Euler’s number'),
  fn('asin'), fn('acos'), fn('atan'), K('xʸ', { post: '^' }, 'fn', 'Power'), K('n!', { post: '!' }, 'fn', 'Factorial'),
  fn('ln'), fn('log'), K('10ˣ', { fn: '10^' }, 'fn', 'Ten to the power'), K('eˣ', { fn: 'exp' }, 'fn', 'e to the power'), K(CBRT, { fn: 'cbrt' }, 'fn', 'Cube root'),
  fn('sinh'), fn('cosh'), fn('tanh'), fn('|x|', 'abs'), K('mod', ' mod ', 'fn'),
];

export function Calc({ ctx, width }) {
  const [mode, setMode] = usePref(ctx, 'mode', 'standard');
  const [deg, setDeg] = usePref(ctx, 'deg', true);
  const [history, setHistory] = usePref(ctx, 'history', []);
  const [memory, setMemory] = usePref(ctx, 'memory', null);
  const [ans, setAns] = usePref(ctx, 'ans', 0);
  const [expr, setExpr] = usePref(ctx, 'draft', '');
  const [fresh, setFresh] = usePref(ctx, 'fresh', false); // the field holds a result: a digit starts over, an operator carries on (kept with the draft)
  const [last, setLast] = useState('');
  const [error, setError] = useState('');
  const [drawer, setDrawer] = useState(false);
  const input = useRef();
  const walk = useRef({ i: -1, draft: '' }); // place in the history while the arrow keys walk it
  const live = useRef({});
  const narrow = isPhone() || width < (mode === 'scientific' ? 740 : 560); // a phone keeps history in a drawer

  let preview = null;
  try { if (expr.trim()) preview = evaluate(expr, { deg, ans }); } catch { /* unfinished */ }

  useEffect(() => { const t = setTimeout(() => input.current?.focus({ preventScroll: true }), 30); return () => clearTimeout(t); }, []);
  useEffect(() => {
    if (!drawer) return;
    const el = ctx.window.el;
    const close = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setDrawer(false); input.current?.focus({ preventScroll: true }); } };
    el.addEventListener('keydown', close, true);
    return () => el.removeEventListener('keydown', close, true);
  }, [drawer]);

  const change = (text, at = text.length, isFresh = false) => {
    // Field and caret are written at once: left to the next render, a change that alters nothing
    // (C on an empty field) would move the caret later, in the middle of typing.
    const el = input.current;
    if (el) {
      el.value = text;
      el.setSelectionRange(at, at);
      if (at >= text.length) el.scrollLeft = el.scrollWidth;
    }
    setExpr(text);
    setFresh(isFresh);
    setError('');
  };
  const insert = (text) => {
    const el = input.current;
    const now = el.value;
    if (fresh) {
      const operator = /^\s*([+\-−×÷*/^%!]|mod)/.test(text);
      const base = operator && /^[%!^]/.test(text) && now.startsWith('-') ? `(${now})` : now;
      return change(operator ? base + text : text);
    }
    const a = el.selectionStart ?? now.length;
    const b = el.selectionEnd ?? a;
    change(now.slice(0, a) + text + now.slice(b), a + text.length);
  };

  const equals = () => {
    const source = input.current.value.trim();
    if (!source) return;
    try {
      const value = evaluate(source, { deg, ans });
      const result = format(value);
      setLast(`${source} =`);
      walk.current.i = -1;
      change(result, result.length, true);
      setAns(value);
      if (source !== result) setHistory((h) => [{ expr: source, result, at: Date.now() }, ...h].slice(0, 100));
    } catch (e) {
      setError(e.message);
    }
  };

  const currentValue = () => {
    try { return evaluate(input.current.value, { deg, ans }); } catch (e) { setError(input.current.value.trim() ? e.message : 'Enter a number first'); return null; }
  };

  const ACTIONS = {
    equals,
    clear: () => { change(''); setLast(''); },
    back: () => {
      const el = input.current;
      const now = el.value;
      let a = el.selectionStart ?? now.length;
      const b = el.selectionEnd ?? a;
      if (a === b && a > 0) {
        const word = /(a?(sin|cos|tan)h?|ln|log|sqrt|cbrt|abs|exp|√)\($| mod $/.exec(now.slice(0, a));
        a -= word ? word[0].length : 1;
      }
      change(now.slice(0, a) + now.slice(b), a);
    },
    negate: () => {
      const now = input.current.value;
      const wrapped = /^-\((.*)\)$/.exec(now);
      const next = wrapped ? wrapped[1] : /^-[\d.]+$/.test(now) ? now.slice(1) : /^[\d.]+$/.test(now) ? '-' + now : now ? `-(${now})` : '-';
      change(next, next.length, fresh);
    },
    recip: () => { const now = input.current.value; if (now) change(`1/(${now})`); },
    mc: () => setMemory(null),
    mr: () => memory !== null && insert(memory < 0 ? `(${format(memory)})` : format(memory)),
    ms: () => { const v = currentValue(); if (v !== null) setMemory(v); },
    madd: () => { const v = currentValue(); if (v !== null) setMemory((m) => (m ?? 0) + v); },
    msub: () => { const v = currentValue(); if (v !== null) setMemory((m) => (m ?? 0) - v); },
  };

  const press = (key) => {
    const v = key.v;
    const before = input.current.value.slice(0, input.current.selectionStart ?? undefined);
    // "3" then the e key means 3×e; only typed text such as 3e2 is scientific notation.
    if (v === 'e' && !fresh && /[\d.]$/.test(before)) insert('×e');
    else if (typeof v === 'string') insert(v);
    else if (v.do) ACTIONS[v.do]();
    else if (v.post) insert(v.post);
    else {
      const now = input.current.value;
      const open = v.fn === '10^' ? '10^(' : `${v.fn}(`;
      if (fresh) change(`${open}${now})`, open.length + now.length + 1);
      else insert(open);
    }
    input.current.focus({ preventScroll: true });
  };

  const onKeyDown = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (fresh && /^(ArrowLeft|ArrowRight|Home|End)$/.test(e.key)) setFresh(false); // moving the caret means editing, not starting over
    if (e.key === 'Enter' || e.key === '=') { e.preventDefault(); equals(); }
    else if (e.key === 'Escape') { e.preventDefault(); ACTIONS.clear(); }
    else if (fresh && e.key.length === 1) { e.preventDefault(); insert(e.key); }
    else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && history.length) {
      // Up and down walk back through earlier sums, like a shell; what was being typed comes back at the bottom.
      e.preventDefault();
      const w = walk.current;
      const at = history[w.i]?.expr === expr ? w.i : -1;
      if (at < 0) {
        if (e.key === 'ArrowDown') return;
        w.draft = fresh ? '' : expr;
      }
      w.i = e.key === 'ArrowUp' ? Math.min(history.length - 1, at + 1) : at - 1;
      change(w.i >= 0 ? history[w.i].expr : w.draft);
    }
  };

  // Typing works even when the keypad or the history has the focus.
  live.current = { insert, equals, back: ACTIONS.back, clear: ACTIONS.clear };
  useEffect(() => {
    const el = ctx.window.el;
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select') || !input.current) return;
      const onButton = e.target.closest?.('button');
      if (/^[0-9a-z+\-*/^().%!π√]$/i.test(e.key)) live.current.insert(e.key);
      else if (e.key === '=' || (e.key === 'Enter' && !onButton)) live.current.equals();
      else if (e.key === 'Backspace') live.current.back();
      else if (e.key === 'Escape') live.current.clear();
      else return;
      e.preventDefault();
      input.current.focus({ preventScroll: true });
    };
    el.addEventListener('keydown', onKey);
    return () => el.removeEventListener('keydown', onKey);
  }, []);

  const clearHistory = () => {
    const old = history;
    setHistory([]);
    ctx.toast('History cleared', { action: 'Undo', onAction: () => setHistory(old) });
  };

  const copy = async () => {
    const text = format(preview);
    try { await navigator.clipboard.writeText(text); ctx.toast(`Copied ${text}`); } catch { ctx.toast('The browser would not allow copying.'); }
  };

  const reuse = (h) => { insert(h.result.startsWith('-') ? `(${h.result})` : h.result); setDrawer(false); input.current.focus(); };
  const editAgain = (h) => { change(h.expr); setDrawer(false); input.current.focus(); };
  const forget = (h) => {
    const old = history;
    setHistory(history.filter((x) => x !== h));
    ctx.toast('Removed from history', { action: 'Undo', onAction: () => setHistory(old) });
  };
  const historyMenu = (e, h) => ctx.contextMenu(e, [
    { label: 'Edit calculation', icon: 'pencil', onClick: () => editAgain(h) },
    { label: 'Insert result', icon: 'plus', onClick: () => reuse(h) },
    { label: 'Copy result', icon: 'copy', onClick: () => navigator.clipboard.writeText(h.result).catch(() => ctx.toast('The browser would not allow copying.')) },
    'separator', { label: 'Remove from history', icon: 'trash-2', danger: true, onClick: () => forget(h) },
  ]);

  const keypad = (keys, extra) => html`<div class=${cls('calc-keys', extra)}>${keys.map((k) => html`
    <button type="button" key=${k.name} class=${cls('calc-key', k.kind && 'calc-key-' + k.kind)} aria-label=${k.name} title=${k.name}
      disabled=${memory === null && (k.v.do === 'mr' || k.v.do === 'mc')}
      onMouseDown=${(e) => e.preventDefault()} onClick=${() => press(k)}>${k.label}</button>`)}</div>`;

  const historyPane = html`<aside class=${cls('calc-history', narrow && 'calc-history-over')} aria-label="History">
    <div class="calc-history-head"><strong>History</strong>
      ${history.length > 0 && html`<${Button} small variant="ghost" icon="trash-2" onClick=${clearHistory}>Clear history<//>`}
      ${narrow && html`<${IconButton} icon="x" title="Close history" onClick=${() => setDrawer(false)} />`}</div>
    ${!history.length && html`<div class="muted small calc-pad">Results you work out with = are kept here.</div>`}
    <ul>${history.map((h, i) => html`<li key=${h.at + ':' + i} onContextMenu=${(e) => historyMenu(e, h)}
      onKeyDown=${(e) => { if (e.key === 'Delete') { e.preventDefault(); forget(h); } }}>
      <button type="button" class="calc-history-expr" title="Edit this calculation again" onClick=${() => editAgain(h)}>${h.expr}</button>
      <button type="button" class="calc-history-result" title="Insert this result" onClick=${() => reuse(h)}>= ${grouped(h.result)}</button>
    </li>`)}</ul>
  </aside>`;

  return html`<div class="calc-calc">
    <div class="calc-sheet">
      <div class="calc-bar">
        <${Segmented} value=${mode} onChange=${setMode} options=${[{ value: 'standard', label: 'Standard' }, { value: 'scientific', label: 'Scientific' }]} />
        ${mode === 'scientific' && html`<${Segmented} value=${deg ? 'deg' : 'rad'} onChange=${(v) => setDeg(v === 'deg')} options=${[{ value: 'deg', label: 'DEG' }, { value: 'rad', label: 'RAD' }]} />`}
        <div class="spacer"></div>
        ${memory !== null && html`<span class="chip calc-mem" title="Value in memory">M = ${format(memory)}</span>`}
        ${narrow && html`<${IconButton} icon="history" title="History" active=${drawer} onClick=${() => setDrawer(!drawer)} />`}
      </div>
      <div class="calc-display">
        <div class="calc-last" title=${last}>${fresh ? last : ''}</div>
        <input ref=${input} class="calc-input" type="text" spellcheck="false" autocomplete="off" aria-label="Expression" placeholder="0" inputmode=${isTouch() ? 'none' : undefined}
          value=${expr} onInput=${(e) => { setExpr(e.target.value); setFresh(false); setError(''); }} onKeyDown=${onKeyDown}
          onPointerDown=${() => setFresh(false)} />
        <div class="calc-answer">${preview !== null && !error && html`<${IconButton} icon="copy" title="Copy result" size=${14} onMouseDown=${(e) => e.preventDefault()} onClick=${copy} />`}
        <output class=${cls('calc-preview grow', error && 'calc-error')} aria-live="polite">${error || (preview !== null && !fresh && format(preview) !== expr ? `= ${grouped(format(preview))}` : fresh && preview !== null && Math.abs(preview) >= 1000 ? grouped(expr) : '')}</output></div>
      </div>
      <div class=${cls('calc-pads', mode === 'scientific' && 'calc-pads-sci')}>
        ${mode === 'scientific' && keypad(SCIENCE, 'calc-keys-sci')}
        ${keypad(BASIC, 'calc-keys-basic')}
      </div>
    </div>
    ${(!narrow || drawer) && historyPane}
  </div>`;
}
