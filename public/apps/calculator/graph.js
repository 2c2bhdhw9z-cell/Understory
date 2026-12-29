// Function grapher: several y = f(x) curves on a canvas, drag to pan, wheel to zoom, hover to trace.
import { html, useState, useEffect, useRef, useMemo, usePref, IconButton, Button, Switch, cls } from '@os/ui';
import { compile, format } from './engine.js';
import { keyPoints } from './analyze.js';
import { isTouch } from '/core/device.js';

// Curve colours come from theme variables, so they stay readable in both themes.
const COLORS = ['--accent-line', '--info', '--warning', '--danger', '--text', '--muted'];
const HOME = { cx: 0, cy: 0, scale: 40 }; // centre of the view and pixels per unit
const MAX_FUNCTIONS = 6;

const step = (scale) => {
  const raw = 80 / scale;
  const pow = 10 ** Math.floor(Math.log10(raw));
  return (raw / pow < 2 ? 2 : raw / pow < 5 ? 5 : 10) * pow;
};
const tick = (v, s) => (Math.abs(v) < s / 1e6 ? '0' : Math.abs(v) >= 1e5 || Math.abs(v) < 1e-4 ? v.toExponential(1) : String(Number(v.toFixed(8))));

function parseAll(list) {
  return list.map((f) => {
    if (!f.expr.trim()) return { ...f };
    try {
      const fn = compile(f.expr.replace(/^\s*y\s*=/i, ''));
      return { ...f, fn: (x) => { try { return fn({ x }); } catch { return NaN; } } };
    } catch (e) {
      return { ...f, error: e.message };
    }
  });
}

