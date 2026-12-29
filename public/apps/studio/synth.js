// Every sound is made here from oscillators and noise; nothing is sampled.
// Each function takes a BaseAudioContext, so live playing and WAV export share one code path.

export const DRUMS = [
  { id: 'kick', name: 'Kick', verb: 0.05, delay: 0 },
  { id: 'snare', name: 'Snare', verb: 0.35, delay: 0 },
  { id: 'clap', name: 'Clap', verb: 0.5, delay: 0 },
  { id: 'hat', name: 'Closed hat', verb: 0.1, delay: 0 },
  { id: 'openhat', name: 'Open hat', verb: 0.2, delay: 0 },
  { id: 'tom', name: 'Tom', verb: 0.3, delay: 0 },
  { id: 'wood', name: 'Wood block', verb: 0.45, delay: 0.35 },
  { id: 'shaker', name: 'Shaker', verb: 0.2, delay: 0 },
];

/** Synth sounds. octave shifts the whole voice; partial adds a second oscillator at a frequency ratio. */
export const PRESETS = {
  'Fern Pluck': { wave: 'triangle', attack: 0.004, decay: 0.28, sustain: 0.05, release: 0.25, cutoff: 2600, resonance: 2, filterEnv: 0.5, detune: 8, sub: 0, octave: 0 },
  'Moss Pad': { wave: 'sawtooth', attack: 0.35, decay: 0.6, sustain: 0.7, release: 0.9, cutoff: 900, resonance: 0.8, filterEnv: 0.25, detune: 16, sub: 0.2, octave: 0 },
  'Owl Bass': { wave: 'square', attack: 0.008, decay: 0.2, sustain: 0.55, release: 0.12, cutoff: 380, resonance: 6, filterEnv: 0.6, detune: 4, sub: 0.7, octave: -1 },
  'Firefly Bells': { wave: 'sine', attack: 0.002, decay: 1.1, sustain: 0, release: 0.9, cutoff: 9000, resonance: 0.5, filterEnv: 0, detune: 0, sub: 0, octave: 1, partial: 2.76 },
  'Reed Lead': { wave: 'sawtooth', attack: 0.04, decay: 0.2, sustain: 0.8, release: 0.15, cutoff: 3000, resonance: 4, filterEnv: 0.2, detune: 6, sub: 0, octave: 0 },
  'Rain Keys': { wave: 'triangle', attack: 0.01, decay: 0.7, sustain: 0.3, release: 0.45, cutoff: 4200, resonance: 0.7, filterEnv: 0.1, detune: 5, sub: 0.15, octave: 0 },
};

export const midiToFreq = (midi) => 440 * 2 ** ((midi - 69) / 12);

/** Small seeded generator, so noise, reverb and birds are the same on every render. */
export function seeded(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

const noiseCache = new WeakMap();
function noiseBuffer(ctx) {
  let buf = noiseCache.get(ctx);
  if (!buf) {
    const rnd = seeded(7);
    buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1;
    noiseCache.set(ctx, buf);
  }
  return buf;
}

function gainNode(ctx, value = 1) {
  const g = ctx.createGain();
  g.gain.value = value;
  return g;
}

function filterNode(ctx, type, freq, q = 0.7) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  return f;
}

/** A gain that rises to peak and decays to silence. */
function envelope(ctx, out, t, peak, attack, decay) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  g.connect(out);
  return g;
}

function noiseSource(ctx, t, length, rate = 1) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx);
  src.loop = true;
  src.playbackRate.value = rate;
  src.start(t, (t * 0.37) % 1.5);
  src.stop(t + length);
  return src;
}

function osc(ctx, type, freq, t, length) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  o.start(t);
  o.stop(t + length);
  return o;
}

