// Live playback: a look-ahead scheduler on top of the Web Audio clock, held notes and the forest layer.
import { createAmbience, createMix, playDrum, startNote } from './synth.js';
import { scheduleStep, stepSeconds } from './render.js';

export function createEngine(getSong, onPosition) {
  let ctx = null;
  let mix = null;
  let ambience = null;
  let ambienceTimer = null;
  let timer = null;
  let follow = { songMode: false, pattern: 'A' };
  let next = { time: 0, step: 0, slot: 0 };
  let queue = [];
  let heard = null; // the step that is sounding now
  let metronome = false;
  const state = { openHat: null, skip: new Set() };
  const held = new Set();

  function ensure() {
    if (!ctx) {
      ctx = new AudioContext({ latencyHint: 'interactive' });
      mix = createMix(ctx);
      mix.apply(getSong());
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  /** The metronome goes straight to the speakers: it is never part of the song or the export. */
  function click(at, accent) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = accent ? 1760 : 1175;
    g.gain.setValueAtTime(0.18, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.04);
    o.connect(g);
    g.connect(ctx.destination);
    o.start(at);
    o.stop(at + 0.05);
  }

  const idFor = (song) => (follow.songMode ? song.arrangement[next.slot % song.arrangement.length] : follow.pattern);

  function tick() {
    const song = getSong();
    const ahead = document.hidden ? 1.6 : 0.12; // hidden tabs only wake once a second
    if (next.time < ctx.currentTime - 0.3) next.time = ctx.currentTime + 0.02;
    while (next.time < ctx.currentTime + ahead) {
      const id = idFor(song);
      const pattern = song.patterns[id];
      if (next.step >= pattern.steps) next.step = 0;
      scheduleStep(ctx, mix, song, pattern, next.step, next.time, state);
      if (metronome && next.step % 4 === 0) click(next.time, next.step % 16 === 0);
      queue.push({ time: next.time, step: next.step, slot: follow.songMode ? next.slot % song.arrangement.length : null, pattern: id });
      next.time += stepSeconds(song);
      next.step += 1;
      if (next.step >= pattern.steps) {
        next.step = 0;
        if (follow.songMode) next.slot = (next.slot + 1) % song.arrangement.length;
      }
    }
    let moved = false;
    while (queue.length && queue[0].time <= ctx.currentTime) { heard = queue.shift(); moved = true; }
    if (moved) onPosition(heard);
  }

  const engine = {
    ensure,
    get playing() { return !!timer; },
    metronome(on) { metronome = on; },
    now: () => ctx?.currentTime || 0,

    play(opts) {
      ensure();
      follow = opts;
      engine.stop();
      next = { time: ctx.currentTime + 0.06, step: 0, slot: 0 };
      timer = setInterval(tick, 25);
      tick();
    },
    follow(opts) {
      if (opts.songMode !== follow.songMode) next.slot = 0;
      follow = opts;
    },
    stop() {
      clearInterval(timer);
      timer = null;
      queue = [];
      heard = null;
      state.skip.clear();
      onPosition(null);
    },

    /** The grid step closest to this instant, for recording. */
    nearestStep() {
      if (!timer) return null;
      const song = getSong();
      const base = heard || queue[0];
      if (!base) return null;
      const steps = song.patterns[base.pattern].steps;
      const late = Math.round((ctx.currentTime - base.time) / stepSeconds(song));
      const step = (((base.step + late) % steps) + steps) % steps;
      return { pattern: base.pattern, step };
    },
    /** A note just played by hand must not sound a second time when its step is reached. */
    skipOnce(step, what) {
      if (heard?.step !== step && !queue.some((q) => q.step === step)) state.skip.add(`${step}:${what}`);
    },

    /** Starts a note and returns the function that lets it go. */
    noteOn(midi) {
      ensure();
      const release = startNote(ctx, mix.channels.synth, getSong().synth, midi, ctx.currentTime + 0.004, 0.85);
      const off = () => { if (held.delete(off)) release(ctx.currentTime); };
      held.add(off);
      return off;
    },
    /** A note of fixed length, for auditioning. */
    ping(midi, length = 0.25) {
      const off = engine.noteOn(midi);
      setTimeout(off, length * 1000);
    },
    hit(id) {
      ensure();
      const at = ctx.currentTime + 0.004;
      if (id === 'hat' && state.openHat) { state.openHat(at); state.openHat = null; }
      const choke = playDrum(ctx, mix.channels[id], id, at);
      if (id === 'openhat') state.openHat = choke;
    },
    releaseAll() { for (const off of [...held]) off(); },
    /** Phones only let sound start from a finger lifting, not from it landing. */
    unlock() { ensure(); },

    /** Applies volume, mute, solo and effect settings at once. */
    update() {
      if (ctx) mix.apply(getSong());
    },
    ambience(levels) {
      if (!levels.on) {
        ambience?.stop();
        ambience = null;
        clearInterval(ambienceTimer);
        return;
      }
      ensure();
      if (!ambience) {
        ambience = createAmbience(ctx, mix.ambienceIn);
        ambienceTimer = setInterval(() => ambience?.schedule(ctx.currentTime, ctx.currentTime + 1.6), 400);
      }
      ambience.setLevels(levels);
      ambience.schedule(ctx.currentTime, ctx.currentTime + 1.6);
    },
    dispose() {
      clearInterval(timer);
      clearInterval(ambienceTimer);
      timer = null;
      engine.releaseAll();
      ctx?.close().catch(() => {});
    },
  };
  return engine;
}
