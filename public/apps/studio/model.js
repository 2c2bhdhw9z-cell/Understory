// The song document (saved as /Music/*.song) and the note arithmetic around it.
import { DRUMS, PRESETS } from './synth.js';

// ASCII sharps and flats: the music symbols are missing from many fonts and showed as blanks.
export const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
export const SCALES = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
  'minor pentatonic': [0, 3, 5, 7, 10],
  'major pentatonic': [0, 2, 4, 7, 9],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  'harmonic minor': [0, 2, 3, 5, 7, 8, 11],
  blues: [0, 3, 5, 6, 7, 10],
};
export const PATTERNS = ['A', 'B', 'C', 'D'];
export const MAX_SLOTS = 32;

export const noteName = (midi) => NOTE_NAMES[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
export const inScale = (midi, root, scale) => SCALES[scale].includes((((midi - root) % 12) + 12) % 12);

/** Note number of the n-th step of the scale, counting from the root in the given octave. */
export function degreeToMidi(n, root, scale, octave) {
  const s = SCALES[scale];
  return 12 * (octave + 1) + root + 12 * Math.floor(n / s.length) + s[((n % s.length) + s.length) % s.length];
}

/**
 * Rows of the melody grid, highest first: two octaves from the root, limited to the scale when locked.
 * Notes already in the pattern always get a row, so nothing can hide.
 */
export function gridRows(song, octave, notes = []) {
  const low = 12 * (octave + 1) + song.root;
  const rows = new Set();
  for (let m = low; m <= low + 24; m++) if (!song.lock || inScale(m, song.root, song.scale)) rows.add(m);
  for (const n of notes) rows.add(n.midi);
  return [...rows].sort((a, b) => b - a);
}

/** levels holds the hits that differ from normal: {'kick:4': 'accent' | 'soft'}. */
export const emptyPattern = (steps = 16) => ({ steps, drums: Object.fromEntries(DRUMS.map((d) => [d.id, []])), notes: [], levels: {} });
export const isEmptyPattern = (p) => !p.notes.some((n) => n.step < p.steps) && !Object.values(p.drums).some((hits) => hits.some((s) => s < p.steps));

const track = (volume) => ({ volume, mute: false, solo: false });

export function newSong(name = 'Untitled') {
  return {
    format: 'understory.song',
    version: 1,
    name,
    tempo: 96,
    swing: 0,
    volume: 0.85,
    root: 9,
    scale: 'minor',
    lock: true,
    preset: 'Fern Pluck',
    synth: { ...PRESETS['Fern Pluck'] },
    fx: { delayMix: 0.25, delaySteps: 3, delayFeedback: 0.35, reverbMix: 0.25, reverbSize: 1.8 },
    tracks: { ...Object.fromEntries(DRUMS.map((d) => [d.id, track(0.8)])), synth: track(0.8) },
    patterns: Object.fromEntries(PATTERNS.map((id) => [id, emptyPattern()])),
    arrangement: ['A'],
    ambience: { on: false, rain: 0.4, birds: 0.5, wind: 0.3 },
  };
}

/** A starting groove, only loaded when asked for. */
export function starterSong(song) {
  const s = structuredClone(song);
  s.tempo = 92;
  s.swing = 0.12;
  const A = emptyPattern(16);
  Object.assign(A.drums, { kick: [0, 7, 8, 10], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], wood: [3, 11], shaker: [1, 5, 9, 13] });
  const n = (step, degree, len = 2) => ({ step, midi: degreeToMidi(degree, s.root, s.scale, 4), len });
  A.notes = [n(0, 0), n(3, 2), n(6, 4), n(8, 7, 3), n(12, 4), n(14, 2)];
  const B = structuredClone(A);
  B.drums.clap = [4, 12];
  B.drums.openhat = [14];
  B.drums.tom = [15];
  B.notes = [n(0, 3), n(3, 5), n(6, 7), n(8, 6, 4), n(12, 4, 4)];
  s.patterns.A = A;
  s.patterns.B = B;
  s.arrangement = ['A', 'A', 'B', 'A'];
  return s;
}

const num = (v, lo, hi, fallback) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);