/** Plays one drum hit. Returns a choke(time) function for voices that can be cut off. */
export function playDrum(ctx, out, id, t, vel = 1) {
  if (id === 'kick') {
    const o = osc(ctx, 'sine', 160, t, 0.5);
    o.frequency.exponentialRampToValueAtTime(46, t + 0.13);
    o.connect(envelope(ctx, out, t, 1.1 * vel, 0.003, 0.45));
    const click = osc(ctx, 'triangle', 1100, t, 0.03);
    click.frequency.exponentialRampToValueAtTime(200, t + 0.02);
    click.connect(envelope(ctx, out, t, 0.3 * vel, 0.001, 0.02));
  } else if (id === 'snare') {
    const hp = filterNode(ctx, 'highpass', 1400);
    noiseSource(ctx, t, 0.25).connect(hp);
    hp.connect(envelope(ctx, out, t, 0.6 * vel, 0.002, 0.18));
    const o = osc(ctx, 'triangle', 210, t, 0.15);
    o.frequency.exponentialRampToValueAtTime(150, t + 0.1);
    o.connect(envelope(ctx, out, t, 0.55 * vel, 0.002, 0.1));
  } else if (id === 'clap') {
    const bp = filterNode(ctx, 'bandpass', 1300, 1.1);
    noiseSource(ctx, t, 0.35).connect(bp);
    [0, 0.012, 0.025].forEach((d) => bp.connect(envelope(ctx, out, t + d, 0.9 * vel, 0.001, 0.014)));
    bp.connect(envelope(ctx, out, t + 0.034, 0.75 * vel, 0.002, 0.2));
  } else if (id === 'hat' || id === 'openhat') {
    const open = id === 'openhat';
    const hp = filterNode(ctx, 'highpass', 7600, 0.9);
    noiseSource(ctx, t, open ? 0.45 : 0.08).connect(hp);
    const choke = gainNode(ctx, 1);
    choke.connect(out);
    hp.connect(envelope(ctx, choke, t, (open ? 0.34 : 0.4) * vel, 0.001, open ? 0.38 : 0.05));
    return (at) => choke.gain.setTargetAtTime(0, at, 0.01);
  } else if (id === 'tom') {
    const o = osc(ctx, 'sine', 190, t, 0.4);
    o.frequency.exponentialRampToValueAtTime(92, t + 0.25);
    o.connect(envelope(ctx, out, t, 0.8 * vel, 0.003, 0.32));
  } else if (id === 'wood') {
    const bp = filterNode(ctx, 'bandpass', 880, 5);
    bp.connect(envelope(ctx, out, t, 0.9 * vel, 0.001, 0.07));
    osc(ctx, 'square', 880, t, 0.09).connect(bp);
    osc(ctx, 'sine', 1320, t, 0.05).connect(envelope(ctx, out, t, 0.18 * vel, 0.001, 0.035));
  } else if (id === 'shaker') {
    const bp = filterNode(ctx, 'bandpass', 5600, 1.6);
    noiseSource(ctx, t, 0.16, 1.3).connect(bp);
    bp.connect(envelope(ctx, out, t, 0.45 * vel, 0.022, 0.085));
  }
  return null;
}

/**
 * Starts a synth note. Returns release(time). With a known duration, call release straight away
 * with start + duration; a held key calls it when the key comes up.
 */
