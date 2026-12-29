// Named countdown timers. Each stores the moment it ends, so it keeps running through reloads.
import { html, useState, usePref, Button, IconButton, EmptyState, fmt, cls } from '@os/ui';
import { useTick } from './store.js';
import { span } from './time.js';

const PRESETS = [['1 min', 1], ['3 min tea', 3], ['5 min', 5], ['7 min eggs', 7], ['10 min', 10], ['15 min', 15], ['25 min', 25], ['45 min', 45], ['1 hour', 60]].map(([name, m]) => ({ name, duration: m * 60000 }));

function TimerCard({ ctx, t, actions, mark }) {
  const now = useTick(200);
  const left = t.state === 'running' ? t.endsAt - now : t.state === 'paused' ? t.remaining : t.duration;
  const done = t.state === 'running' && left <= 0;
  const total = Math.max(t.duration, left);
  const menu = (e) => ctx.contextMenu(e, [
    t.state === 'running' && !done ? { label: 'Pause', icon: 'pause', onClick: () => actions.pauseTimer(t) } : { label: 'Start', icon: 'play', onClick: () => actions.startTimer(t) },
    { label: 'Reset', icon: 'rotate-ccw', disabled: t.state === 'idle', onClick: () => actions.resetTimer(t) },
    'separator', { label: 'Delete', icon: 'trash-2', danger: true, onClick: () => actions.removeTimer(t) },
  ]);
  return html`<li class=${cls('clock-timer card', done && 'done', mark && 'mark')} data-timer=${t.id} tabindex="0" onContextMenu=${menu}
    onKeyDown=${(e) => { if (e.key === 'Delete') { e.preventDefault(); actions.removeTimer(t); } }}>
    <div class="row"><strong class="ellipsis grow" title=${t.name}>${t.name}</strong>
      <${IconButton} icon="x" title=${`Delete timer ${t.name}`} onClick=${() => actions.removeTimer(t)} /></div>
    <div class="clock-remaining" role="timer">${done ? 'Time’s up' : span(left, { up: true })}</div>
    <div class="clock-progress"><i style=${`width:${done ? 100 : Math.min(100, 100 - (left / total) * 100)}%`}></i></div>
    <div class="small muted">${t.state === 'running' && !done ? `Ends at ${fmt.time(t.endsAt)}` : t.state === 'paused' ? 'Paused' : done ? `Ended at ${fmt.time(t.endsAt)}` : 'Ready'} · ${span(t.duration)}</div>
    <div class="row wrap">
      ${done ? html`<${Button} variant="primary" icon="check" onClick=${() => actions.resetTimer(t)}>Done<//>`
        : t.state === 'running' ? html`<${Button} variant="primary" icon="pause" onClick=${() => actions.pauseTimer(t)}>Pause<//>`
        : html`<${Button} variant="primary" icon="play" onClick=${() => actions.startTimer(t)}>${t.state === 'paused' ? 'Resume' : 'Start'}<//>`}
      ${t.state !== 'idle' && html`<${Button} icon="plus" onClick=${() => actions.addMinute(t)}>1 min<//>`}
      ${t.state !== 'idle' && !done && html`<${Button} icon="rotate-ccw" onClick=${() => actions.resetTimer(t)}>Reset<//>`}
    </div>
  </li>`;
}

export function Timers({ ctx, actions, timers, highlight }) {
  const [own, setOwn] = usePref(ctx, 'presets', []);
  const [form, setForm] = useState({ name: '', h: '', m: '', s: '' });
  const [error, setError] = useState('');
  const num = (v) => Math.max(0, Math.floor(Number(v) || 0));
  const duration = Math.min(99 * 3600000, (num(form.h) * 3600 + num(form.m) * 60 + num(form.s)) * 1000);
  const name = form.name.trim() || span(duration);

  const submit = (e) => {
    e.preventDefault();
    if (!duration) return setError('Give the timer some time: hours, minutes or seconds.');
    actions.addTimer(name, duration);
    setForm({ name: '', h: '', m: '', s: '' });
    setError('');
  };
  const savePreset = () => {
    if (!duration) return setError('Give the preset some time first.');
    setOwn([...own.filter((p) => p.name !== name), { name, duration }]);
    ctx.toast(`Saved preset “${name}”`);
    setError('');
  };
  const field = (key, label, max) => html`<label class="clock-num"><input class="input" type="number" min="0" max=${max} inputmode="numeric" placeholder="0" aria-label=${label} value=${form[key]}
    onInput=${(e) => { setForm((f) => ({ ...f, [key]: e.target.value })); setError(''); }} /><span>${key}</span></label>`;
  const sorted = [...(timers || [])].sort((a, b) => a.createdAt - b.createdAt);

  return html`<div class="clock-scroll">
    <div class="clock-presets" role="group" aria-label="Presets">
      ${PRESETS.map((p) => html`<button type="button" class="clock-preset" title=${`Start a ${span(p.duration)} timer`} onClick=${() => actions.addTimer(p.name, p.duration)}>${p.name}</button>`)}
      ${own.map((p) => html`<span class="clock-preset clock-preset-own">
        <button type="button" title=${`Start a ${span(p.duration)} timer`} onClick=${() => actions.addTimer(p.name, p.duration)}>${p.name}</button>
        <button type="button" aria-label=${`Remove preset ${p.name}`} title="Remove preset" onClick=${() => setOwn(own.filter((x) => x !== p))}>×</button></span>`)}
    </div>
    <form class="clock-form card" novalidate onSubmit=${submit} aria-label="New timer">
      <div class="row wrap">
        <input class="input grow" type="text" aria-label="Timer name" placeholder="Name, e.g. Bread in the oven" maxlength="60" value=${form.name} onInput=${(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
        ${field('h', 'Hours', 99)}${field('m', 'Minutes', 999)}${field('s', 'Seconds', 999)}
      </div>
      <div class="row wrap">
        <span class="clock-error small grow">${error}</span>
        <${Button} icon="bookmark" onClick=${savePreset}>Save as preset<//>
        <${Button} type="submit" variant="primary" icon="play">Start timer<//>
      </div>
    </form>
    ${timers && !timers.length && html`<${EmptyState} icon="timer" title="No timers running" hint="Pick a preset or set your own. You can run several at once." />`}
    <ul class="clock-timers">${sorted.map((t) => html`<${TimerCard} key=${t.id} ctx=${ctx} t=${t} actions=${actions} mark=${highlight === t.id} />`)}</ul>
  </div>`;
}
