// The drum grid, the melody grid and the playable keys.
import { html, useEffect, useRef, cls, Button, IconButton } from '@os/ui';
import { DRUMS } from './synth.js';
import { degreeToMidi, gridRows, inScale, noteName, SCALES } from './model.js';
import { isPhone, isTouch } from '/core/device.js';

/** Ends a drag wherever the pointer comes up. */
function useDragEnd(ref) {
  useEffect(() => {
    const end = () => { ref.current = null; };
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
    return () => { removeEventListener('pointerup', end); removeEventListener('pointercancel', end); };
  }, []);
}

const StepNumbers = ({ steps, playStep, label }) => html`
  <div class="studio-row studio-numbers">
    <div class="studio-head muted small">${label}</div>
    ${Array.from({ length: steps }, (_, s) => html`<div class=${cls('studio-num', s % 4 === 0 && 'beat', s === playStep && 'play')}>${s % 4 === 0 ? s / 4 + 1 : '·'}</div>`)}
  </div>`;

export function Mixer({ id, name, track, onTrack }) {
  return html`<div class="studio-mix">
    <button type="button" class=${cls('studio-ms', track.mute && 'on')} aria-pressed=${track.mute} title=${`Mute ${name}`} aria-label=${`Mute ${name}`} onClick=${() => onTrack(id, { mute: !track.mute })}>M</button>
    <button type="button" class=${cls('studio-ms', 'solo', track.solo && 'on')} aria-pressed=${track.solo} title=${`Solo ${name}`} aria-label=${`Solo ${name}`} onClick=${() => onTrack(id, { solo: !track.solo })}>S</button>
    <input class="studio-vol" type="range" min="0" max="1" step="0.01" value=${track.volume} title=${`${name} volume`} aria-label=${`${name} volume`}
      onInput=${(e) => onTrack(id, { volume: Number(e.target.value) }, 'vol-' + id)} />
  </div>`;
}

export function DrumGrid({ song, pattern, playStep, onStep, onTrack, onAudition, onMenu }) {
  const paint = useRef(null);
  const finger = useRef(false); // a finger toggles on tap, so that swiping can scroll the grid
  useDragEnd(paint);
  const anySolo = Object.values(song.tracks).some((t) => t.solo);
  return html`<div class="studio-grid" style=${`--steps:${pattern.steps}`} role="group" aria-label="Drum steps">
    <${StepNumbers} steps=${pattern.steps} playStep=${playStep} label=${isTouch() ? 'Tap, hold' : 'Keys 1–8 play'} />
    ${DRUMS.map((d, i) => {
      const t = song.tracks[d.id];
      const quiet = t.mute || (anySolo && !t.solo);
      return html`<div class=${cls('studio-row', quiet && 'quiet')} key=${d.id} data-track=${d.id} onContextMenu=${(e) => onMenu(e, d, e.target.dataset.step)}>
        <div class="studio-head">
          <button type="button" class="studio-name" title=${`Hear ${d.name} (key ${i + 1})`} onClick=${() => onAudition(d.id)}><kbd>${i + 1}</kbd><span class="ellipsis">${d.name}</span></button>
          <${Mixer} id=${d.id} name=${d.name} track=${t} onTrack=${onTrack} />
        </div>
        ${Array.from({ length: pattern.steps }, (_, s) => {
          const on = pattern.drums[d.id].includes(s);
          const level = on && pattern.levels?.[`${d.id}:${s}`];
          return html`<button type="button" key=${s} class=${cls('studio-cell', Math.floor(s / 4) % 2 && 'alt', on && 'on', level, s === playStep && 'play')} data-step=${s}
            aria-label=${`${d.name} step ${s + 1}`} aria-pressed=${on} title=${level ? (level === 'accent' ? 'Accent' : 'Soft') : undefined}
            onPointerDown=${(e) => {
              finger.current = e.pointerType === 'touch';
              if (e.button !== 0 || finger.current) return;
              paint.current = { on: !on, key: 'paint-' + Date.now() };
              onStep(d.id, s, !on, paint.current.key);
            }}
            onPointerEnter=${(e) => { if (paint.current && e.buttons & 1) onStep(d.id, s, paint.current.on, paint.current.key); }}
            onClick=${(e) => { if (e.detail === 0 || finger.current) onStep(d.id, s, !on); }}
            onKeyDown=${(e) => { if (on && (e.key === 'Delete' || e.key === 'Backspace')) onStep(d.id, s, false); }}></button>`;
        })}
      </div>`;
    })}
  </div>`;
}

