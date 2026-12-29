/** Small building blocks shared by the Settings sections. */
import { html, useState, useEffect, useRef, cls } from '@os/ui';

export const Group = ({ title, hint, children, class: c }) => html`<section class=${cls('settings-group', c)}>
  ${title && html`<h3>${title}</h3>`}${hint && html`<p class="muted small">${hint}</p>`}${children}</section>`;

/** A row with a title, an explanation and a control on the right. */
export const Row = ({ title, hint, children }) => html`<div class="settings-row">
  <div class="grow"><div class="settings-row-title">${title}</div>${hint && html`<div class="muted small">${hint}</div>`}</div>${children}</div>`;

/** A whole row that toggles one boolean. */
export const Toggle = ({ title, hint, checked, onChange }) => html`<label class="settings-row switch">
  <span class="grow"><span class="settings-row-title">${title}</span>${hint && html`<span class="muted small">${hint}</span>`}</span>
  <input type="checkbox" aria-label=${title} checked=${!!checked} onChange=${(e) => onChange(e.target.checked)} /></label>`;

/** One choice out of a few, shown as tiles or swatches. options: [{ id, name, ... }] */
export const Choices = ({ label, value, options, onPick, class: c, children }) => html`
  <div class=${cls('settings-choices', c)} role="radiogroup" aria-label=${label}>
    ${options.map((o) => html`<button type="button" key=${o.id} role="radio" aria-checked=${value === o.id} aria-label=${o.name} title=${o.name}
      class=${cls('settings-choice', value === o.id && 'active')} onClick=${() => onPick(o.id)}>${children(o)}</button>`)}
  </div>`;

/** Loads data now and then every few seconds. Returns [data, reload, error]. Never touches inputs. */
export function useLoad(load, every = 0) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const alive = useRef(true);
  const reload = () => load().then(
    (d) => { if (alive.current) { setData(d); setError(''); } },
    (e) => { if (alive.current) setError(e.message); },
  );
  useEffect(() => {
    alive.current = true;
    reload();
    const timer = every && setInterval(reload, every);
    return () => { alive.current = false; clearInterval(timer); };
  }, []);
  return [data, reload, error];
}

export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

/** A short two-note chime, synthesised on the spot. */
export function chime() {
  try {
    const audio = new AudioContext();
    for (const [frequency, delay] of [[660, 0], [990, 0.13]]) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      const start = audio.currentTime + delay;
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.12, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.5);
      osc.connect(gain).connect(audio.destination);
      osc.start(start);
      osc.stop(start + 0.55);
    }
    setTimeout(() => audio.close(), 900);
  } catch (e) { console.warn('No sound:', e.message); }
}