/** Reads a saved song, repairing anything missing or out of range. Throws on files that are not songs. */
export function parseSong(text) {
  let raw;
  try { raw = JSON.parse(text); } catch { throw new Error('This file is not a Studio song.'); }
  if (!raw || raw.format !== 'understory.song') throw new Error('This file is not a Studio song.');
  return normalizeSong(raw);
}

export function normalizeSong(raw) {
  const base = newSong(typeof raw.name === 'string' ? raw.name : 'Untitled');
  const s = { ...base };
  s.tempo = Math.round(num(raw.tempo, 50, 220, base.tempo));
  s.swing = num(raw.swing, 0, 0.6, 0);
  s.volume = num(raw.volume, 0, 1, base.volume);
  s.root = Math.round(num(raw.root, 0, 11, base.root));
  s.scale = SCALES[raw.scale] ? raw.scale : base.scale;
  s.lock = raw.lock !== false;
  s.preset = typeof raw.preset === 'string' ? raw.preset : base.preset;
  const preset = PRESETS[s.preset] || base.synth;
  s.synth = { ...preset };
  if (raw.synth) {
    const r = raw.synth;
    if (['sine', 'triangle', 'square', 'sawtooth'].includes(r.wave)) s.synth.wave = r.wave;
    const ranges = { attack: [0.002, 2], decay: [0.01, 3], sustain: [0, 1], release: [0.02, 4], cutoff: [80, 12000], resonance: [0.1, 18], filterEnv: [0, 1], detune: [0, 50], sub: [0, 1], octave: [-2, 2] };
    for (const [k, [lo, hi]] of Object.entries(ranges)) s.synth[k] = num(r[k], lo, hi, s.synth[k]);
  }
  const fx = raw.fx || {};
  s.fx = {
    delayMix: num(fx.delayMix, 0, 1, base.fx.delayMix),
    delaySteps: num(fx.delaySteps, 1, 8, base.fx.delaySteps),
    delayFeedback: num(fx.delayFeedback, 0, 0.85, base.fx.delayFeedback),
    reverbMix: num(fx.reverbMix, 0, 1, base.fx.reverbMix),
    reverbSize: num(fx.reverbSize, 0.3, 4, base.fx.reverbSize),
  };
  s.tracks = {};
  for (const [id, t] of Object.entries(base.tracks)) {
    const r = raw.tracks?.[id] || {};
    s.tracks[id] = { volume: num(r.volume, 0, 1, t.volume), mute: !!r.mute, solo: !!r.solo };
  }
  s.patterns = {};
  for (const id of PATTERNS) {
    const r = raw.patterns?.[id] || {};
    const p = emptyPattern(r.steps === 32 ? 32 : 16);
    for (const d of DRUMS) p.drums[d.id] = [...new Set((r.drums?.[d.id] || []).filter((x) => Number.isInteger(x) && x >= 0 && x < 32))];
    for (const [hit, level] of Object.entries(r.levels || {})) if (level === 'accent' || level === 'soft') p.levels[hit] = level;
    p.notes = (Array.isArray(r.notes) ? r.notes : [])
      .filter((n) => n && Number.isInteger(n.step) && n.step >= 0 && n.step < 32 && Number.isInteger(n.midi) && n.midi >= 12 && n.midi <= 120)
      .map((n) => ({ step: n.step, midi: n.midi, len: Math.round(num(n.len, 1, 32, 1)) }));
    s.patterns[id] = p;
  }
  const arr = (Array.isArray(raw.arrangement) ? raw.arrangement : []).filter((x) => PATTERNS.includes(x)).slice(0, MAX_SLOTS);
  s.arrangement = arr.length ? arr : ['A'];
  const a = raw.ambience || {};
  s.ambience = { on: !!a.on, rain: num(a.rain, 0, 1, 0.4), birds: num(a.birds, 0, 1, 0.5), wind: num(a.wind, 0, 1, 0.3) };
  return s;
}

/** Seconds one pass of these pattern ids takes. */
export const lengthOf = (song, ids) => ids.reduce((sum, id) => sum + song.patterns[id].steps, 0) * (60 / song.tempo / 4);