export function MelodyGrid({ song, pattern, octave, playStep, onAdd, onLength, onRemove, onMenu }) {
  const drag = useRef(null);
  const finger = useRef(false);
  useDragEnd(drag);
  const scroller = useRef();
  const rows = gridRows(song, octave, pattern.notes.filter((n) => n.step < pattern.steps));
  const covering = (midi, s) => pattern.notes.find((n) => n.midi === midi && s >= n.step && s < n.step + n.len);
  return html`<div class="studio-grid studio-melody" ref=${scroller} style=${`--steps:${pattern.steps}`} role="group" aria-label="Melody notes">
    <${StepNumbers} steps=${pattern.steps} playStep=${playStep} label="" />
    ${rows.map((midi) => {
      const name = noteName(midi);
      const root = (((midi - song.root) % 12) + 12) % 12 === 0;
      return html`<div class=${cls('studio-row', root && 'root', !inScale(midi, song.root, song.scale) && 'outside')} key=${midi}>
        <div class="studio-head studio-pitch">${name}</div>
        ${Array.from({ length: pattern.steps }, (_, s) => {
          const n = covering(midi, s);
          return html`<button type="button" key=${s} class=${cls('studio-cell', Math.floor(s / 4) % 2 && 'alt', n && 'on', n && n.step === s && 'first', n && s === n.step + n.len - 1 && 'last', s === playStep && 'play')}
            aria-label=${`${name} step ${s + 1}`} aria-pressed=${!!n}
            onPointerDown=${(e) => {
              finger.current = e.pointerType === 'touch';
              if (e.button !== 0 || finger.current) return;
              if (n) { onRemove(n); return; }
              drag.current = { midi, step: s, key: 'draw-' + Date.now() };
              onAdd(midi, s, drag.current.key);
              // Touch screens keep the pointer on the first cell unless we let it go.
              e.target.releasePointerCapture?.(e.pointerId);
            }}
            onPointerEnter=${(e) => {
              const d = drag.current;
              if (d && e.buttons & 1 && d.midi === midi) onLength(midi, d.step, Math.max(1, s - d.step + 1), d.key);
            }}
            onClick=${(e) => { if (e.detail === 0 || finger.current) (n ? onRemove(n) : onAdd(midi, s)); }}
            onKeyDown=${(e) => { if (n && (e.key === 'Delete' || e.key === 'Backspace')) onRemove(n); }}
            onContextMenu=${(e) => { e.preventDefault(); if (n) onMenu(e, n); }}></button>`;
        })}
      </div>`;
    })}
  </div>`;
}

// Computer keys. Scale lock: the home row walks up the scale, the top row is one octave higher.
export const HOME = ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon', 'Quote'];
export const TOP = ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP'];
// Scale lock off: a piano, white keys on the home row and black keys above.
export const PIANO = ['KeyA', 'KeyW', 'KeyS', 'KeyE', 'KeyD', 'KeyF', 'KeyT', 'KeyG', 'KeyY', 'KeyH', 'KeyU', 'KeyJ', 'KeyK', 'KeyO', 'KeyL', 'KeyP', 'Semicolon'];
const keyLabel = (code) => (code ? code.replace('Key', '').replace('Semicolon', ';').replace('Quote', "'") : '');

