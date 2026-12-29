/** Short recordings for the demo's Music folder, synthesised here (no samples from anywhere). 16-bit mono WAV. */

const RATE = 22050;
const rng = (seed) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

function wav(samples) {
  const peak = samples.reduce((max, v) => Math.max(max, Math.abs(v)), 1e-6);
  const fade = RATE * 0.4;
  const out = Buffer.alloc(44 + samples.length * 2);
  out.write('RIFF', 0);
  out.writeUInt32LE(36 + samples.length * 2, 4);
  out.write('WAVEfmt ', 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20); // PCM
  out.writeUInt16LE(1, 22); // mono
  out.writeUInt32LE(RATE, 24);
  out.writeUInt32LE(RATE * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36);
  out.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => {
    const edge = Math.min(1, i / fade, (samples.length - 1 - i) / fade);
    out.writeInt16LE(Math.round((v / peak) * 0.82 * edge * 32767), 44 + i * 2);
  });
  return out;
}

const blank = (seconds) => new Float32Array(Math.round(seconds * RATE));

/** Adds a voice: fn(t) for `dur` seconds starting at `at`. */
function voice(out, at, dur, fn) {
  const start = Math.round(at * RATE);
  const n = Math.round(dur * RATE);
  for (let i = 0; i < n && start + i < out.length; i++) out[start + i] += fn(i / RATE, i / n);
}

/** A soft bell-like note. */
const bell = (out, at, midi, amp, dur = 2.2) => {
  const w = 2 * Math.PI * hz(midi);
  voice(out, at, dur, (t) => amp * Math.min(1, t / 0.02) * Math.exp(-t * 2.2) * (Math.sin(w * t) + 0.28 * Math.sin(2 * w * t) * Math.exp(-t * 3) + 0.12 * Math.sin(3.01 * w * t) * Math.exp(-t * 5)));
};

/** A plucked string (Karplus-Strong). */
function pluck(out, at, midi, amp, dur, r) {
  const period = Math.round(RATE / hz(midi));
  const ring = Float32Array.from({ length: period }, () => r() * 2 - 1);
  let k = 0;
  voice(out, at, dur, (t, done) => {
    const v = ring[k];
    ring[k] = (v + ring[(k + 1) % period]) * 0.4975;
    k = (k + 1) % period;
    return amp * v * (1 - done * done);
  });
}

/** Filtered noise: `smooth` near 1 gives a low rumble, near 0 a bright hiss. */
function noise(out, smooth, level, r, shape = () => 1) {
  let y = 0;
  for (let i = 0; i < out.length; i++) {
    y = y * smooth + (r() * 2 - 1) * (1 - smooth);
    out[i] += y * level * shape(i / RATE);
  }
}

function chirp(out, at, dur, from, to, amp, wobble = 0) {
  let phase = 0;
  voice(out, at, dur, (t, done) => {
    phase += (2 * Math.PI * (from + (to - from) * done + wobble * Math.sin(t * 190))) / RATE;
    return amp * Math.sin(Math.PI * done) ** 1.4 * (Math.sin(phase) + 0.15 * Math.sin(2 * phase));
  });
}

export function brookLullaby() {
  const out = blank(14);
  const r = rng(3);
  noise(out, 0.86, 0.34, r, (t) => 0.7 + 0.3 * Math.sin(t * 2.3) * Math.sin(t * 0.7));
  noise(out, 0.4, 0.035, r, (t) => 0.6 + 0.4 * Math.sin(t * 5.1));
  for (let i = 0; i < 90; i++) {
    const f = 420 + r() * 700;
    chirp(out, r() * 13.6, 0.03 + r() * 0.06, f, f * (1.3 + r() * 0.5), 0.025 + r() * 0.03);
  }
  const tune = [69, 72, 76, 74, 72, 69, 67, 64, 69, 72, 74, 76, 79, 76, 74, 72, 69];
  tune.forEach((midi, i) => bell(out, 0.4 + i * 0.75, midi, 0.14));
  [45, 41, 43, 45].forEach((midi, i) => bell(out, 0.4 + i * 3.1, midi, 0.16, 3.4));
  return wav(out);
}

export function dawnChorus() {
  const out = blank(12);
  const r = rng(17);
  noise(out, 0.97, 0.22, r, (t) => 0.6 + 0.4 * Math.sin(t * 0.9));
  // A great tit's "teacher", a wren's trill and a blackbird's falling phrase, taking turns.
  for (const at of [0.6, 4.4, 8.3]) for (let i = 0; i < 4; i++) { chirp(out, at + i * 0.34, 0.11, 4300, 4200, 0.2); chirp(out, at + i * 0.34 + 0.15, 0.13, 3150, 3050, 0.2); }
  for (const at of [2.5, 7.1, 10.4]) for (let i = 0; i < 16; i++) chirp(out, at + i * 0.065, 0.05, 5200 + (i % 3) * 380, 3900, 0.11);
  for (const at of [1.7, 5.9, 9.6]) [[2000, 2500], [2650, 2100], [1900, 2300], [2400, 1750]].forEach(([a, b], i) => chirp(out, at + i * 0.23, 0.2, a, b, 0.17, 60));
  for (let i = 0; i < 26; i++) chirp(out, r() * 11.5, 0.05 + r() * 0.06, 3600 + r() * 2400, 3200 + r() * 2600, 0.02 + r() * 0.05);
  return wav(out);
}

export function rainOnLeaves() {
  const out = blank(10);
  const r = rng(41);
  noise(out, 0.55, 0.26, r, (t) => 0.75 + 0.25 * Math.sin(t * 1.7));
  noise(out, 0.985, 0.55, r);
  for (let i = 0; i < 420; i++) {
    const at = r() * 9.9;
    const f = 900 + r() * 2600;
    const amp = 0.03 + r() ** 3 * 0.22;
    voice(out, at, 0.05, (t) => amp * Math.exp(-t * 110) * Math.sin(2 * Math.PI * f * t));
  }
  return wav(out);
}

export function willowWaltz() {
  const out = blank(15);
  const r = rng(59);
  const beat = 0.4;
  const bars = [[50, [62, 66, 69]], [45, [61, 64, 69]], [47, [62, 66, 71]], [43, [62, 67, 71]], [50, [62, 66, 69]], [43, [62, 67, 71]], [45, [61, 64, 67]], [50, [62, 66, 69]], [50, [62, 66, 69]]];
  const melody = [[78, 2], [76, 1], [73, 2], [76, 1], [74, 2], [78, 1], [79, 3], [78, 1], [76, 1], [74, 1], [71, 2], [74, 1], [73, 1], [76, 1], [79, 1], [74, 6]];
  bars.forEach(([bass, chord], bar) => {
    const t = 0.2 + bar * beat * 3;
    pluck(out, t, bass, 0.5, 1.4, r);
    for (const b of [1, 2]) for (const midi of chord) pluck(out, t + b * beat, midi, 0.14, 0.8, r);
  });
  let t = 0.2;
  for (const [midi, beats] of melody) {
    pluck(out, t, midi, 0.42, Math.max(1, beats * beat + 0.7), r);
    t += beats * beat;
  }
  return wav(out);
}
