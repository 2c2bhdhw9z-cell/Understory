// Playback: one <audio> element, a queue of file ids, shuffle and repeat, and an analyser for the visualiser.

const shuffled = (list) => {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

/**
 * urlOf(id) gives the file's address, or null when it is gone.
 * onChange() is called whenever something visible changes.
 */
export function createPlayer({ urlOf, onChange, onError }) {
  const audio = new Audio();
  audio.preload = 'auto';
  let actx = null;
  let analyser = null;
  const s = { queue: [], index: -1, shuffle: false, repeat: 'off', order: [] };
  let loaded = null; // the id in the audio element
  let failures = 0;

  /** The order in which queue positions play. Shuffle keeps the current song first. */
  function reorder() {
    const all = s.queue.map((_, i) => i);
    s.order = s.shuffle ? (s.index >= 0 ? [s.index, ...shuffled(all.filter((i) => i !== s.index))] : shuffled(all)) : all;
  }

  function connect() {
    // Before the first click (a restored queue) Chrome refuses an AudioContext and warns in the console.
    if (!actx && navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    if (!actx) {
      actx = new AudioContext();
      analyser = actx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.75;
      actx.createMediaElementSource(audio).connect(analyser);
      analyser.connect(actx.destination);
    }
    if (actx.state === 'suspended') actx.resume().catch(() => {});
  }

  function load(time = 0) {
    const id = s.queue[s.index];
    const url = id && urlOf(id);
    if (!url) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      loaded = null;
      return false;
    }
    if (loaded !== id) {
      loaded = id;
      audio.src = url;
    }
    try { audio.currentTime = time; } catch {}
    return true;
  }

  function start() {
    connect();
    audio.play().catch((e) => { if (e.name !== 'AbortError' && e.name !== 'NotSupportedError') onError(e.message); });
  }

  const place = () => s.order.indexOf(s.index);
  const neighbour = (d) => {
    const at = place() + d;
    if (at >= 0 && at < s.order.length) return s.order[at];
    if (s.repeat === 'all' && s.order.length) return s.order[(at + s.order.length) % s.order.length];
    return null;
  };

  const player = {
    audio,
    state: s,
    get id() { return s.queue[s.index] ?? null; },
    get playing() { return !audio.paused; },
    get time() { return audio.currentTime || 0; },
    get duration() { return Number.isFinite(audio.duration) ? audio.duration : 0; },
    get hasNext() { return neighbour(1) !== null; },
    get analyser() { return analyser; },

    /** Replace the queue and start at position `at`. */
    playList(ids, at = 0) {
      s.queue = ids.slice();
      s.index = s.queue.length ? Math.max(0, Math.min(at, s.queue.length - 1)) : -1;
      reorder();
      loaded = null;
      if (load()) start();
      onChange();
    },
    jump(index) {
      s.index = index;
      if (s.shuffle) reorder();
      if (load()) start();
      onChange();
    },
    toggle() {
      if (!audio.paused) audio.pause();
      else if (s.index >= 0 && (loaded === s.queue[s.index] || load())) {
        if (audio.ended) audio.currentTime = 0;
        start();
      }
      onChange();
    },
    next(auto = false) {
      let to = neighbour(1);
      if (to === null) {
        // The end of the queue: stop there, ready to start over.
        if (auto) { audio.pause(); audio.currentTime = 0; onChange(); }
        return;
      }
      if (s.shuffle && place() === s.order.length - 1) {
        // A new round of shuffle gets a new order, not starting with the song just heard.
        s.order = shuffled(s.queue.map((_, i) => i));
        if (s.order.length > 1 && s.order[0] === s.index) s.order.push(s.order.shift());
        to = s.order[0];
      }
      s.index = to;
      const wasPlaying = auto || !audio.paused;
      if (load() && wasPlaying) start();
      onChange();
    },
    previous() {
      const to = neighbour(-1);
      // Past the first seconds, "previous" means "again from the top".
      if (audio.currentTime > 3 || to === null) {
        audio.currentTime = 0;
      } else {
        const wasPlaying = !audio.paused;
        s.index = to;
        if (load() && wasPlaying) start();
      }
      onChange();
    },
    seek(t) {
      if (player.duration) audio.currentTime = Math.max(0, Math.min(player.duration - 0.05, t));
      onChange();
    },
    setShuffle(on) { s.shuffle = on; reorder(); onChange(); },
    setRepeat(mode) { s.repeat = mode; onChange(); },

    add(ids, next = false) {
      const at = next && s.index >= 0 ? s.index + 1 : s.queue.length;
      s.queue.splice(at, 0, ...ids);
      if (s.index < 0 && s.queue.length) { s.index = 0; load(); }
      reorder();
      if (next && s.shuffle && s.index >= 0) {
        // "Play next" wins over shuffle for these songs.
        const wanted = ids.map((_, i) => at + i);
        s.order = [s.index, ...wanted, ...s.order.filter((i) => i !== s.index && !wanted.includes(i))];
      }
      onChange();
    },
    remove(index) {
      const current = index === s.index;
      const wasPlaying = !audio.paused;
      s.queue.splice(index, 1);
      if (index < s.index) s.index -= 1;
      else if (current) {
        if (s.index >= s.queue.length) s.index = s.queue.length - 1;
        loaded = null;
        if (load() && wasPlaying) start();
      }
      reorder();
      onChange();
    },
    move(from, to) {
      if (to < 0 || to >= s.queue.length) return;
      const current = s.index;
      const [id] = s.queue.splice(from, 1);
      s.queue.splice(to, 0, id);
      if (current === from) s.index = to;
      else if (from < current && to >= current) s.index -= 1;
      else if (from > current && to <= current) s.index += 1;
      reorder();
      onChange();
    },
    clear() {
      s.queue = [];
      s.index = -1;
      s.order = [];
      load();
      onChange();
    },
    /** Restores a saved queue without playing. */
    restore({ queue = [], index = -1, time = 0 }) {
      s.queue = queue.slice();
      s.index = index >= 0 && index < queue.length ? index : queue.length ? 0 : -1;
      reorder();
      if (s.index >= 0) load(time);
      onChange();
    },
    /** Drops songs whose file no longer exists. */
    prune(exists) {
      if (s.queue.every(exists)) return;
      for (let i = s.queue.length - 1; i >= 0; i--) if (!exists(s.queue[i])) player.remove(i);
    },
    dispose() {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      actx?.close().catch(() => {});
    },
  };

  audio.addEventListener('ended', () => {
    if (s.repeat === 'one') { audio.currentTime = 0; start(); } else player.next(true);
  });
  for (const ev of ['play', 'pause', 'timeupdate', 'durationchange', 'seeked']) audio.addEventListener(ev, onChange);
  audio.addEventListener('playing', () => { failures = 0; });
  audio.addEventListener('error', () => {
    if (!loaded) return;
    onError('This file could not be played.');
    loaded = null;
    failures += 1;
    // Skip over a broken file, but never loop over a queue of broken files.
    if (failures < s.queue.length && player.hasNext) player.next(true);
    else onChange();
  });
  return player;
}