export function keyToMidi(code, song, octave) {
  if (song.lock) {
    const home = HOME.indexOf(code);
    if (home >= 0) return degreeToMidi(home, song.root, song.scale, octave);
    const top = TOP.indexOf(code);
    if (top >= 0) return degreeToMidi(SCALES[song.scale].length + top, song.root, song.scale, octave);
    return null;
  }
  const i = PIANO.indexOf(code);
  return i < 0 ? null : 12 * (octave + 1) + i;
}

export function Keys({ song, octave, sounding, onOctave, onDown, onUp, onDrum }) {
  const len = SCALES[song.scale].length;
  const phone = isPhone(); // one octave of wider keys
  const keys = song.lock
    ? Array.from({ length: (phone ? len : len * 2) + 1 }, (_, i) => ({ midi: degreeToMidi(i, song.root, song.scale, octave), code: HOME[i] || TOP[i - len] }))
    : PIANO.slice(0, phone ? 13 : PIANO.length).map((code, i) => ({ midi: 12 * (octave + 1) + i, code, black: [1, 3, 6, 8, 10].includes(i % 12) }));
  const source = (e) => (e.pointerType === 'touch' ? 'touch-' + e.pointerId : 'pointer'); // fingers make chords
  // On a phone the sharps sit above and between the white keys.
  const place = (k, i) => {
    if (!phone || song.lock) return undefined;
    const white = keys.slice(0, i).filter((x) => !x.black).length;
    return k.black ? `grid-column:${white * 2} / span 2;grid-row:1` : `grid-column:${white * 2 + 1} / span 2;grid-row:2`;
  };
  const press = (e, midi) => {
    if (e.button !== 0) return;
    e.target.releasePointerCapture?.(e.pointerId);
    onDown(source(e), midi);
  };
  return html`<div class="studio-keys" data-no-longpress>
    <div class="studio-keys-bar">
      <${IconButton} icon="chevron-left" title="Octave down (Z)" size=${15} onClick=${() => onOctave(-1)} />
      <span class="small">Octave ${octave}</span>
      <${IconButton} icon="chevron-right" title="Octave up (X)" size=${15} onClick=${() => onOctave(1)} />
      <div class="studio-pads">
        ${DRUMS.map((d, i) => html`<button type="button" class="studio-pad" title=${`${d.name} (key ${i + 1})`} aria-label=${`Play ${d.name}`}
          onPointerDown=${(e) => { if (e.button === 0) onDrum(d.id); }} onClick=${(e) => { if (e.detail === 0) onDrum(d.id); }}><kbd>${i + 1}</kbd><span>${phone ? d.name.replace('Closed hat', 'Hat').split(' ')[0] : d.name}</span></button>`)}
      </div>
    </div>
    <div class=${cls('studio-board', !song.lock && 'piano')}>
      ${keys.map((k, i) => html`<button type="button" key=${i} class=${cls('studio-key', k.black && 'black', sounding.has(k.midi) && 'down', !song.lock && !inScale(k.midi, song.root, song.scale) && 'outside')}
        aria-label=${`Play ${noteName(k.midi)}`} data-midi=${k.midi} style=${place(k, i)}
        onPointerDown=${(e) => press(e, k.midi)}
        onPointerEnter=${(e) => { if (e.buttons & 1 && (e.pointerType === 'touch' || e.target.parentNode.contains(document.activeElement))) onDown(source(e), k.midi); }}
        onPointerUp=${(e) => onUp(source(e))} onPointerLeave=${(e) => onUp(source(e))} onPointerCancel=${(e) => onUp(source(e))}
        onClick=${(e) => { if (e.detail === 0) { onDown('tap', k.midi); setTimeout(() => onUp('tap'), 250); } }}>
        <span>${noteName(k.midi)}</span><kbd>${keyLabel(k.code)}</kbd></button>`)}
    </div>
  </div>`;
}
