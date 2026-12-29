// A soft three-note chime for alarms and timers, made with WebAudio. Silent when sounds are off.
let audio = null;

const context = () => {
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') audio.resume();
    return audio;
  } catch {
    return null;
  }
};

/** Browsers only let a page make sound after a click or key press, so wake the audio early. */
export const primeSound = () => { context(); };

export function chime() {
  const ac = context();
  if (!ac) return;
  for (const [i, f] of [659.25, 830.61, 987.77].entries()) {
    const start = ac.currentTime + i * 0.22;
    for (const [mult, level] of [[1, 0.16], [2, 0.04]]) {
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.frequency.value = f * mult;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(level, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.9);
      osc.connect(gain).connect(ac.destination);
      osc.start(start);
      osc.stop(start + 0.95);
    }
  }
}
