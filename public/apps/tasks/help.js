// What the quick-add line understands, and the keys.
import { html, Button, useEffect, useRef } from '@os/ui';

const WORDS = [
  ['tomorrow, friday, next week', 'a date'],
  ['in 3 days, jan 5, 2027-01-05', 'a date'],
  ['9:00, 5pm, noon, tonight', 'a time'],
  ['!low  !med  !high', 'priority'],
  ['#home', 'a tag'],
  ['@Bills', 'a list (new ones are made for you)'],
  ['every week, daily, every 2 months', 'repeating'],
];
const KEYS = [
  ['N', 'New task'], ['/', 'Search'], ['↑ ↓', 'Move'], ['Shift + ↑ ↓', 'Select several'],
  ['Space', 'Complete'], ['Enter or E', 'Edit'], ['Delete', 'Delete'], ['T / M', 'Due today / tomorrow'],
  ['0 1 2 3', 'Priority none to high'], ['X', 'Select'], ['Ctrl + A', 'Select all'], ['Ctrl + Z', 'Undo'], ['Esc', 'Close details or selection'],
];

export function showHelp(ctx) {
  return ctx.modal(({ close }) => {
    const ok = useRef();
    useEffect(() => ok.current.querySelector('button').focus(), []);
    return html`<h3>Quick add and keys</h3>
      <div class="body tasks-help">
        <p class="muted">Write a task the way you would say it. What is understood shows as chips under the line; press × on a chip to keep the words as text. Paste several lines to add them all at once.</p>
        <table class="grid">${WORDS.map(([w, means]) => html`<tr key=${w}><td><code>${w}</code></td><td>${means}</td></tr>`)}</table>
        <h4>Keyboard</h4>
        <table class="grid">${KEYS.map(([k, means]) => html`<tr key=${k}><td><kbd>${k}</kbd></td><td>${means}</td></tr>`)}</table>
      </div>
      <div class="actions" ref=${ok}><${Button} variant="primary" onClick=${() => close(true)}>Got it<//></div>`;
  }, { wide: true });
}
