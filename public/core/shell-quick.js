/** Quick settings: theme, accent, wallpaper, garden and sounds, one click from the top bar. */
import { html, useRef, Button, Segmented, Switch } from '@os/ui';
import { apps } from './apps.js';
import { isTouch } from './device.js';
import { bus } from './bus.js';
import { toast } from './dialogs.js';
import { useOutside, useSettings } from './shell-common.js';
import { sound } from './shell-sound.js';
import { ACCENTS, settings } from './state.js';

const THEMES = [{ value: 'dark', label: 'Dusk', icon: 'moon' }, { value: 'light', label: 'Mist', icon: 'sun' }, { value: 'auto', label: 'Auto', icon: 'sunset' }];
const WALLPAPERS = [{ value: 'forest', label: 'Forest' }, { value: 'rain', label: 'Rain' }, { value: 'snow', label: 'Snow' }, { value: 'plain', label: 'Plain' }];
const capital = (s) => s[0].toUpperCase() + s.slice(1);

export function QuickSettings({ close }) {
  const current = useSettings();
  const ref = useRef();
  useOutside(ref, close, '.topbar-quick');
  const set = (key, value) => {
    settings.set(key, value).catch((e) => toast(e.message, { title: 'Setting not saved' }));
    sound('toggle');
  };

  return html`<aside class="quick-panel" ref=${ref} role="dialog" aria-label="Quick settings">
    <h3>Quick settings</h3>
    <div class="quick-row"><span class="quick-label">Theme</span>
      <${Segmented} options=${THEMES} value=${current.theme} onChange=${(v) => set('theme', v)} /></div>
    <div class="quick-row"><span class="quick-label">Accent</span>
      <div class="swatches">${Object.entries(ACCENTS).map(([name, a]) => html`<button type="button" key=${name} class="swatch" style=${`--swatch:${a.color}`}
        title=${capital(name)} aria-label=${`${capital(name)} accent`} aria-pressed=${current.accent === name} onClick=${() => set('accent', name)}></button>`)}</div></div>
    <div class="quick-row"><span class="quick-label">Wallpaper</span>
      <${Segmented} options=${WALLPAPERS} value=${current.wallpaper || 'forest'} onChange=${(v) => set('wallpaper', v)} /></div>
    <div class="quick-row"><span class="quick-label">Garden<small class="muted">Living plants on the desktop</small></span>
      <${Switch} checked=${current.garden !== false} onChange=${(v) => set('garden', v)} label=${html`<span class="sr-only">Garden</span>`} /></div>
    <div class="quick-row"><span class="quick-label">Sounds<small class="muted">Soft chimes for windows and alerts</small></span>
      <${Switch} checked=${current.sounds !== false} onChange=${(v) => set('sounds', v)} label=${html`<span class="sr-only">Sounds</span>`} /></div>
    <div class="quick-foot">
      <${Button} small variant="ghost" icon="info" onClick=${() => bus.emit('shell:shortcuts')}>${isTouch() ? 'Touch moves' : 'Shortcuts'}<//>
      <span class="spacer"></span>
      ${apps.get('settings') && html`<${Button} small icon="settings" onClick=${() => { close(); apps.open('settings'); }}>All settings<//>`}
    </div>
  </aside>`;
}
