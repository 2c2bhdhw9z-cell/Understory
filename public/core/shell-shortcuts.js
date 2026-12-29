/** Ctrl+/: every keyboard shortcut and mouse gesture of the shell, in one sheet. */
import { html, useLayoutEffect, useRef, Fragment, IconButton } from '@os/ui';
import { isPhone, isTouch } from './device.js';

// Keys are written as they are pressed; "+" joins keys held together, spaces separate alternatives.
const SHEET = [
  ['Anywhere', [
    ['Ctrl+K', 'Forage: search, calculate, run commands'],
    ['Ctrl+/', 'This list of shortcuts'],
    ['Alt+A', 'All apps'],
    ['Alt+E', 'Canopy view: all windows of all clearings'],
    ['Alt+L', 'Lock the screen'],
    ['↑ ↓', 'Move through an open menu'],
    ['Esc', 'Close a menu, panel or dialog'],
  ]],
  ['Windows', [
    ['Alt+W', 'Close the focused window'],
    ['Alt+M', 'Minimize it'],
    ['Alt+Up', 'Maximize it, or restore'],
    ['Alt+Down', 'Restore its floating size'],
    ['Alt+Left', 'Snap it to the left half'],
    ['Alt+Right', 'Snap it to the right half'],
    ['Alt+`', 'Switch to the next window'],
    ['Alt+D', 'Show the desktop; again brings windows back'],
  ]],
  ['Clearings', [
    ['Alt+1 Alt+2 Alt+3 Alt+4', 'Go to clearing 1, 2, 3 or 4'],
    ['Alt+Shift+1…4', 'Move the focused window to that clearing'],
  ]],
  ['In Forage', [
    ['↑ ↓', 'Choose a result'],
    ['Enter', 'Open it, run it, or copy a result'],
    ['Esc', 'Close Forage'],
  ]],
  ['In the Canopy view and All apps', [
    ['Arrows', 'Move between windows or apps'],
    ['Enter', 'Open the chosen one'],
    ['Delete', 'Close the chosen window (Canopy)'],
  ]],
  ['With the mouse', [
    ['Drag to a side', 'Snap the window to that half'],
    ['Drag to a corner', 'Snap the window to a quarter'],
    ['Drag to the top', 'Maximize'],
    ['Double-click a title bar', 'Maximize or restore'],
    ['Right-click a title bar', 'Window menu: tile, move to a clearing, close'],
    ['Drag a dock icon', 'Reorder the dock'],
    ['Right-click a dock icon', 'Keep in the dock, remove or close'],
  ]],
];

/** What a finger does instead: a phone has no Ctrl key and no mouse. */
const touchSheet = () => [
  ['Anywhere', [
    ['Tap', 'Open or choose'],
    ['Touch and hold', 'A menu for what is under your finger: the desktop, a file, a plant, a dock icon'],
    ['Double-tap', 'Open, as a double-click does'],
  ]],
  ['Top bar', [
    ['Layers', 'Open apps and clearings'],
    ['Magnifier', 'Forage: search, calculate, run commands'],
    ['Sliders', 'Quick settings'],
    ['Bell', 'Notifications'],
    ['Your initial', 'Lock, settings, sign out'],
  ]],
  ['Apps', [
    isPhone() && ['‹', 'Back to the home screen'],
    ['×', 'Close the app'],
    ['Grid in the dock', 'All apps'],
  ].filter(Boolean)],
];

const Keys = ({ text }) => (text.includes('Drag') || text.includes('click')
  ? html`<span class="keys">${text}</span>`
  : html`<span class="keys">${text.split(' ').map((combo, i) => html`<${Fragment} key=${i}>${i > 0 && ' '}<kbd>${combo}</kbd><//>`)}</span>`);

export function ShortcutSheet({ close }) {
  const ref = useRef();
  useLayoutEffect(() => ref.current.focus(), []);
  const touch = isTouch();
  const name = touch ? 'Touch moves' : 'Keyboard shortcuts';
  return html`<div class="sheet-back" onPointerDown=${(e) => e.target === e.currentTarget && close()}>
    <div class="sheet" ref=${ref} tabindex="-1" role="dialog" aria-label=${name}>
      <header class="row"><h2 class="grow">${name}</h2><${IconButton} icon="x" title=${touch ? 'Close' : 'Close shortcuts (Esc)'} onClick=${close} /></header>
      <div class="sheet-groups">
        ${(touch ? touchSheet() : SHEET).map(([group, rows]) => html`<section key=${group}>
          <h4>${group}</h4>
          <dl>${rows.map(([keys, what]) => html`<div class="sheet-row" key=${keys + what}><dt>${touch ? html`<strong>${keys}</strong>` : html`<${Keys} text=${keys} />`}</dt><dd>${what}</dd></div>`)}</dl>
        </section>`)}
      </div>
      <p class="muted small">${touch ? 'Inside apps, touch and hold an item to see what you can do with it.' : 'Apps add their own shortcuts; look in their tooltips and menus.'}</p>
    </div>
  </div>`;
}
