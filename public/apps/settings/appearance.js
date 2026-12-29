import { html, useState, useLayoutEffect, Icon, fmt } from '@os/ui';
import { ACCENTS } from '/core/state.js';
import { Group, Toggle, Choices, chime } from './parts.js';

const THEMES = [
  { id: 'dark', name: 'Dusk', hint: 'Dark' },
  { id: 'light', name: 'Mist', hint: 'Light' },
  { id: 'auto', name: 'Auto', hint: 'Follows your device' },
];
const ACCENT_LIST = Object.keys(ACCENTS).map((id) => ({ id, name: id[0].toUpperCase() + id.slice(1) }));
const WALLPAPERS = [
  { id: 'forest', name: 'Forest' },
  { id: 'rain', name: 'Rain' },
  { id: 'snow', name: 'Snow' },
  { id: 'plain', name: 'Plain' },
];

/** A miniature desktop drawn in the colours of that theme, whatever theme is on now. */
function ThemePreview({ mode }) {
  const paint = ([bg, hill, window, bar, text]) => html`<g>
    <rect width="120" height="72" fill=${bg} />
    <path d="M0 56c24-10 46 6 72-1s34-7 48-1v18H0Z" fill=${hill} />
    <rect x="18" y="11" width="84" height="46" rx="5" fill=${window} />
    <path d="M18 16a5 5 0 0 1 5-5h74a5 5 0 0 1 5 5v5H18Z" fill=${bar} />
    <rect x="26" y="28" width="44" height="4" rx="2" fill=${text} opacity=".85" />
    <rect x="26" y="37" width="66" height="4" rx="2" fill=${text} opacity=".35" />
    <rect x="26" y="45" width="28" height="7" rx="3.5" style="fill:var(--accent)" />
  </g>`;
  const dusk = paint(['#0f1713', '#1e2a24', '#17211c', '#27362e', '#e8efe4']);
  const mist = paint(['#e9eee4', '#d8e0cf', '#fbfcf8', '#e4eadd', '#1d2a21']);
  return html`<svg class="settings-preview" viewBox="0 0 120 72" aria-hidden="true">
    ${mode === 'light' ? mist : dusk}
    ${mode === 'auto' && html`<clipPath id="settings-half"><path d="M120 0V72H0Z" /></clipPath><g clip-path="url(#settings-half)">${mist}</g>`}
  </svg>`;
}

function WallpaperPreview({ kind }) {
  return html`<svg class="settings-preview" viewBox="0 0 120 72" aria-hidden="true">
    <rect width="120" height="72" style="fill:var(--bg)" />
    ${kind !== 'plain' && html`
      <path d="M0 52c22-12 40 4 62-3s36-10 58 0v23H0Z" style="fill:var(--surface-3)" />
      <path d="M0 62c30-8 52 6 80-1s30-4 40 0v11H0Z" style="fill:var(--surface-2)" />`}
    ${kind === 'forest' && html`<g style="fill:var(--accent)" opacity=".85">
      <path d="M22 26l9 18h-6v8h-6v-8h-6Z" /><path d="M40 33l7 14h-5v7h-4v-7h-5Z" /><path d="M94 22l11 22h-8v9h-6v-9h-8Z" /></g>`}
    ${kind === 'rain' && html`<path style="stroke:var(--info)" stroke-width="1.6" stroke-linecap="round"
      d="M18 8l-4 10M38 14l-4 10M56 6l-4 10M74 18l-4 10M92 8l-4 10M110 16l-4 10M28 28l-4 10M66 34l-4 10M100 34l-4 10M48 30l-4 10" />`}
    ${kind === 'snow' && html`<g style="fill:var(--text-2)">${[[14, 12], [34, 26], [52, 10], [70, 30], [86, 14], [104, 28], [24, 40], [62, 46], [96, 44], [114, 8], [44, 42]]
      .map(([x, y], i) => html`<circle cx=${x} cy=${y} r=${i % 3 ? 1.6 : 2.4} />`)}</g>`}
  </svg>`;
}

export function Appearance({ ctx }) {
  const [values, setValues] = useState(() => ({ ...ctx.settings.get() }));
  useLayoutEffect(() => ctx.settings.subscribe((next) => setValues({ ...next })), []);
  const set = (key, value) => {
    ctx.settings.set(key, value).catch((e) => ctx.toast('Could not save: ' + e.message));
    if (key === 'clock24') ctx.setTitle('Appearance'); // redraws the top bar, so its clock follows at once
  };
  const theme = values.theme || 'dark';
  const accent = values.accent || 'moss';
  const clock24 = values.clock24 !== false;

  return html`
    <${Group} title="Theme">
      <${Choices} label="Theme" class="tiles" value=${theme} options=${THEMES} onPick=${(v) => set('theme', v)}>
        ${(t) => html`<${ThemePreview} mode=${t.id} /><span class="settings-choice-name">${t.name}</span><span class="muted small">${t.hint}</span>`}
      <//>
    <//>
    <${Group} title="Accent colour">
      <${Choices} label="Accent colour" class="swatches" value=${accent} options=${ACCENT_LIST} onPick=${(v) => set('accent', v)}>
        ${(a) => html`<span class="settings-swatch" style=${`background:${ACCENTS[a.id].color};color:${ACCENTS[a.id].on}`}>${accent === a.id && html`<${Icon} name="check" size=${16} />`}</span>
          <span class="small">${a.name}</span>`}
      <//>
    <//>
    <${Group} title="Wallpaper">
      <${Choices} label="Wallpaper" class="tiles four" value=${values.wallpaper || 'forest'} options=${WALLPAPERS} onPick=${(v) => set('wallpaper', v)}>
        ${(w) => html`<${WallpaperPreview} kind=${w.id} /><span class="settings-choice-name">${w.name}</span>`}
      <//>
    <//>
    <${Group} title="Desktop and sound" class="boxed">
      <${Toggle} title="Living garden" hint="Plants grow on your desktop" checked=${values.garden !== false} onChange=${(v) => set('garden', v)} />
      <${Toggle} title="24-hour clock" hint=${`It is ${fmt.time(Date.now())} now`} checked=${clock24} onChange=${(v) => set('clock24', v)} />
      <${Toggle} title="Sounds" hint="Chimes and alerts" checked=${values.sounds !== false} onChange=${(v) => { set('sounds', v); if (v) chime(); }} />
    <//>`;
}
