// Clock: local and world time, alarms, timers, a stopwatch and focus sessions.
import { html, render, useState, useEffect, useRef, useMemo, useCollection, usePref, Button, Icon, fmt, cls } from '@os/ui';
import { makeActions } from './store.js';
import { FOCUS_DEFAULTS, PHASES, nextPhase, span, latestOccurrence } from './time.js';
import { chime, primeSound } from './chime.js';
import { Face } from './face.js';
import { World } from './world.js';
import { Alarms } from './alarms.js';
import { Timers } from './timers.js';
import { Stopwatch } from './stopwatch.js';
import { Focus } from './focus.js';

const TABS = [['clock', 'Clock', 'clock'], ['world', 'World', 'globe'], ['alarms', 'Alarms', 'alarm-clock'], ['timers', 'Timers', 'timer'], ['stopwatch', 'Stopwatch', 'gauge'], ['focus', 'Focus', 'target']];
const MISSED_AFTER = 10 * 60000; // older than this and nobody needs waking
const CHIME_FOR = 60000;

function App({ ctx }) {
  const [alarms, alarmsCol] = useCollection(ctx, 'alarms');
  const [timers, timersCol] = useCollection(ctx, 'timers');
  const [sessions, sessionsCol] = useCollection(ctx, 'focussessions');
  const [tab, setTab] = usePref(ctx, 'tab', 'clock');
  const [focus, setFocus] = usePref(ctx, 'focus', { phase: 'focus', state: 'idle', count: 0, label: '' });
  const [config, setConfig] = usePref(ctx, 'focusSettings', FOCUS_DEFAULTS);
  const [snooze, setSnooze] = usePref(ctx, 'snooze', 5);
  const [ringing, setRinging] = useState([]);
  const [highlight, setHighlight] = useState(null);
  const [width, setWidth] = useState(800);
  const root = useRef();
  const actions = useMemo(() => makeActions(ctx, alarmsCol, timersCol), []);
  const live = useRef({});
  live.current = { alarms, timers, focus, config };

  /** A focus phase has run out: write it down, move on, and say so. */
  const busy = useRef(0);
  const finishPhase = () => {
    const { focus: f } = live.current;
    if (f.state !== 'running' || f.endsAt > Date.now() || Date.now() < busy.current) return;
    const ended = f.endsAt;
    if (f.phase !== 'focus') return advance(f);
    // The round is written down first. If that fails (a locked screen, say) it is tried again shortly, not lost.
    // The id comes from the end time, so two open tabs cannot log the same round twice.
    busy.current = Date.now() + 3000;
    const moveOn = () => { const now = live.current.focus; if (now.state === 'running' && now.endsAt === ended) advance(now); };
    sessionsCol.create({ id: `focus-${ended}`, date: fmt.iso(ended), start: new Date(f.startedAt || ended).toTimeString().slice(0, 5), at: ended, minutes: Math.round(f.length / 60000), label: f.label || 'Focus' })
      .then(moveOn)
      .catch((e) => { if (e.status === 409) moveOn(); });
  };
  const advance = (f) => {
    const { config: c } = live.current;
    const ended = f.endsAt;
    const next = nextPhase(f.phase, f.count, c.every);
    const length = c[next.phase] * 60000;
    // Carry straight on only if the app was here to see the phase end.
    const carry = c.auto && Date.now() - ended < 60000;
    const after = {
      ...f, ...next, state: carry ? 'running' : 'idle', length, endsAt: carry ? ended + length : null, remaining: null, startedAt: carry ? ended : null,
      alert: { at: ended, title: f.phase === 'focus' ? 'Focus session done' : 'Break over', body: `Next: ${PHASES[next.phase]} (${c[next.phase]} min)${carry ? ', already running' : ''}` },
    };
    live.current.focus = after;
    setFocus(after);
    // Wait a moment: the server sends this phase's notification first, then the next reminder is set.
    setTimeout(() => actions.syncFocus(live.current.focus), 1500);
  };

  // Look at the time four times a second; only a change in what is ringing re-draws anything.
  useEffect(() => {
    let lastChime = 0;
    let shown = '';
    const look = () => {
      finishPhase();
      const { alarms: a, timers: t, focus: f } = live.current;
      const now = Date.now();
      const list = [
        ...(a || []).filter((x) => x.enabled && x.nextAt && x.nextAt <= now).map((x) => ({ kind: 'alarm', id: x.id, at: latestOccurrence(x, now) })),
        ...(t || []).filter((x) => x.state === 'running' && x.endsAt <= now).map((x) => ({ kind: 'timer', id: x.id, at: x.endsAt })),
        ...(f.alert ? [{ kind: 'focus', id: 'focus', at: f.alert.at }] : []),
      ];
      const signature = list.map((x) => `${x.kind}${x.id}${x.at}${now - x.at > MISSED_AFTER}`).join();
      if (signature !== shown) { shown = signature; setRinging(list); }
      if (list.some((x) => now - x.at < CHIME_FOR) && now - lastChime > 2200) {
        lastChime = now;
        if (ctx.settings.get('sounds', true)) chime();
      }
    };
    look();
    const timer = setInterval(look, 250);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const show = (args) => {
      if (!args) return;
      const where = args.tab || { alarms: 'alarms', timers: 'timers', focussessions: 'focus' }[args.collection];
      if (where) setTab(where);
      if (args.id) setHighlight(args.id);
    };
    show(ctx.args);
    const off = ctx.onArgs(show);
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(root.current);
    const el = ctx.window.el;
    el.addEventListener('pointerdown', primeSound);
    el.addEventListener('keydown', primeSound);
    return () => { off(); ro.disconnect(); el.removeEventListener('pointerdown', primeSound); el.removeEventListener('keydown', primeSound); };
  }, []);

  const dismissFocus = () => setFocus((f) => ({ ...f, alert: null }));

  const banner = (item) => {
    const missed = Date.now() - item.at > MISSED_AFTER;
    let title; let sub; let buttons;
    if (item.kind === 'alarm') {
      const a = alarms?.find((x) => x.id === item.id);
      if (!a) return null;
      title = a.label || 'Alarm';
      sub = `${missed ? 'Missed · ' : ''}${fmt.dateTime(item.at)}`;
      buttons = html`${!missed && html`<span class="clock-snooze"><${Button} icon="clock" onClick=${() => actions.snoozeAlarm(a, snooze)}>Snooze ${snooze} min<//>
          <select class="input" aria-label="Snooze length" value=${snooze} onChange=${(e) => setSnooze(Number(e.target.value))}>${[1, 5, 10, 15, 30].map((m) => html`<option value=${m} selected=${m === snooze}>${m} min</option>`)}</select></span>`}
        <${Button} variant="primary" icon="check" onClick=${() => actions.stopAlarm(a)}>${missed ? 'Dismiss' : 'Stop'}<//>`;
    } else if (item.kind === 'timer') {
      const t = timers?.find((x) => x.id === item.id);
      if (!t) return null;
      title = `${t.name} — time’s up`;
      sub = missed ? `Finished ${fmt.dateTime(item.at)}` : `${span(t.duration)} timer`;
      buttons = html`<${Button} icon="plus" onClick=${() => actions.addMinute(t)}>1 min<//><${Button} variant="primary" icon="check" onClick=${() => actions.resetTimer(t)}>${missed ? 'Dismiss' : 'Stop'}<//>`;
    } else {
      title = focus.alert?.title;
      sub = focus.alert?.body;
      buttons = html`${focus.state === 'idle' && tab !== 'focus' && html`<${Button} onClick=${() => { setTab('focus'); dismissFocus(); }}>Show<//>`}<${Button} variant="primary" icon="check" onClick=${dismissFocus}>Dismiss<//>`;
    }
    return html`<div class=${cls('clock-alert', !missed && 'clock-alert-now')} role="alertdialog" aria-label=${title} key=${item.kind + item.id}>
      <${Icon} name=${item.kind === 'alarm' ? 'alarm-clock' : item.kind === 'timer' ? 'timer' : 'target'} size=${24} />
      <div class="grow"><strong class="ellipsis">${title}</strong><div class="small muted">${sub}${!ctx.settings.get('sounds', true) && ' · sounds are off'}</div></div>
      <div class="clock-alert-buttons">${buttons}</div>
    </div>`;
  };

  const shared = { ctx, actions, highlight };
  const views = {
    clock: () => html`<${Face} ...${shared} alarms=${alarms} timers=${timers} focus=${focus} go=${setTab} />`,
    world: () => html`<${World} ...${shared} />`,
    alarms: () => html`<${Alarms} ...${shared} alarms=${alarms} />`,
    timers: () => html`<${Timers} ...${shared} timers=${timers} />`,
    stopwatch: () => html`<${Stopwatch} ...${shared} />`,
    focus: () => html`<${Focus} ...${shared} focus=${focus} setFocus=${setFocus} config=${config} setConfig=${setConfig} sessions=${sessions} sessionsCol=${sessionsCol} showToday=${() => setHighlight(null)} />`,
  };
  const current = views[tab] ? tab : 'clock';

  return html`<div ref=${root} class=${cls('app clock', width < 600 && 'clock-narrow')}>
    <div class="clock-tabs" role="tablist">${TABS.map(([id, label, icon]) => html`
      <button type="button" role="tab" aria-selected=${current === id} class=${current === id ? 'active' : ''} onClick=${() => { setTab(id); setHighlight(null); }}>
        <${Icon} name=${icon} size=${16} /><span>${label}</span></button>`)}</div>
    ${ringing.length > 0 && html`<div class="clock-alerts">${ringing.map(banner)}</div>`}
    <div class="clock-body" key=${current}>${views[current]()}</div>
  </div>`;
}

export default function mount(el, ctx) {
  if (!document.getElementById('css-clock')) document.head.append(Object.assign(document.createElement('link'), { id: 'css-clock', rel: 'stylesheet', href: '/apps/clock/style.css' }));
  render(html`<${App} ctx=${ctx} />`, el);
  return () => render(null, el);
}
