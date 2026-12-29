// The front page: an analog dial, the time in figures, and what is coming up.
import { html, Icon, fmt } from '@os/ui';
import { useTick } from './store.js';
import { span, untilText, PHASES } from './time.js';

export function Dial({ date }) {
  const s = date.getSeconds();
  const m = date.getMinutes() + s / 60;
  const h = (date.getHours() % 12) + m / 60;
  const hand = (deg, length, cls, back = 0) => html`<line class=${cls} x1="100" y1=${100 + back} x2="100" y2=${100 - length} transform=${`rotate(${deg} 100 100)`} />`;
  return html`<svg class="clock-dial" viewBox="0 0 200 200" role="img" aria-label=${`Analog clock showing ${fmt.time(date)}`}>
    <circle class="clock-dial-face" cx="100" cy="100" r="94" />
    ${Array.from({ length: 60 }, (_, i) => html`<line class=${i % 5 ? 'clock-tick' : 'clock-tick clock-tick-hour'} x1="100" y1="12" x2="100" y2=${i % 5 ? 16 : 21} transform=${`rotate(${i * 6} 100 100)`} />`)}
    ${[[12, 100, 38], [3, 165, 105], [6, 100, 171], [9, 35, 105]].map(([n, x, y]) => html`<text x=${x} y=${y}>${n}</text>`)}
    ${hand(h * 30, 48, 'clock-hand-hour', 8)}
    ${hand(m * 6, 70, 'clock-hand-min', 10)}
    ${hand(s * 6, 78, 'clock-hand-sec', 16)}
    <circle class="clock-dial-pin" cx="100" cy="100" r="4" />
  </svg>`;
}

export function Face({ alarms, timers, focus, go }) {
  const now = useTick(250);
  const date = new Date(now);
  const next = (alarms || []).filter((a) => a.enabled && a.nextAt > now).sort((a, b) => a.nextAt - b.nextAt)[0];
  const running = (timers || []).filter((t) => t.state !== 'idle' && !(t.state === 'running' && t.endsAt <= now));
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return html`<div class="clock-face">
    <${Dial} date=${date} />
    <div class="clock-now">
      <div class="clock-digits" data-testid="digital">${fmt.time(now).replace(/(\d+:\d\d)/, `$1:${String(date.getSeconds()).padStart(2, '0')}`)}</div>
      <div class="clock-date">${date.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
      <div class="muted small">${zone.replace(/_/g, ' ')}</div>
      <div class="clock-upcoming">
        <button type="button" class="clock-upnext" onClick=${() => go('alarms')}><${Icon} name="alarm-clock" size=${15} />
          <span>${next ? `${next.label || 'Alarm'} at ${fmt.time(next.nextAt)}, ${untilText(next.nextAt - now)}` : 'No alarm set'}</span></button>
        ${running.map((t) => html`<button type="button" class="clock-upnext" key=${t.id} onClick=${() => go('timers')}><${Icon} name="timer" size=${15} />
          <span>${t.name}: ${span(t.state === 'paused' ? t.remaining : t.endsAt - now, { up: true })}${t.state === 'paused' ? ' (paused)' : ''}</span></button>`)}
        ${focus.state !== 'idle' && html`<button type="button" class="clock-upnext" onClick=${() => go('focus')}><${Icon} name="target" size=${15} />
          <span>${PHASES[focus.phase]}: ${span(focus.state === 'paused' ? focus.remaining : focus.endsAt - now, { up: true })}${focus.state === 'paused' ? ' (paused)' : ''}</span></button>`}
      </div>
    </div>
  </div>`;
}
