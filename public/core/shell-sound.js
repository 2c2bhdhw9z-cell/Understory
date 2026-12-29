/** Quiet synthesised interface sounds (WebAudio). Silent when the `sounds` setting is off. */
import { settings } from './state.js';

let audio = null;
let actedAt = -Infinity;
for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => { actedAt = performance.now(); }, { capture: true, passive: true });
export const actedWithin = (ms) => performance.now() - actedAt < ms;

// Each note: frequency, optional glide target, start offset, length, loudness, waveform.
const SOUNDS = {
  open: [{ f: 392, dur: 0.12 }, { f: 587, at: 0.05, dur: 0.16 }],
  close: [{ f: 494, dur: 0.09 }, { f: 330, at: 0.045, dur: 0.13 }],
  minimize: [{ f: 520, to: 260, dur: 0.14, gain: 0.035 }],
  maximize: [{ f: 300, to: 600, dur: 0.12, gain: 0.035 }],
  snap: [{ f: 660, dur: 0.05, type: 'triangle', gain: 0.035 }, { f: 440, at: 0.035, dur: 0.06, type: 'triangle', gain: 0.03 }],
  switch: [{ f: 523, to: 784, dur: 0.11, gain: 0.03 }],
  toggle: [{ f: 880, dur: 0.05, type: 'triangle', gain: 0.03 }],
  copy: [{ f: 1047, dur: 0.06, gain: 0.03 }, { f: 1397, at: 0.04, dur: 0.07, gain: 0.025 }],
  notify: [{ f: 988, dur: 0.18, gain: 0.05 }, { f: 1319, at: 0.11, dur: 0.26, gain: 0.04 }],
  lock: [{ f: 294, dur: 0.12 }, { f: 196, at: 0.08, dur: 0.2 }],
};

function play(ac, { f, to, at = 0, dur = 0.09, gain = 0.045, type = 'sine' }) {
  const start = ac.currentTime + at;
  const osc = ac.createOscillator();
  const vol = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(f, start);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, start + dur);
  vol.gain.setValueAtTime(0.0001, start);
  vol.gain.exponentialRampToValueAtTime(gain, start + 0.008);
  vol.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(vol).connect(ac.destination);
  osc.start(start);
  osc.stop(start + dur + 0.02);
}

export function sound(name) {
  // Browsers only allow audio after the person has interacted with the page.
  if (actedAt < 0 || !SOUNDS[name] || !settings.get('sounds', true)) return;
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') audio.resume();
    for (const note of SOUNDS[name]) play(audio, note);
  } catch (e) {
    console.warn('Sound unavailable:', e.message);
  }
}
