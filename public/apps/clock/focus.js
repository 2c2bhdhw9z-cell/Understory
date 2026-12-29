// Focus sessions in pomodoro cycles, with a log of what was done today and over the last week.
import { html, useState, useEffect, useRef, Button, IconButton, EmptyState, fmt, cls } from '@os/ui';
import { useTick } from './store.js';
import { PHASES, nextPhase, span } from './time.js';
import { isTouch } from '/core/device.js';

export const minutesText = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);

function Ring({ focus, length }) {
  const now = useTick(250);
  const left = focus.state === 'running' ? Math.max(0, focus.endsAt - now) : focus.state === 'paused' ? focus.remaining : length;
  const total = focus.state === 'idle' ? length : focus.length;
  const circle = 2 * Math.PI * 88;
  return html`<div class="clock-ring">
    <svg viewBox="0 0 200 200" aria-hidden="true"><circle class="clock-ring-back" cx="100" cy="100" r="88" />
      <circle class=${cls('clock-ring-done', focus.phase !== 'focus' && 'rest')} cx="100" cy="100" r="88" stroke-dasharray=${circle} stroke-dashoffset=${circle * (Math.min(1, left / total))} transform="rotate(-90 100 100)" /></svg>
    <div><div class="clock-ring-time" role="timer">${span(left, { up: true })}</div><div class="muted">${PHASES[focus.phase]}${focus.state === 'paused' ? ' · paused' : ''}</div></div>
  </div>`;
}

