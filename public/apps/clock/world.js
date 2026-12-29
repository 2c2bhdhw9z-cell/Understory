// World clocks: your cities side by side, day or night, and a slider to see what another moment looks like there.
import { html, useState, usePref, Button, IconButton, Icon, EmptyState, fmt, cls } from '@os/ui';
import { useTick } from './store.js';
import { findCities, zoneTime, offsetText, dayWord, pad } from './time.js';

const SUGGESTED = [['London', 'Europe/London'], ['New York', 'America/New_York'], ['Tokyo', 'Asia/Tokyo'], ['Sydney', 'Australia/Sydney']];

const clockText = (h, m, h24) => (h24 ? `${pad(h)}:${pad(m)}` : `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`);

export function World({ ctx }) {
  const [cities, setCities] = usePref(ctx, 'cities', []);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [closed, setClosed] = useState(false); // Escape puts the suggestions away and keeps the text
  const [shift, setShift] = useState(0); // minutes away from now
  const now = useTick(1000);
  const at = now + shift * 60000;
  const h24 = ctx.settings.get('clock24', true);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const here = zoneTime(zone, at);
  const today = zoneTime(zone, now); // the day words count from the real today, not from the slider
  const matches = findCities(query);

  const add = ({ name, zone }) => {
    if (cities.some((c) => c.name === name)) ctx.toast(`${name} is already on the list`);
    else setCities([...cities, { name, zone }]);
    setQuery('');
    setActive(0);
  };
  const remove = (city) => {
    const old = cities;
    setCities(cities.filter((c) => c !== city));
    ctx.toast(`Removed ${city.name}`, { action: 'Undo', onAction: () => setCities(old) });
  };
  const move = (i, by) => {
    const next = [...cities];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    setCities(next);
  };
  const onKey = (e) => {
    if (e.key === 'Enter' && matches.length) add(matches[Math.min(active, matches.length - 1)]);
    else if (e.key === 'ArrowDown') setActive((n) => Math.min(matches.length - 1, n + 1));
    else if (e.key === 'ArrowUp') setActive((n) => Math.max(0, n - 1));
    else if (e.key === 'Escape' && query && !closed) { e.stopPropagation(); setClosed(true); }
    else return;
    e.preventDefault();
  };

  return html`<div class="clock-world clock-scroll">
    <div class="clock-addcity">
      <div class="search"><${Icon} name="search" size=${14} />
        <input type="text" aria-label="Add a city" placeholder="Add a city…" autocomplete="off" value=${query}
          onInput=${(e) => { setQuery(e.target.value); setActive(0); setClosed(false); }} onFocus=${() => setClosed(false)} onKeyDown=${onKey} /></div>
      ${query.trim() && !closed && html`<div class="clock-matches" role="listbox">
        ${matches.map((m, i) => html`<button type="button" role="option" aria-selected=${i === active} class=${cls('list-item', i === active && 'active')} onClick=${() => add(m)}>
          <span class="grow">${m.name}</span><span class="muted small">${m.zone.replace(/_/g, ' ')}</span></button>`)}
        ${!matches.length && html`<div class="pad muted">No city or time zone by that name.</div>`}</div>`}
    </div>

    <div class="clock-shift">
      <label for="clock-shift">${shift ? html`Showing <strong>${clockText(here.hour, here.minute, h24)}</strong> your time (${shift > 0 ? '+' : '−'}${Math.floor(Math.abs(shift) / 60)} h${Math.abs(shift) % 60 ? ' 30 min' : ''})` : 'Plan a call: slide to another time'}</label>
      <input id="clock-shift" type="range" min="-720" max="2160" step="30" value=${shift} onInput=${(e) => setShift(Number(e.target.value))} />
      <${Button} small disabled=${!shift} onClick=${() => setShift(0)}>Now<//>
    </div>

    ${!cities.length && html`<${EmptyState} icon="globe" title="No cities yet" hint="Search above, or start with one of these.">
      <div class="row wrap">${SUGGESTED.map(([name, zone]) => html`<${Button} small icon="plus" onClick=${() => add({ name, zone })}>${name}<//>`)}</div><//>`}
    <ul class="clock-cities">${cities.map((c, i) => {
      const t = zoneTime(c.zone, at);
      const night = t.hour < 6 || t.hour >= 18;
      return html`<li class=${cls('clock-city', night && 'night')} key=${c.name}
        onContextMenu=${(e) => ctx.contextMenu(e, [
          { label: 'Move up', icon: 'arrow-up', disabled: i === 0, onClick: () => move(i, -1) },
          { label: 'Move down', icon: 'arrow-down', disabled: i === cities.length - 1, onClick: () => move(i, 1) },
          'separator', { label: 'Remove', icon: 'trash-2', danger: true, onClick: () => remove(c) },
        ])}>
        <span class="clock-sky" title=${night ? 'Night (18:00–06:00)' : 'Day'} aria-label=${night ? 'Night' : 'Day'} role="img"><${Icon} name=${night ? 'moon' : 'sun'} size=${20} /></span>
        <div class="grow"><strong class="ellipsis">${c.name}</strong>
          <div class="small muted">${dayWord(t, today)}, ${fmt.shortDate(new Date(t.year, t.month - 1, t.day))} · ${offsetText(t.offset - here.offset)}</div></div>
        <span class="clock-city-time">${clockText(t.hour, t.minute, h24)}</span>
        <span class="clock-city-tools">
          <${IconButton} icon="chevron-up" title=${`Move ${c.name} up`} disabled=${i === 0} onClick=${() => move(i, -1)} />
          <${IconButton} icon="x" title=${`Remove ${c.name}`} onClick=${() => remove(c)} />
        </span>
      </li>`;
    })}</ul>
  </div>`;
}
