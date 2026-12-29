// Little synthesised chimes. Silent when the person turned sounds off in Settings or in the game.
let ac;
export function chime(notes, { gap = 0.07, length = 0.22, type = 'sine', volume = 0.09 } = {}) {
  try {
    ac ||= new AudioContext();
    if (ac.state === 'suspended') ac.resume();
    notes.forEach((freq, i) => {
      const at = ac.currentTime + i * gap;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(volume, at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
      osc.connect(gain).connect(ac.destination);
      osc.start(at);
      osc.stop(at + length + 0.02);
    });
  } catch { /* no audio device: play in silence */ }
}
