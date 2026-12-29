// Programmer mode: the same value in hex, decimal, octal and binary, with bit operations and a clickable bit grid.
import { html, useState, useEffect, useRef, usePref, Segmented, cls } from '@os/ui';
import { evaluateInt, showInt, maskOf } from './bits.js';
import { BACKSPACE } from './glyphs.js';
import { isTouch } from '/core/device.js';

const BASES = [[16, 'HEX'], [10, 'DEC'], [8, 'OCT'], [2, 'BIN']];
const OPS = [
  ['AND', ' AND '], ['OR', ' OR '], ['XOR', ' XOR '], ['NOT', 'NOT '], ['<<', ' << '], ['>>', ' >> '],
  ['+', '+'], ['−', '-'], ['×', '*'], ['÷', '/'], ['mod', ' mod '], ['(', '('], [')', ')'],
];
const DIGIT_KEYS = ['C', 'D', 'E', 'F', '8', '9', 'A', 'B', '4', '5', '6', '7', '0', '1', '2', '3'];

export function Programmer({ ctx }) {
  const [base, setBase] = usePref(ctx, 'base', 10);
  const [word, setWord] = usePref(ctx, 'word', 32);
  const [signed, setSigned] = usePref(ctx, 'signed', true);
  const [expr, setExpr] = usePref(ctx, 'intDraft', '');
  const [error, setError] = useState('');
  const [fresh, setFresh] = usePref(ctx, 'intFresh', false); // the field holds a result: the next number replaces it
  const input = useRef();
  const lastGood = useRef(0n);
  const options = { base, word, signed };

  let value = lastGood.current & maskOf(word);
  let problem = '';
  if (!expr.trim()) value = 0n;
  else {
    try { value = evaluateInt(expr, options); } catch (e) { problem = e.message; }
  }
  lastGood.current = value;

  useEffect(() => { const t = setTimeout(() => input.current?.focus({ preventScroll: true }), 30); return () => clearTimeout(t); }, []);

  const set = (text, isFresh = false) => { setExpr(text); setFresh(isFresh); setError(''); };
  const insert = (text) => {
    const el = input.current;
    // After Equals a digit, NOT or a bracket starts a new sum; an operator carries on.
    const over = fresh && /^([0-9A-F]$|NOT|\()/.test(text);
    const a = over ? 0 : el.selectionStart ?? el.value.length;
    const b = over ? el.value.length : el.selectionEnd ?? a;
    const next = el.value.slice(0, a) + text + el.value.slice(b);
    set(next);
    requestAnimationFrame(() => { el.focus({ preventScroll: true }); el.setSelectionRange(a + text.length, a + text.length); });
  };
  const equals = () => {
    if (!expr.trim()) return;
    if (problem) return setError(problem);
    set(showInt(value, base, options), true);
  };
  // Changing how numbers are read keeps the value, not the letters on screen.
  const switchTo = (nextBase, nextWord = word, nextSigned = signed) => {
    if (expr.trim() && !problem) {
      const kept = value & maskOf(nextWord);
      set(showInt(kept, nextBase, { word: nextWord, signed: nextSigned }), fresh);
      lastGood.current = kept;
    }
    setBase(nextBase);
    setWord(nextWord);
    setSigned(nextSigned);
    input.current?.focus({ preventScroll: true });
  };
  const flip = (bit) => set(showInt(value ^ (1n << BigInt(bit)), base, options));

  return html`<div class="calc-prog">
    <div class="calc-bar">
      <${Segmented} value=${String(word)} onChange=${(v) => switchTo(base, Number(v))} options=${['8', '16', '32', '64'].map((w) => ({ value: w, label: w + '-bit' }))} />
      <${Segmented} value=${signed ? 's' : 'u'} onChange=${(v) => switchTo(base, word, v === 's')} options=${[{ value: 's', label: 'Signed' }, { value: 'u', label: 'Unsigned' }]} />
    </div>
    <input ref=${input} class="calc-input calc-input-prog" type="text" spellcheck="false" autocomplete="off" aria-label="Integer expression" placeholder="0" inputmode=${isTouch() ? 'none' : undefined}
      value=${expr} onInput=${(e) => set(e.target.value)} onPointerDown=${() => setFresh(false)} onKeyDown=${(e) => {
      if (e.key === 'Enter' || e.key === '=') { e.preventDefault(); equals(); }
      else if (e.key === 'Escape') { e.preventDefault(); set(''); }
      else if (fresh && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1 && !Number.isNaN(parseInt(e.key, base))) { e.preventDefault(); set(e.key); }
    }} />
    <output class=${cls('calc-preview', error && 'calc-error')} aria-live="polite">${error || (problem && expr.trim() ? '…' : '')}</output>
    <div class="calc-bases" role="radiogroup" aria-label="Number base">${BASES.map(([b, label]) => html`
      <button type="button" role="radio" aria-checked=${base === b} class=${cls('calc-base', base === b && 'active')} title=${`Type in ${label}`} onClick=${() => switchTo(b)}>
        <strong>${label}</strong><span class="mono" data-base=${label}>${showInt(value, b, { word, signed, group: true })}</span></button>`)}</div>
    <div class="calc-prog-keys">
      <div class="calc-keys calc-keys-ops">${OPS.map(([label, text]) => html`
        <button type="button" class="calc-key calc-key-op" onMouseDown=${(e) => e.preventDefault()} onClick=${() => insert(text)}>${label}</button>`)}
        <button type="button" class="calc-key calc-key-op" aria-label="Backspace" title="Backspace" onMouseDown=${(e) => e.preventDefault()} onClick=${() => { set(expr.slice(0, -1)); input.current.focus(); }}>${BACKSPACE}</button>
        <button type="button" class="calc-key calc-key-op" aria-label="Clear" title="Clear" onMouseDown=${(e) => e.preventDefault()} onClick=${() => set('')}>CLR</button>
        <button type="button" class="calc-key calc-key-eq" aria-label="Equals" onMouseDown=${(e) => e.preventDefault()} onClick=${equals}>=</button>
      </div>
      <div class="calc-keys calc-keys-digits">${DIGIT_KEYS.map((d) => html`
        <button type="button" class="calc-key" disabled=${parseInt(d, 16) >= base} onMouseDown=${(e) => e.preventDefault()} onClick=${() => insert(d)}>${d}</button>`)}</div>
    </div>
    <div class="calc-bits" aria-label="Bits">
      ${Array.from({ length: Math.ceil(word / 16) }, (_, r) => Math.ceil(word / 16) - 1 - r).map((row) => html`
        <div class="calc-bitrow">${Array.from({ length: Math.min(4, word / 4) }, (_, n) => Math.min(4, word / 4) - 1 - n).map((nibble) => {
          const low = row * 16 + nibble * 4;
          return html`<div class="calc-nibble"><div>${[3, 2, 1, 0].map((k) => {
            const bit = low + k;
            const on = (value >> BigInt(bit)) & 1n;
            return html`<button type="button" class=${cls('calc-bit', on && 'on')} aria-label=${`Bit ${bit}`} aria-pressed=${!!on} title=${`Bit ${bit}`}
              onMouseDown=${(e) => e.preventDefault()} onClick=${() => flip(bit)}>${on ? '1' : '0'}</button>`;
          })}</div><small>${low}</small></div>`;
        })}</div>`)}
    </div>
  </div>`;
}
