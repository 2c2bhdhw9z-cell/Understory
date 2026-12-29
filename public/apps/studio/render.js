// Turns a song into audio samples with an OfflineAudioContext, and samples into a 16-bit WAV file.
import { createAmbience, createMix, playDrum, startNote } from './synth.js';

export const stepSeconds = (song) => 60 / song.tempo / 4;

/** Schedules one grid step of a pattern at time t. Swing pushes every second sixteenth later. */
export function scheduleStep(ctx, mix, song, pattern, step, t, state) {
  const sd = stepSeconds(song);
  const at = t + (step % 2 ? song.swing * sd : 0);
  for (const [id, hits] of Object.entries(pattern.drums)) {
    if (!hits.includes(step) || state.skip?.delete(`${step}:${id}`)) continue;
    // A closed hat cuts off a ringing open hat, as on a real kit.
    if (id === 'hat' && state.openHat) { state.openHat(at); state.openHat = null; }
    const level = pattern.levels?.[`${id}:${step}`];
    const choke = playDrum(ctx, mix.channels[id], id, at, level === 'accent' ? 1.45 : level === 'soft' ? 0.35 : step % 4 === 0 ? 1 : 0.82);
    if (id === 'openhat') state.openHat = choke;
  }
  for (const n of pattern.notes) {
    if (n.step !== step || state.skip?.delete(`${step}:${n.midi}`)) continue;
    const length = Math.min(n.len, pattern.steps - step) * sd;
    startNote(ctx, mix.channels.synth, song.synth, n.midi, at, 0.8)(at + length * 0.95);
  }
  return at;
}

/** Renders the given pattern ids one after another, with a tail for the echoes. */
export async function renderSong(song, ids, { sampleRate = 44100, tail = 2, ambience = song.ambience.on } = {}) {
  const sd = stepSeconds(song);
  const body = ids.reduce((sum, id) => sum + song.patterns[id].steps, 0) * sd;
  const ctx = new OfflineAudioContext(2, Math.ceil((body + tail) * sampleRate), sampleRate);
  const mix = createMix(ctx);
  mix.apply(song);
  if (ambience) {
    const a = createAmbience(ctx, mix.ambienceIn);
    a.setLevels(song.ambience);
    a.schedule(0, body + tail);
  }
  const state = {};
  let t = 0;
  for (const id of ids) {
    const p = song.patterns[id];
    for (let step = 0; step < p.steps; step++) scheduleStep(ctx, mix, song, p, step, t + step * sd, state);
    t += p.steps * sd;
  }
  return ctx.startRendering();
}

export function encodeWav(buffer) {
  const channels = Math.min(2, buffer.numberOfChannels);
  const frames = buffer.length;
  const bytes = frames * channels * 2;
  const out = new ArrayBuffer(44 + bytes);
  const v = new DataView(out);
  const text = (at, s) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };
  text(0, 'RIFF');
  v.setUint32(4, 36 + bytes, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, channels, true);
  v.setUint32(24, buffer.sampleRate, true);
  v.setUint32(28, buffer.sampleRate * channels * 2, true);
  v.setUint16(32, channels * 2, true);
  v.setUint16(34, 16, true);
  text(36, 'data');
  v.setUint32(40, bytes, true);
  const data = [];
  for (let c = 0; c < channels; c++) data.push(buffer.getChannelData(c));
  let at = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channels; c++) {
      const x = Math.max(-1, Math.min(1, data[c][i]));
      v.setInt16(at, x < 0 ? x * 0x8000 : x * 0x7fff, true);
      at += 2;
    }
  }
  return new Blob([out], { type: 'audio/wav' });
}
