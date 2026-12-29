// Sound design, song arrangement and the forest layer.
import { html, cls, Button, IconButton, Segmented, Switch } from '@os/ui';
import { PRESETS } from './synth.js';
import { MAX_SLOTS, PATTERNS, lengthOf } from './model.js';
import { isTouch } from '/core/device.js';

export const duration = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

export function Slider({ label, value, min, max, step = 0.01, show, onInput }) {
  return html`<label class="studio-slider"><span>${label}</span>
    <input type="range" min=${min} max=${max} step=${step} value=${value} aria-label=${label} onInput=${(e) => onInput(Number(e.target.value))} />
    <output>${show ? show(value) : Math.round(value * 100) + '%'}</output></label>`;
}

const seconds = (v) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`);

export function SoundPanel({ song, onPreset, onSynth, onFx, onTest }) {
  const s = song.synth;
  const fx = song.fx;
  const edited = JSON.stringify(PRESETS[song.preset]) !== JSON.stringify(s);
  const synth = (key) => (v) => onSynth(key, v);
  return html`<div class="studio-panels">
    <section class="studio-card">
      <h4>Synth sound</h4>
      <div class="studio-presets" role="group" aria-label="Presets">
        ${Object.keys(PRESETS).map((name) => html`<${Button} small active=${song.preset === name} aria-pressed=${song.preset === name} onClick=${() => onPreset(name)}>${name}<//>`)}
      </div>
      <div class="muted small">${edited ? `${song.preset}, edited. ${isTouch() ? 'Tap' : 'Click'} the preset to reset it.` : 'Change any control to make the sound your own. It is saved with the song.'}</div>
      <${Segmented} value=${s.wave} onChange=${synth('wave')} options=${[{ value: 'sine', label: 'Sine' }, { value: 'triangle', label: 'Triangle' }, { value: 'square', label: 'Square' }, { value: 'sawtooth', label: 'Saw' }]} />
      <${Button} small icon="play" onClick=${onTest}>Test sound<//>
    </section>
    <section class="studio-card">
      <h4>Envelope</h4>
      <${Slider} label="Attack" min="0.002" max="2" step="0.001" value=${s.attack} show=${seconds} onInput=${synth('attack')} />
      <${Slider} label="Decay" min="0.01" max="3" step="0.001" value=${s.decay} show=${seconds} onInput=${synth('decay')} />
      <${Slider} label="Sustain" min="0" max="1" value=${s.sustain} onInput=${synth('sustain')} />
      <${Slider} label="Release" min="0.02" max="4" step="0.001" value=${s.release} show=${seconds} onInput=${synth('release')} />
    </section>
    <section class="studio-card">
      <h4>Filter and tone</h4>
      <${Slider} label="Cutoff" min="80" max="12000" step="10" value=${s.cutoff} show=${(v) => `${Math.round(v)} Hz`} onInput=${synth('cutoff')} />
      <${Slider} label="Resonance" min="0.1" max="18" step="0.1" value=${s.resonance} show=${(v) => v.toFixed(1)} onInput=${synth('resonance')} />
      <${Slider} label="Filter sweep" min="0" max="1" value=${s.filterEnv} onInput=${synth('filterEnv')} />
      <${Slider} label="Detune" min="0" max="50" step="1" value=${s.detune} show=${(v) => `${v} ct`} onInput=${synth('detune')} />
      <${Slider} label="Sub octave" min="0" max="1" value=${s.sub} onInput=${synth('sub')} />
    </section>
    <section class="studio-card">
      <h4>Delay (synth and wood block)</h4>
      <${Slider} label="Delay mix" min="0" max="1" value=${fx.delayMix} onInput=${(v) => onFx('delayMix', v)} />
      <${Slider} label="Feedback" min="0" max="0.85" value=${fx.delayFeedback} onInput=${(v) => onFx('delayFeedback', v)} />
      <div class="studio-line"><span>Time</span><${Segmented} value=${fx.delaySteps} onChange=${(v) => onFx('delaySteps', v)} options=${[{ value: 1, label: '1/16' }, { value: 2, label: '1/8' }, { value: 3, label: '3/16' }, { value: 4, label: '1/4' }]} /></div>
      <h4>Reverb</h4>
      <${Slider} label="Reverb mix" min="0" max="1" value=${fx.reverbMix} onInput=${(v) => onFx('reverbMix', v)} />
      <${Slider} label="Room size" min="0.3" max="4" step="0.1" value=${fx.reverbSize} show=${(v) => `${v.toFixed(1)} s`} onInput=${(v) => onFx('reverbSize', v)} />
    </section>
  </div>`;
}

export function SongPanel({ song, songMode, playing, playSlot, editing, onPlaySong, onArrange, onEdit }) {
  const a = song.arrangement;
  const move = (i, d) => {
    const next = a.slice();
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onArrange(next);
  };
  return html`<div class="studio-song">
    <p class="muted">The song plays these patterns in order, then starts again. ${songMode ? '' : 'Play is looping one pattern at the moment.'}</p>
    ${!(songMode && playing) && html`<${Button} variant="primary" small icon="play" onClick=${onPlaySong}>Play the whole song<//>`}
    <ol class="studio-slots" aria-label="Arrangement">
      ${a.map((id, i) => html`<li class=${cls('studio-slot', playSlot === i && 'play', editing === id && 'editing')} key=${i}>
        <button type="button" class="studio-letter" title=${`Edit pattern ${id}`} aria-label=${`Slot ${i + 1}: pattern ${id}`} onClick=${() => onEdit(id)}>${id}</button>
        <div>
          <${IconButton} icon="chevron-left" size=${13} title=${`Move slot ${i + 1} left`} disabled=${i === 0} onClick=${() => move(i, -1)} />
          <${IconButton} icon="x" size=${13} title=${`Remove slot ${i + 1}`} disabled=${a.length === 1} onClick=${() => onArrange(a.filter((_, j) => j !== i))} />
          <${IconButton} icon="chevron-right" size=${13} title=${`Move slot ${i + 1} right`} disabled=${i === a.length - 1} onClick=${() => move(i, 1)} />
        </div>
      </li>`)}
    </ol>
    <div class="studio-line">
      <span>Add to the end</span>
      ${PATTERNS.map((id) => html`<${Button} small icon="plus" aria-label=${`Add pattern ${id}`} disabled=${a.length >= MAX_SLOTS} onClick=${() => onArrange([...a, id])}>${id}<//>`)}
    </div>
    <div class="muted small" data-testid="song-length">${a.length} ${a.length === 1 ? 'slot' : 'slots'} · ${duration(lengthOf(song, a))} at ${song.tempo} BPM${a.length >= MAX_SLOTS ? ` · ${MAX_SLOTS} is the most a song holds` : ''}</div>
  </div>`;
}

export function ForestPanel({ song, onAmbience }) {
  const a = song.ambience;
  return html`<div class="studio-forest">
    <${Switch} label="Forest ambience" checked=${a.on} onChange=${(on) => onAmbience('on', on)} />
    <p class="muted small">Rain, birds and wind, made by the synthesiser. Plays with or without the song, and goes into the WAV export while it is on.</p>
    <${Slider} label="Rain" min="0" max="1" value=${a.rain} onInput=${(v) => onAmbience('rain', v)} />
    <${Slider} label="Birds" min="0" max="1" value=${a.birds} onInput=${(v) => onAmbience('birds', v)} />
    <${Slider} label="Wind" min="0" max="1" value=${a.wind} onInput=${(v) => onAmbience('wind', v)} />
  </div>`;
}
