// Four short original pieces, composed here and rendered with the Studio synthesiser.
import { PRESETS } from '/apps/studio/synth.js';
import { newSong, emptyPattern, degreeToMidi } from '/apps/studio/model.js';
import { renderSong, encodeWav } from '/apps/studio/render.js';

/** notes: [step, scale degree, length] */
function pattern(song, steps, drums, notes, octave = 4) {
  const p = emptyPattern(steps);
  Object.assign(p.drums, drums);
  p.notes = notes.map(([step, degree, len = 2]) => ({ step, midi: degreeToMidi(degree, song.root, song.scale, octave), len }));
  return p;
}

function make(name, { tempo, root, scale, preset, swing = 0, ambience, fx }, build) {
  const s = newSong(name);
  Object.assign(s, { tempo, root, scale, preset, swing, synth: { ...PRESETS[preset] } });
  Object.assign(s.fx, fx);
  if (ambience) s.ambience = { on: true, rain: 0, birds: 0, wind: 0, ...ambience };
  build(s);
  return s;
}

const every = (from, gap, to = 32) => Array.from({ length: Math.ceil((to - from) / gap) }, (_, i) => from + i * gap);

export const SAMPLES = [
  () => make('Morning Dew', { tempo: 88, root: 0, scale: 'major pentatonic', preset: 'Fern Pluck', ambience: { birds: 0.55 }, fx: { delayMix: 0.35, reverbMix: 0.35 } }, (s) => {
    s.patterns.A = pattern(s, 32, { shaker: every(2, 4), wood: [12, 28] }, [[0, 0], [3, 2], [6, 4], [8, 5, 4], [14, 4], [16, 3], [19, 4], [22, 6], [24, 5, 6]]);
    s.patterns.B = pattern(s, 32, { shaker: every(2, 4), kick: [0, 16], wood: [12, 28] }, [[0, 7, 3], [4, 5], [6, 4], [8, 2, 6], [16, 4], [18, 5], [20, 7], [22, 8], [24, 5, 8]]);
    s.arrangement = ['A', 'B', 'A'];
  }),
  () => make('Owl Walk', { tempo: 100, root: 4, scale: 'minor pentatonic', preset: 'Owl Bass', swing: 0.18, fx: { delayMix: 0.12, reverbMix: 0.18 } }, (s) => {
    const groove = { kick: [0, 7, 10, 16, 23, 26], snare: [4, 12, 20, 28], hat: every(0, 2), openhat: [30] };
    const walk = [[0, 0, 3], [3, 0], [6, 2], [8, 3, 3], [11, 2], [14, 1], [16, 0, 3], [19, 0], [22, 4], [24, 3, 3], [28, 2], [30, 1]];
    s.patterns.A = pattern(s, 32, groove, walk, 3);
    s.patterns.B = pattern(s, 32, { ...groove, clap: [12, 28], tom: [29, 31] }, walk.map(([a, d, l]) => [a, d + 2, l]), 3);
    s.arrangement = ['A', 'A', 'B', 'A'];
  }),
  () => make('Rain on Ferns', { tempo: 70, root: 2, scale: 'dorian', preset: 'Moss Pad', ambience: { rain: 0.6, wind: 0.35 }, fx: { delayMix: 0.2, reverbMix: 0.55, reverbSize: 3 } }, (s) => {
    s.patterns.A = pattern(s, 32, {}, [[0, 0, 16], [0, 2, 16], [0, 4, 16], [16, 3, 16], [16, 5, 16], [16, 7, 16]]);
    s.patterns.B = pattern(s, 32, {}, [[0, -2, 16], [0, 2, 16], [0, 4, 16], [16, -1, 16], [16, 1, 16], [16, 3, 16]]);
    s.arrangement = ['A', 'B'];
  }),
  () => make('Firefly Waltz', { tempo: 112, root: 9, scale: 'minor', preset: 'Firefly Bells', fx: { delayMix: 0.4, delaySteps: 4, reverbMix: 0.45, reverbSize: 2.6 } }, (s) => {
    s.patterns.A = pattern(s, 32, { wood: [12, 28], shaker: every(4, 8) }, [[0, 0], [4, 2], [8, 4], [12, 7, 4], [16, 6], [20, 4], [24, 2, 6]]);
    s.patterns.B = pattern(s, 32, { wood: [12, 28], shaker: every(4, 8), kick: [0, 16] }, [[0, 3], [4, 5], [8, 7], [12, 9, 4], [16, 8], [20, 6], [24, 7, 8]]);
    s.arrangement = ['A', 'B', 'A'];
  }),
];

export async function renderSample(song) {
  return encodeWav(await renderSong(song, song.arrangement, { sampleRate: 32000, tail: 1.5 }));
}
