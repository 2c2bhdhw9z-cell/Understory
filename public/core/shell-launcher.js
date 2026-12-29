/** All apps (Alt+A), grouped by category, with type-to-filter and arrow keys. */
import { html, useState, useLayoutEffect, useRef, IconButton } from '@os/ui';
import { apps } from './apps.js';
import { isPhone, isTouch } from './device.js';
import { contextMenu } from './dialogs.js';
import { AppIcon, neighbour } from './shell-common.js';
import { dockPins, saveDock } from './shell-dock.js';

const CATEGORIES = ['Plan', 'Write', 'Make', 'Play', 'Connect', 'System'];

export function Launcher({ manifests, close }) {
  const [q, setQ] = useState('');
  const [index, setIndex] = useState(0);
  const root = useRef();
  const input = useRef();
  useLayoutEffect(() => { if (!isPhone()) input.current.focus(); }, []);

  const needle = q.trim().toLowerCase();
  const matches = manifests.filter((a) => !a.hidden && (a.name + ' ' + (a.description || '') + ' ' + (a.category || '')).toLowerCase().includes(needle));
  const names = [...new Set([...CATEGORIES, ...matches.map((a) => a.category || 'More')])];
  const groups = names.map((name) => [name, matches.filter((a) => (a.category || 'More') === name)]).filter(([, list]) => list.length);
  const flat = groups.flatMap(([, list]) => list);
  const selected = Math.max(0, Math.min(index, flat.length - 1));

  const open = (app) => { close(); apps.open(app.id); };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
    else if (e.key === 'Enter' && flat[selected]) open(flat[selected]);
    else if (e.key.startsWith('Arrow') && flat.length) {
      const buttons = [...root.current.querySelectorAll('.launcher-app')];
      const next = buttons.indexOf(neighbour(buttons, buttons[selected], e.key, { linear: true }));
      setIndex(next);
      buttons[next]?.scrollIntoView({ block: 'nearest' });
      if (e.target !== input.current) buttons[next]?.focus();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const menu = (e, app) => {
    const pins = dockPins();
    const pinned = pins.includes(app.id);
    contextMenu(e, [
      { label: 'Open', icon: 'external-link', onClick: () => open(app) },
      {
        label: pinned ? 'Remove from dock' : 'Keep in dock', icon: pinned ? 'pin-off' : 'pin',
        onClick: () => saveDock('pins', pinned ? pins.filter((p) => p !== app.id) : [...pins, app.id]),
      },
    ]);
  };

  const backdrop = (e) => e.target.matches('.launcher, .launcher-groups, .launcher-group, .launcher-grid') && close();
  let i = -1;
  // A swipe that scrolls the list must not close it, so a finger closes on a tap, not on touching down.
  return html`<div class="launcher" ref=${root} role="dialog" aria-label="All apps" onPointerDown=${(e) => !isTouch() && backdrop(e)} onClick=${(e) => isTouch() && backdrop(e)}>
    ${isPhone() && html`<${IconButton} class="launcher-close" icon="x" title="Close all apps" onClick=${close} />`}
    <input ref=${input} class="input launcher-filter" placeholder="Filter apps…" aria-label="Filter apps" value=${q} onInput=${(e) => { setQ(e.target.value); setIndex(0); }} onKeyDown=${onKey} />
    <div class="launcher-groups">
      ${groups.map(([name, list]) => html`<section key=${name} class="launcher-group" aria-label=${name}>
        <h3>${name}</h3>
        <div class="launcher-grid">
          ${list.map((app) => {
            const n = ++i;
            return html`<button type="button" key=${app.id} class=${n === selected ? 'launcher-app active' : 'launcher-app'} title=${app.description}
              onClick=${() => open(app)} onKeyDown=${onKey} onFocus=${() => setIndex(n)} onContextMenu=${(e) => menu(e, app)}>
              <${AppIcon} app=${app} /><span>${app.name}</span></button>`;
          })}
        </div>
      </section>`)}
      ${!flat.length && html`<p class="muted">No app matches “${q}”.</p>`}
    </div>
  </div>`;
}
