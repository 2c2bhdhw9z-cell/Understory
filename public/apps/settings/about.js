import { html, Icon, Button } from '@os/ui';
import { Group, useLoad } from './parts.js';

// The essentials; the button below opens the shell's own complete sheet.
const SHORTCUTS = [
  ['Search apps, files and everything saved', ['Ctrl', 'K']],
  ['Every shortcut and mouse gesture', ['Ctrl', '/']],
  ['All apps', ['Alt', 'A']],
  ['Canopy view: all windows at once', ['Alt', 'E']],
  ['Go to clearing 1 to 4', ['Alt', '1…4']],
  ['Move the window to clearing 1 to 4', ['Alt', 'Shift', '1…4']],
  ['Lock the screen', ['Alt', 'L']],
  ['Show the desktop, or bring windows back', ['Alt', 'D']],
  ['Switch to another window', ['Alt', '`']],
  ['Close the window', ['Alt', 'W']],
  ['Minimize the window', ['Alt', 'M']],
  ['Maximize or restore the window', ['Alt', 'Up']],
  ['Restore the window', ['Alt', 'Down']],
  ['Window to the left half', ['Alt', 'Left']],
  ['Window to the right half', ['Alt', 'Right']],
  ['Close a menu, dialog or panel', ['Esc']],
];
const ARROWS = { Up: 'arrow-up', Down: 'arrow-down', Left: 'arrow-left', Right: 'arrow-right' };
// Drawn as icons: the bundled fonts have no left and right arrow characters.
const Key = ({ name }) => (ARROWS[name]
  ? html`<kbd aria-label=${`${name} arrow`}><${Icon} name=${ARROWS[name]} size=${11} /></kbd>`
  : html`<kbd>${name}</kbd>`);

function span(seconds) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d) return `${d} d ${h} h`;
  if (h) return `${h} h ${m} min`;
  if (m) return `${m} min`;
  return `${seconds} s`;
}

export function About({ ctx }) {
  const [info] = useLoad(() => ctx.api.get('/api/account'));
  const [health, , error] = useLoad(() => ctx.api.get('/api/health'), 2000);

  return html`
    <div class="settings-about">
      <img src="/favicon.svg" alt="" width="64" height="64" />
      <div>
        <div class="settings-about-name">${health?.name || 'Understory'}</div>
        <div class="muted">${info ? `Version ${info.version}` : ' '}</div>
        <div class="muted" aria-label="Uptime">${error ? 'The server is not answering.' : health ? `Server running for ${span(health.uptime)}` : ' '}</div>
      </div>
    </div>
    <p>A browser operating system that grows with you. Your work is kept on the server, under your account only.</p>
    <${Group} title="Keyboard shortcuts">
      <table class="grid" aria-label="Keyboard shortcuts"><tbody>
        ${SHORTCUTS.map(([what, keys]) => html`<tr key=${what}><td>${what}</td><td class="settings-keys">${keys.map((k) => html`<${Key} name=${k} />`)}</td></tr>`)}
      </tbody></table>
      <div><${Button} icon="info" onClick=${() => ctx.emit('shell:shortcuts')}>All shortcuts<//></div>
    <//>`;
}