export function startNote(ctx, out, p, midi, t, vel = 0.8) {
  const freq = midiToFreq(midi + 12 * (p.octave || 0));
  const attack = Math.max(0.002, p.attack);
  const decay = Math.max(0.01, p.decay);
  const peak = 0.26 * vel;
  const hold = Math.max(0.0001, peak * p.sustain);

  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(peak, t + attack);
  amp.gain.setTargetAtTime(hold, t + attack, decay / 3);

  const lp = filterNode(ctx, 'lowpass', p.cutoff, p.resonance);
  if (p.filterEnv > 0) {
    const top = Math.min(18000, p.cutoff + p.filterEnv * 6000);
    lp.frequency.setValueAtTime(p.cutoff, t);
    lp.frequency.linearRampToValueAtTime(top, t + attack);
    lp.frequency.setTargetAtTime(p.cutoff + (top - p.cutoff) * p.sustain, t + attack, decay / 3);
  }
  lp.connect(amp);
  amp.connect(out);

  const oscillators = [];
  const add = (type, f, level, cents = 0) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = cents;
    const g = gainNode(ctx, level);
    o.connect(g);
    g.connect(lp);
    o.start(t);
    oscillators.push(o);
  };
  add(p.wave, freq, p.detune ? 0.7 : 1, -p.detune / 2);
  if (p.detune) add(p.wave, freq, 0.7, p.detune / 2);
  if (p.sub > 0) add('sine', freq / 2, p.sub);
  if (p.partial && freq * p.partial < 18000) add('sine', freq * p.partial, 0.28);

  let released = false;
  return (at) => {
    if (released) return;
    released = true;
    const release = Math.max(0.02, p.release);
    const when = Math.max(at, t + 0.02);
    // Work out where the envelope is at that moment, so the release starts without a click.
    let level;
    if (when <= t + attack) level = peak * ((when - t) / attack);
    else level = hold + (peak - hold) * Math.exp(-(when - t - attack) / (decay / 3));
    amp.gain.cancelScheduledValues(when);
    amp.gain.setValueAtTime(Math.max(0.0001, level), when);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + release);
    for (const o of oscillators) o.stop(when + release + 0.02);
  };
}

function impulse(ctx, seconds) {
  const rnd = seeded(11);
  const length = Math.max(1, Math.round(ctx.sampleRate * seconds));
  const buf = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < length; i++) d[i] = (rnd() * 2 - 1) * (1 - i / length) ** 3.2;
  }
  return buf;
}

/**
 * The mixing desk: one channel per drum plus the synth, a delay and a reverb send, and a limiter.
 * Returns channel inputs and apply(song) to set levels and effects.
 */
export function createMix(ctx, destination = ctx.destination) {
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -8;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.18;
  limiter.connect(destination);
  const master = gainNode(ctx, 0.9);
  master.connect(limiter);

  const delayIn = gainNode(ctx, 1);
  const delay = ctx.createDelay(2);
  const feedback = gainNode(ctx, 0.35);
  const damp = filterNode(ctx, 'lowpass', 3200);
  const delayOut = gainNode(ctx, 0.3);
  delayIn.connect(delay);
  delay.connect(damp);
  damp.connect(feedback);
  feedback.connect(delay);
  damp.connect(delayOut);
  delayOut.connect(master);

  const verbIn = gainNode(ctx, 1);
  const verb = ctx.createConvolver();
  const verbOut = gainNode(ctx, 0.25);
  verbIn.connect(verb);
  verb.connect(verbOut);
  verbOut.connect(master);

  const channels = {};
  for (const t of [...DRUMS, { id: 'synth', verb: 0.6, delay: 1 }]) {
    const input = gainNode(ctx, 0.8);
    input.connect(master);
    if (t.verb) { const s = gainNode(ctx, t.verb); input.connect(s); s.connect(verbIn); }
    if (t.delay) { const s = gainNode(ctx, t.delay); input.connect(s); s.connect(delayIn); }
    channels[t.id] = input;
  }

  let verbSize = 0;
  const set = (param, value) => {
    if (ctx.state === 'running') param.setTargetAtTime(value, ctx.currentTime, 0.02);
    else param.value = value;
  };

  return {
    channels,
    master,
    ambienceIn: master,
    apply(song) {
      const anySolo = Object.values(song.tracks).some((t) => t.solo);
      for (const [id, input] of Object.entries(channels)) {
        const t = song.tracks[id];
        set(input.gain, t.mute || (anySolo && !t.solo) ? 0 : t.volume);
      }
      set(master.gain, song.volume);
      const fx = song.fx;
      set(delay.delayTime, Math.min(1.9, (fx.delaySteps * 60) / song.tempo / 4));
      set(feedback.gain, Math.min(0.85, fx.delayFeedback));
      set(delayOut.gain, fx.delayMix);
      set(verbOut.gain, fx.reverbMix);
      if (fx.reverbSize !== verbSize) {
        verbSize = fx.reverbSize;
        verb.buffer = impulse(ctx, verbSize);
      }
    },
  };
}