export function Focus({ ctx, actions, focus, setFocus, config, setConfig, sessions, sessionsCol, highlight, showToday }) {
  const [showSettings, setShowSettings] = useState(false);
  const length = config[focus.phase] * 60000;

  const change = (patch) => {
    const next = { ...focus, ...patch };
    setFocus(next);
    actions.syncFocus(next);
  };
  const start = () => {
    const left = focus.state === 'paused' ? focus.remaining : length;
    change({ state: 'running', endsAt: Date.now() + left, remaining: null, length: focus.state === 'paused' ? focus.length : length, startedAt: focus.state === 'paused' ? focus.startedAt : Date.now(), alert: null });
  };
  const pause = () => change({ state: 'paused', remaining: Math.max(0, focus.endsAt - Date.now()), endsAt: null });
  const reset = () => change({ state: 'idle', endsAt: null, remaining: null, startedAt: null, alert: null });
  // A skipped focus round goes to a break but does not count as done.
  const skip = () => change({ ...(focus.phase === 'focus' ? { phase: 'short' } : nextPhase(focus.phase, focus.count, config.every)), state: 'idle', endsAt: null, remaining: null, startedAt: null, alert: null });
  // Stop early and still count the minutes actually spent.
  const spent = focus.state === 'idle' ? 0 : Math.floor((focus.length - (focus.state === 'running' ? focus.endsAt - Date.now() : focus.remaining)) / 60000);
  const finish = () => {
    const minutes = Math.floor((focus.length - (focus.state === 'running' ? focus.endsAt - Date.now() : focus.remaining)) / 60000);
    if (minutes < 1) return ctx.toast('Less than a minute so far — nothing to log yet.');
    sessionsCol.create({ date: fmt.iso(), start: new Date(focus.startedAt).toTimeString().slice(0, 5), at: Date.now(), minutes, label: focus.label || 'Focus' }).catch((e) => ctx.toast(e.message));
    change({ ...nextPhase('focus', focus.count, config.every), state: 'idle', endsAt: null, remaining: null, startedAt: null });
  };

  const today = fmt.iso();
  // A session opened from Rings or search may be from an earlier day: the log then shows that day.
  const opened = (sessions || []).find((s) => s.id === highlight);
  const day = opened?.date || today;
  const listed = (sessions || []).filter((s) => s.date === day).sort((a, b) => b.at - a.at);
  const total = listed.reduce((n, s) => n + s.minutes, 0);
  const marked = useRef();
  useEffect(() => { marked.current?.scrollIntoView({ block: 'nearest' }); }, [opened?.id]);
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    const key = fmt.iso(d);
    return { key, label: d.toLocaleDateString([], { weekday: 'short' }), minutes: (sessions || []).filter((s) => s.date === key).reduce((n, s) => n + s.minutes, 0) };
  });
  const peak = Math.max(1, ...week.map((d) => d.minutes));
  const remove = (s) => {
    sessionsCol.remove(s.id);
    ctx.toast('Session removed', { action: 'Undo', onAction: () => sessionsCol.create(s) });
  };
  const setting = (key, label, max) => html`<label class="clock-setting"><span>${label}</span>
    <input class="input" type="number" min="1" max=${max} value=${config[key]} aria-label=${label}
      onChange=${(e) => { const v = Math.min(max, Math.max(1, Math.round(Number(e.target.value) || config[key]))); e.target.value = v; setConfig({ ...config, [key]: v }); }} /></label>`;

  return html`<div class="clock-scroll clock-focus">
    <section class="clock-focus-main">
      <input class="input clock-focus-label" type="text" aria-label="What are you working on?" placeholder="What are you working on?" maxlength="80" value=${focus.label || ''}
        onInput=${(e) => setFocus({ ...focus, label: e.target.value })} onChange=${() => actions.syncFocus(focus)} />
      <${Ring} focus=${focus} length=${length} />
      <div class="clock-rounds" title=${`${focus.count} of ${config.every} focus rounds before a long break`} aria-label=${`${focus.count} of ${config.every} rounds done`}>
        ${Array.from({ length: config.every }, (_, i) => html`<i class=${i < focus.count ? 'on' : ''}></i>`)}</div>
      <div class="row wrap clock-center">
        ${focus.state === 'running' ? html`<${Button} variant="primary" icon="pause" onClick=${pause}>Pause<//>`
          : html`<${Button} variant="primary" icon="play" onClick=${start}>${focus.state === 'paused' ? 'Resume' : focus.phase === 'focus' ? 'Start focus' : 'Start break'}<//>`}
        <${Button} icon="skip-forward" onClick=${skip}>Skip<//>
        ${focus.state !== 'idle' && html`<${Button} icon="rotate-ccw" onClick=${reset}>Reset<//>`}
        ${focus.state !== 'idle' && focus.phase === 'focus' && html`<${Button} icon="check" title=${spent ? `Log ${spent} min and take a break` : 'Log the time so far and take a break'} onClick=${finish}>Finish early<//>`}
      </div>
      <${Button} small variant="ghost" icon="sliders-horizontal" onClick=${() => setShowSettings(!showSettings)}>Lengths<//>
      ${showSettings && html`<div class="clock-settings card">
        ${setting('focus', 'Focus (min)', 180)}${setting('short', 'Short break (min)', 60)}${setting('long', 'Long break (min)', 120)}${setting('every', 'Rounds before long break', 12)}
        <label class="clock-check"><input type="checkbox" checked=${config.auto} onChange=${(e) => setConfig({ ...config, auto: e.target.checked })} /> Start the next phase by itself</label>
        ${focus.state !== 'idle' && html`<div class="small muted">A new length applies from the next phase.</div>`}
      </div>`}
    </section>
    <section class="clock-focus-log">
      <h3>${day === today ? 'Today' : fmt.date(`${day}T00:00`)} <span class="muted" data-testid="daily">${minutesText(total)} · ${listed.length} session${listed.length === 1 ? '' : 's'}</span></h3>
      ${day !== today && html`<${Button} small variant="ghost" icon="arrow-left" onClick=${showToday}>Back to today<//>`}
      <div class="clock-week" role="img" aria-label=${`Last seven days: ${week.map((d) => `${d.label} ${d.minutes} minutes`).join(', ')}`}>
        ${week.map((d) => html`<div title=${`${d.label}: ${minutesText(d.minutes)}`}><span><i style=${`height:${(d.minutes / peak) * 100}%`}></i></span><small>${d.label}</small>${isTouch() && html`<small>${d.minutes ? d.minutes + 'm' : '–'}</small>`}</div>`)}</div>
      ${sessions && !listed.length && html`<${EmptyState} icon="target" title="Nothing logged today" hint="Finished focus sessions are listed here." />`}
      <ul class="clock-list">${listed.map((s) => html`<li key=${s.id} ref=${s.id === highlight ? marked : null} class=${cls('clock-session', s.id === highlight && 'mark')}>
        <span class="mono small">${fmt.time(new Date(`${s.date}T${s.start}`))}</span><span class="grow ellipsis">${s.label}</span><span class="small muted">${minutesText(s.minutes)}</span>
        <${IconButton} icon="trash-2" title=${`Remove session ${s.label}`} onClick=${() => remove(s)} /></li>`)}</ul>
    </section>
  </div>`;
}
