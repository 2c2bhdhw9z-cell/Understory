// Stopwatch with laps. It stores when it started, not what it shows, so a reload changes nothing.
import { html, useState, useEffect, useLayoutEffect, useRef, usePref, Button, EmptyState, cls } from '@os/ui';
import { span } from './time.js';

const elapsed = (s, now = Date.now()) => s.elapsed + (s.running ? now - s.since : 0);

function Readout({ watch }) {
  const [, set] = useState(0);
  useEffect(() => {
    if (!watch.running) return;
    let frame = requestAnimationFrame(function step() { set((n) => n + 1); frame = requestAnimationFrame(step); });
    return () => cancelAnimationFrame(frame);
  }, [watch.running]);
  return html`<div class="clock-stopwatch-time" role="timer" aria-label="Elapsed time">${span(elapsed(watch), { hundredths: true })}</div>`;
}

export function Stopwatch({ ctx }) {
  const [watch, setWatch] = usePref(ctx, 'stopwatch', { running: false, since: 0, elapsed: 0, laps: [] });
  const live = useRef(watch);
  live.current = watch;
  const set = (next) => { live.current = next; setWatch(next); };

  const toggle = () => {
    const w = live.current;
    set(w.running ? { ...w, running: false, elapsed: elapsed(w) } : { ...w, running: true, since: Date.now() });
  };
  const lap = () => {
    const w = live.current;
    if (w.running) set({ ...w, laps: [...w.laps, elapsed(w)] });
  };
  const reset = () => {
    const old = live.current;
    if (old.running || (!old.elapsed && !old.laps.length)) return;
    set({ running: false, since: 0, elapsed: 0, laps: [] });
    ctx.toast('Stopwatch reset', { action: 'Undo', onAction: () => set(old) });
  };

  useLayoutEffect(() => {
    const el = ctx.window.el;
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.target.closest?.('input, textarea, select')) return;
      const key = e.key.toLowerCase();
      if (key === ' ') toggle();
      else if (key === 'l') lap();
      else if (key === 'r') reset();
      else return;
      e.preventDefault(); // Space must not also press whichever button has the focus
    };
    // A focused button clicks on keyup of Space; stop that too.
    const onKeyUp = (e) => { if (e.key === ' ' && e.target.closest?.('button')) e.preventDefault(); };
    el.addEventListener('keydown', onKey);
    el.addEventListener('keyup', onKeyUp);
    el.focus({ preventScroll: true });
    return () => { el.removeEventListener('keydown', onKey); el.removeEventListener('keyup', onKeyUp); };
  }, []);

  const times = watch.laps.map((total, i) => total - (i ? watch.laps[i - 1] : 0));
  const best = times.length > 1 ? Math.min(...times) : null;
  const worst = times.length > 1 ? Math.max(...times) : null;
  const copy = async () => {
    const text = times.map((t, i) => `Lap ${i + 1}\t${span(t, { hundredths: true })}\t${span(watch.laps[i], { hundredths: true })}`).join('\n');
    try { await navigator.clipboard.writeText(text); ctx.toast('Laps copied'); } catch { ctx.toast('The browser would not allow copying.'); }
  };

  return html`<div class="clock-scroll clock-stopwatch">
    <${Readout} watch=${watch} />
    <div class="row wrap clock-center">
      <${Button} variant="primary" icon=${watch.running ? 'pause' : 'play'} onClick=${toggle}>${watch.running ? 'Stop' : watch.elapsed ? 'Resume' : 'Start'}<//>
      <${Button} icon="flag" disabled=${!watch.running} onClick=${lap}>Lap<//>
      <${Button} icon="rotate-ccw" disabled=${watch.running || (!watch.elapsed && !watch.laps.length)} onClick=${reset}>Reset<//>
    </div>
    <div class="muted small">Keys: Space start or stop · L lap · R reset</div>
    ${times.length ? html`<table class="grid clock-laps"><thead><tr><th>Lap</th><th>Time</th><th>Total</th></tr></thead><tbody>
        ${times.map((t, i) => i).reverse().map((i) => html`<tr key=${i} class=${cls(times[i] === best && 'best', times[i] === worst && 'worst')}>
          <td>${i + 1}${times[i] === best ? ' · fastest' : times[i] === worst ? ' · slowest' : ''}</td><td class="mono">${span(times[i], { hundredths: true })}</td><td class="mono">${span(watch.laps[i], { hundredths: true })}</td></tr>`)}
      </tbody></table>
      <${Button} small icon="copy" onClick=${copy}>Copy laps<//>`
      : html`<${EmptyState} icon="flag" title="No laps yet" hint="Press Lap while the stopwatch runs." />`}
  </div>`;
}