/**
 * The forest layer: rain, wind and birds. Continuous beds are looping noise; drops and chirps are
 * scheduled in slices with schedule(from, to).
 */
export function createAmbience(ctx, out, seed = 3) {
  const rnd = seeded(seed);
  const t0 = ctx.currentTime;
  const loop = (rate) => {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(ctx);
    src.loop = true;
    src.playbackRate.value = rate;
    src.start(t0);
    return src;
  };

  const rain = gainNode(ctx, 0);
  const rainSrc = loop(0.93);
  const rainHp = filterNode(ctx, 'highpass', 900);
  const rainLp = filterNode(ctx, 'lowpass', 6500);
  rainSrc.connect(rainHp);
  rainHp.connect(rainLp);
  rainLp.connect(rain);
  rain.connect(out);
  const drops = gainNode(ctx, 0);
  drops.connect(out);

  const wind = gainNode(ctx, 0);
  const gust = gainNode(ctx, 0.7);
  const windSrc = loop(0.61);
  const windBp = filterNode(ctx, 'bandpass', 420, 1.4);
  windSrc.connect(windBp);
  windBp.connect(gust);
  gust.connect(wind);
  wind.connect(out);
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.11;
  const sweep = gainNode(ctx, 190);
  const swell = gainNode(ctx, 0.3);
  lfo.connect(sweep);
  sweep.connect(windBp.frequency);
  lfo.connect(swell);
  swell.connect(gust.gain);
  lfo.start(t0);

  const birds = gainNode(ctx, 0);
  birds.connect(out);

  let levels = { rain: 0, birds: 0, wind: 0 };
  let nextDrop = t0;
  let nextBird = t0 + 0.4;
  let chirps = 0;

  function chirp(at) {
    const base = 2100 + rnd() * 2200;
    const count = 2 + Math.floor(rnd() * 4);
    const gap = 0.09 + rnd() * 0.08;
    const up = rnd() > 0.4;
    for (let i = 0; i < count; i++) {
      const t = at + i * gap;
      const o = osc(ctx, 'sine', base * (up ? 0.86 : 1.18), t, 0.09);
      o.frequency.exponentialRampToValueAtTime(base * (up ? 1.2 : 0.82), t + 0.07);
      o.connect(envelope(ctx, birds, t, 0.5, 0.012, 0.06));
    }
    chirps += 1;
  }

  return {
    get chirps() { return chirps; },
    setLevels(next) {
      levels = next;
      const now = ctx.currentTime;
      rain.gain.setTargetAtTime(next.rain * 0.16, now, 0.1);
      drops.gain.setTargetAtTime(next.rain * 0.2, now, 0.1);
      wind.gain.setTargetAtTime(next.wind * 0.55, now, 0.1);
      birds.gain.setTargetAtTime(next.birds * 0.22, now, 0.1);
    },
    schedule(from, to) {
      if (nextDrop < from) nextDrop = from;
      if (nextBird < from) nextBird = from + rnd();
      while (nextDrop < to) {
        if (levels.rain > 0) {
          const o = osc(ctx, 'sine', 1400 + rnd() * 2600, nextDrop, 0.035);
          o.connect(envelope(ctx, drops, nextDrop, 0.2 + rnd() * 0.5, 0.002, 0.028));
        }
        nextDrop += 0.025 + rnd() * 0.16;
      }
      while (nextBird < to) {
        if (levels.birds > 0) chirp(nextBird);
        nextBird += 1.1 + rnd() * 3.2;
      }
    },
    stop() {
      for (const s of [rainSrc, windSrc, lfo]) s.stop();
      for (const g of [rain, drops, wind, birds]) g.disconnect();
    },
  };
}