export function Graph({ ctx }) {
  const [list, setList] = usePref(ctx, 'functions', [{ id: 1, expr: 'sin(x)', on: true, color: 0 }]);
  const [view, setView] = usePref(ctx, 'graphView', HOME);
  const [trace, setTrace] = useState(null); // x in graph units
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [theme, setTheme] = useState(0);
  const canvas = useRef();
  const box = useRef();
  const probe = useRef();
  const drag = useRef(null);
  const fingers = useRef(new Map()); // every pointer on the plot, so that two can pinch
  const moved = useRef(false);
  const curves = parseAll(list);
  const viewRef = useRef(view);
  viewRef.current = view;
  const [marking, setMarking] = usePref(ctx, 'keyPoints', false);
  const span = size.w / 2 / view.scale;
  const points = useMemo(() => (marking && size.w ? keyPoints(curves.map((f, i) => ({ ...f, name: `y${i + 1}` })).filter((f) => f.on && f.fn), view.cx - span, view.cx + span) : []),
    [marking, size.w, view.cx, view.scale, JSON.stringify(list)]);
  const short = (v) => format(Number(v.toPrecision(5)));

  const toPx = (x, y) => [size.w / 2 + (x - view.cx) * view.scale, size.h / 2 - (y - view.cy) * view.scale];
  const toX = (px, v = view) => v.cx + (px - size.w / 2) / v.scale;

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.floor(e.contentRect.width), h: Math.floor(e.contentRect.height) }));
    ro.observe(box.current);
    const off = ctx.on('settings:changed', () => requestAnimationFrame(() => setTheme((n) => n + 1)));
    return () => { ro.disconnect(); off(); };
  }, []);

  const color = (name) => {
    probe.current.style.color = `var(${name})`;
    return getComputedStyle(probe.current).color;
  };

  useEffect(() => {
    const el = canvas.current;
    const { w, h } = size;
    if (!el || !w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    el.width = w * dpr;
    el.height = h * dpr;
    const g = el.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const grid = color('--border');
    const axis = color('--text-2');
    const label = color('--muted');
    const s = step(view.scale);
    g.font = '11px ' + getComputedStyle(probe.current).getPropertyValue('--font-ui');
    g.lineWidth = 1;
    const [ox, oy] = toPx(0, 0);
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    // Counting in whole steps (not adding floats) keeps the loop finite however far one has panned.
    for (const horizontal of [false, true]) {
      const lo = horizontal ? view.cy - h / 2 / view.scale : view.cx - w / 2 / view.scale;
      const span = (horizontal ? h : w) / view.scale;
      const first = Math.ceil(lo / s);
      for (let i = 0; i <= Math.ceil(span / s); i++) {
        const v = (first + i) * s;
        const [px, py] = toPx(v, v);
        g.strokeStyle = grid;
        g.beginPath();
        if (horizontal) { g.moveTo(0, py); g.lineTo(w, py); } else { g.moveTo(px, 0); g.lineTo(px, h); }
        g.stroke();
        if (first + i === 0) continue;
        g.fillStyle = label;
        if (horizontal) { g.textAlign = 'right'; g.fillText(tick(v, s), clamp(ox - 4, 34, w - 4), py + 4); }
        else { g.textAlign = 'center'; g.fillText(tick(v, s), px, clamp(oy + 14, 12, h - 4)); }
      }
    }
    g.strokeStyle = axis;
    g.lineWidth = 1.4;
    g.beginPath();
    if (oy >= 0 && oy <= h) { g.moveTo(0, oy); g.lineTo(w, oy); }
    if (ox >= 0 && ox <= w) { g.moveTo(ox, 0); g.lineTo(ox, h); }
    g.stroke();

    for (const f of curves) {
      if (!f.on || !f.fn) continue;
      g.strokeStyle = color(COLORS[f.color % COLORS.length]);
      g.lineWidth = 2;
      g.beginPath();
      let prev = null;
      for (let px = 0; px <= w; px += 1) {
        const y = f.fn(toX(px));
        const py = h / 2 - (y - view.cy) * view.scale;
        if (!Number.isFinite(py)) { prev = null; continue; }
        // A leap across the whole view in one pixel is an asymptote, not a line.
        const leap = prev !== null && Math.abs(py - prev) > h && (py < 0 || py > h || prev < 0 || prev > h);
        const drawn = Math.max(-h, Math.min(2 * h, py));
        if (prev === null || leap) g.moveTo(px, drawn);
        else g.lineTo(px, drawn);
        prev = py;
      }
      g.stroke();
    }

    g.lineWidth = 2;
    g.strokeStyle = color('--text');
    for (const p of points) {
      const [px, py] = toPx(p.x, p.y);
      if (py < -5 || py > h + 5) continue;
      g.beginPath(); g.arc(px, py, 4, 0, Math.PI * 2); g.stroke();
    }

    if (trace !== null) {
      const [px] = toPx(trace, 0);
      g.strokeStyle = label;
      g.setLineDash([4, 4]);
      g.lineWidth = 1;
      g.beginPath(); g.moveTo(px, 0); g.lineTo(px, h); g.stroke();
      g.setLineDash([]);
      for (const f of curves) {
        if (!f.on || !f.fn) continue;
        const y = f.fn(trace);
        const [, py] = toPx(trace, y);
        if (!Number.isFinite(py) || py < -5 || py > h + 5) continue;
        g.fillStyle = color(COLORS[f.color % COLORS.length]);
        g.beginPath(); g.arc(px, py, 4.5, 0, Math.PI * 2); g.fill();
      }
    }
  });

  const zoomAt = (factor, px = size.w / 2, py = size.h / 2) => {
    const v = viewRef.current;
    const scale = Math.min(1e6, Math.max(1e-4, v.scale * factor));
    const x = v.cx + (px - size.w / 2) / v.scale;
    const y = v.cy - (py - size.h / 2) / v.scale;
    const next = { scale, cx: x - (px - size.w / 2) / scale, cy: y + (py - size.h / 2) / scale };
    viewRef.current = next;
    setView(next);
  };
  const pan = (dx, dy) => {
    const v = viewRef.current;
    const far = (n) => Math.max(-1e9, Math.min(1e9, n));
    const next = { ...v, cx: far(v.cx - dx / v.scale), cy: far(v.cy + dy / v.scale) };
    viewRef.current = next;
    setView(next);
  };

  useEffect(() => {
    const el = canvas.current;
    const wheel = (e) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(Math.exp(-Math.max(-100, Math.min(100, e.deltaY)) * 0.002), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [size.w, size.h]);

  const at = (e) => { const r = canvas.current.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const down = (e) => {
    fingers.current.set(e.pointerId, [e.clientX, e.clientY]);
    moved.current = fingers.current.size > 1;
    drag.current = [e.clientX, e.clientY]; e.target.setPointerCapture(e.pointerId); e.target.focus({ preventScroll: true });
  };
  const pinch = (e) => {
    const [a, b] = [...fingers.current.values()];
    fingers.current.set(e.pointerId, [e.clientX, e.clientY]);
    const [c, d] = [...fingers.current.values()];
    const [mx, my] = [(c[0] + d[0]) / 2, (c[1] + d[1]) / 2];
    pan(mx - (a[0] + b[0]) / 2, my - (a[1] + b[1]) / 2);
    const r = canvas.current.getBoundingClientRect();
    zoomAt((Math.hypot(c[0] - d[0], c[1] - d[1]) || 1) / (Math.hypot(a[0] - b[0], a[1] - b[1]) || 1), mx - r.left, my - r.top);
  };
  const traceAt = (e) => {
    // The trace clings to a marked point when the pointer comes near it.
    const x = toX(at(e)[0], viewRef.current);
    const near = points.find((p) => Math.abs(p.x - x) * viewRef.current.scale < (e.pointerType === 'touch' ? 14 : 6));
    setTrace(near ? near.x : x);
  };
  const move = (e) => {
    if (fingers.current.size === 2 && fingers.current.has(e.pointerId)) return pinch(e);
    if (drag.current) {
      // A finger wobbles when it taps: that is not yet a drag.
      if (e.pointerType === 'touch' && !moved.current && Math.hypot(e.clientX - drag.current[0], e.clientY - drag.current[1]) < 8) return undefined;
      moved.current = true;
      pan(e.clientX - drag.current[0], e.clientY - drag.current[1]);
      drag.current = [e.clientX, e.clientY];
    }
    if (e.pointerType !== 'touch') traceAt(e);
    return undefined;
  };
  const lift = (e) => {
    fingers.current.delete(e.pointerId);
    drag.current = fingers.current.size ? [...fingers.current.values()][0] : null;
    // A tap reads the curves where the finger was.
    if (e.type === 'pointerup' && e.pointerType === 'touch' && !moved.current) traceAt(e);
  };
  const show = (p) => { setView({ ...view, cx: p.x, cy: p.y }); setTrace(p.x); };
  const onKey = (e) => {
    const moves = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] };
    if (moves[e.key] && !e.shiftKey) pan(...moves[e.key]);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') setTrace((t) => (t ?? view.cx) + (e.key === 'ArrowRight' ? 1 : -1) * step(view.scale) / 10);
    else if (e.key === '+' || e.key === '=') zoomAt(1.4);
    else if (e.key === '-') zoomAt(1 / 1.4);
    else if (e.key === '0') setView(HOME);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const funcs = useRef(null);
  const edit = (id, patch) => setList(list.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  const add = () => {
    const used = new Set(list.map((f) => f.color));
    const free = COLORS.findIndex((_, i) => !used.has(i));
    const id = Date.now();
    setList([...list, { id, expr: '', on: true, color: free < 0 ? list.length : free }]);
    requestAnimationFrame(() => funcs.current?.querySelector(`[data-fn="${id}"]`)?.focus());
  };
  const remove = (f) => {
    const old = list;
    setList(list.filter((x) => x.id !== f.id));
    if (f.expr.trim()) ctx.toast(`Removed y = ${f.expr}`, { action: 'Undo', onAction: () => setList(old) });
  };

  return html`<div class="calc-graph">
    <span ref=${probe} class="calc-probe"></span>
    <div class="calc-funcs" ref=${funcs}>
      ${curves.map((f, i) => html`<div class="calc-func" key=${f.id}>
        <button type="button" class=${cls('calc-swatch', !f.on && 'off')} style=${`--curve: var(${COLORS[f.color % COLORS.length]})`} aria-pressed=${f.on}
          title=${f.on ? 'Hide this curve' : 'Show this curve'} aria-label=${`${f.on ? 'Hide' : 'Show'} curve ${i + 1}`} onClick=${() => edit(f.id, { on: !f.on })}></button>
        <span class="mono">y =</span>
        <input class="input mono" type="text" spellcheck="false" autocomplete="off" data-fn=${f.id} aria-label=${`Function ${i + 1}`} placeholder="x^2 - 4" value=${f.expr}
          onInput=${(e) => edit(f.id, { expr: e.target.value })} />
        <${IconButton} icon="x" title="Remove function" onClick=${() => remove(f)} />
        ${f.error && html`<div class="calc-error small">${f.error}</div>`}
      </div>`)}
      ${list.length < MAX_FUNCTIONS && html`<${Button} small icon="plus" onClick=${add}>Add function<//>`}
      <div class="muted small">${isTouch() ? 'Drag to pan, pinch to zoom, tap the plot to trace.' : 'Drag to pan, scroll to zoom, point at the plot to trace.'} x is in radians.</div>
      <${Switch} checked=${marking} onChange=${setMarking} label="Zeros, peaks and crossings" />
      ${marking && html`<ul class="calc-points" aria-label="Points in view">
        ${points.map((p) => html`<li><button type="button" title="Centre the graph on this point" onClick=${() => show(p)}>
          <span class="muted">${p.curve} ${p.kind}</span> <span class="mono">(${short(p.x)}, ${short(p.y)})</span></button></li>`)}
        ${!points.length && html`<li class="muted small">None to list here. If the curves are crowded, zoom in.</li>`}</ul>`}
    </div>
    <div class="calc-plot">
      <div ref=${box} class="calc-canvasbox">
        <canvas ref=${canvas} style=${`width:${size.w}px;height:${size.h}px`} tabindex="0" role="img"
          aria-label="Graph. Arrow keys pan, plus and minus zoom, Shift with left or right arrow moves the trace, 0 resets."
          data-theme-tick=${theme} data-scale=${view.scale} data-cx=${view.cx} data-cy=${view.cy}
          onPointerDown=${down} onPointerMove=${move} onPointerUp=${lift} onPointerCancel=${lift}
          onPointerLeave=${(e) => { if (!drag.current && e.pointerType !== 'touch') setTrace(null); }} onKeyDown=${onKey}></canvas>
      </div>
      <div class="calc-zoom">
        <${IconButton} icon="zoom-in" title="Zoom in" onClick=${() => zoomAt(1.4)} />
        <${IconButton} icon="zoom-out" title="Zoom out" onClick=${() => zoomAt(1 / 1.4)} />
        <${IconButton} icon="target" title="Reset view" onClick=${() => { setView(HOME); setTrace(null); }} />
      </div>
      <div class="calc-trace mono" aria-live="polite">${trace === null ? (isTouch() ? 'Tap the plot to read values.' : 'Point at the plot to read values.') : html`<span>x = ${format(Number(trace.toPrecision(5)))}</span>
        ${curves.map((f, i) => f.on && f.fn && html`<span style=${`color: var(${COLORS[f.color % COLORS.length]})`}>y${i + 1} = ${Number.isFinite(f.fn(trace)) ? format(Number(f.fn(trace).toPrecision(5))) : 'undefined'}</span>`)}`}</div>
    </div>
  </div>`;
}
