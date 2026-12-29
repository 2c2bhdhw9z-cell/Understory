// Music: plays the audio files in your Understory folders, with playlists, a queue and a visualiser.
import { html, render, useState, useEffect, useRef, useMemo, useCollection, usePref, cls, fmt, Button, IconButton, Icon, EmptyState, SearchBox, Segmented } from '@os/ui';
import { createPlayer } from './player.js';
import { isTouch } from '/core/device.js';
import { SAMPLES, renderSample } from './samples.js';

export const AUDIO = ['.wav', '.mp3', '.ogg', '.m4a', '.flac'];
const title = (file) => file.name.replace(/\.[^.]+$/, '');
const clock = (s) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '–:––');

/** All audio files, kept current as files come and go. */
function useLibrary(ctx) {
  const [files, setFiles] = useState(null);
  useEffect(() => {
    let timer = null;
    let alive = true;
    const read = () => ctx.fs.all().then((all) => {
      if (!alive) return;
      setFiles(all.filter((f) => f.type === 'file' && AUDIO.includes(ctx.paths.extname(f.name)))
        .sort((a, b) => title(a).localeCompare(title(b), undefined, { numeric: true })));
    }).catch((e) => ctx.toast(e.message));
    read();
    const off = ctx.fs.subscribe(() => { clearTimeout(timer); timer = setTimeout(read, 200); });
    return () => { alive = false; off(); clearTimeout(timer); };
  }, []);
  return files;
}

/** Song lengths, read once per file and remembered. */
function useDurations(ctx, files) {
  const [known, setKnown] = useState(() => ctx.prefs.get('durations', {}));
  const busy = useRef(false);
  useEffect(() => {
    if (!files || busy.current) return;
    const todo = files.filter((f) => known[f.id]?.[0] !== f.modified);
    if (!todo.length) return;
    busy.current = true;
    const probe = (f) => new Promise((done) => {
      const a = new Audio();
      a.preload = 'metadata';
      const finish = (v) => { a.removeAttribute('src'); a.load(); done(v); };
      a.onloadedmetadata = () => finish(Number.isFinite(a.duration) ? a.duration : null);
      a.onerror = () => finish(null);
      setTimeout(() => done(null), 5000);
      a.src = ctx.fs.url(f.path);
    });
    (async () => {
      const found = {};
      for (const f of todo) found[f.id] = [f.modified, await probe(f)];
      busy.current = false;
      setKnown((k) => {
        const next = { ...k, ...found };
        ctx.prefs.set('durations', next);
        return next;
      });
    })();
  }, [files, known]);
  return (f) => known[f.id]?.[1] ?? NaN;
}

/** Spectrum bars or the wave itself, drawn in the accent colour. */
function Visualiser({ player, playing, hidden, mode = 'bars', bars = 32, big = false }) {
  const ref = useRef();
  useEffect(() => {
    const canvas = ref.current;
    const g = canvas.getContext('2d');
    let frame = 0;
    let timer = 0;
    let data = null;
    const draw = () => {
      const a = player.analyser;
      const w = (canvas.width = canvas.clientWidth || 160);
      const h = (canvas.height = canvas.clientHeight || 36);
      g.clearRect(0, 0, w, h);
      g.fillStyle = g.strokeStyle = getComputedStyle(canvas).color;
      let level = 0;
      if (a) data ||= new Uint8Array(a.fftSize);
      if (mode === 'wave') {
        if (a) a.getByteTimeDomainData(data);
        g.lineWidth = 2;
        g.beginPath();
        for (let x = 0; x <= w; x += 2) {
          const v = data && playing ? (data[Math.floor((x / w) * (data.length - 1))] - 128) / 128 : 0;
          level = Math.max(level, Math.abs(v));
          g[x ? 'lineTo' : 'moveTo'](x, h / 2 - v * h * 0.48);
        }
        g.stroke();
      } else {
        if (a) a.getByteFrequencyData(data);
        // Most of the sound sits low, so the bars give the low frequencies more room.
        const bin = (i) => Math.floor((i / bars) ** 1.7 * 230) + i;
        for (let i = 0; i < bars; i++) {
          let v = 0;
          if (data && playing) for (let k = bin(i); k < bin(i + 1); k++) v = Math.max(v, data[k] / 255);
          level += v / bars;
          const bh = Math.max(2, v * h);
          g.fillRect((i * w) / bars, h - bh, w / bars - 2, bh);
        }
      }
      canvas.dataset.level = level.toFixed(3);
      if (!playing) return;
      if (hidden()) timer = setTimeout(draw, 500);
      else frame = requestAnimationFrame(draw);
    };
    draw();
    return () => { cancelAnimationFrame(frame); clearTimeout(timer); };
  }, [playing, mode, bars]);
  return html`<canvas class=${cls('music-viz', big && 'big')} ref=${ref} role="img" aria-label=${big ? 'Large visualiser' : 'Visualiser'}></canvas>`;
}

function Music({ ctx }) {
  const files = useLibrary(ctx);
  const [playlists, lists] = useCollection(ctx, 'playlists');
  const durationOf = useDurations(ctx, files);
  const [view, setView] = usePref(ctx, 'view', 'library');
  const [sort, setSort] = usePref(ctx, 'sort', 'name');
  const [query, setQuery] = useState('');
  const [, setTick] = useState(0);
  const [working, setWorking] = useState('');
  const [dropping, setDropping] = useState(false);
  const [vizMode, setVizMode] = usePref(ctx, 'viz', 'bars');
  const [over_, setOver] = useState(null); // where a dragged song would land
  const dragged = useRef(null);
  const [seeking, setSeeking] = useState(null);
  const [volume, setVolume] = useState(() => ctx.prefs.get('volume', 0.8));
  const [muted, setMuted] = useState(() => ctx.prefs.get('muted', false));
  const byId = useRef(new Map());
  const restored = useRef(false);
  const upload = useRef();
  const wanted = useRef(ctx.args.path || null);
  const lastSaved = useRef({ what: '', at: 0 });

  const playerRef = useRef(null);
  if (!playerRef.current) {
    playerRef.current = createPlayer({
      urlOf: (id) => { const f = byId.current.get(id); return f ? ctx.fs.url(f.path) : null; },
      onChange: () => setTick((n) => n + 1),
      onError: (m) => ctx.toast(m),
    });
  }
  const player = playerRef.current;
  const st = player.state;
  if (files) byId.current = new Map(files.map((f) => [f.id, f]));

  const session = () => ({ queue: st.queue, index: st.index, time: player.time });
  const remember = () => { if (restored.current) ctx.prefs.set('session', session()); };

  useEffect(() => {
    player.audio.volume = volume;
    player.audio.muted = muted;
    ctx.prefs.set('volume', volume);
    ctx.prefs.set('muted', muted);
  }, [volume, muted]);

  useEffect(() => {
    player.setShuffle(ctx.prefs.get('shuffle', false));
    player.setRepeat(ctx.prefs.get('repeat', 'off'));
    const save = () => remember();
    // The shell has already sent changed preferences when this runs on the way out, so send them ourselves.
    const leave = () => {
      remember();
      const all = ['volume', 'muted', 'shuffle', 'repeat', 'view', 'sort', 'viz', 'durations', 'session'].map((k) => [k, ctx.prefs.get(k)]);
      ctx.api.put('/api/prefs/music', Object.fromEntries(all)).catch(() => {});
    };
    addEventListener('pagehide', leave);
    player.audio.addEventListener('pause', save);
    return () => { removeEventListener('pagehide', leave); save(); player.audio.removeEventListener('pause', save); player.dispose(); };
  }, []);

  // Keep the place across reloads: a new queue or song is saved at once, the second every few seconds.
  useEffect(() => {
    if (!restored.current) return;
    const what = `${st.index}:${st.queue.join()}`;
    if (player.playing && what === lastSaved.current.what && Date.now() - lastSaved.current.at < 3000) return;
    lastSaved.current = { what, at: Date.now() };
    remember();
  });

  const filesRef = useRef(files);
  filesRef.current = files;
  /** Plays a file opened from elsewhere, with the rest of its folder queued around it. */
  const playPath = (path) => {
    const all = filesRef.current;
    const f = all?.find((x) => x.path === path);
    if (!f) return false;
    const folder = ctx.paths.dirname(path);
    const around = all.filter((x) => ctx.paths.dirname(x.path) === folder).map((x) => x.id);
    player.playList(around, around.indexOf(f.id));
    return true;
  };

  useEffect(() => {
    if (!files) return;
    if (!restored.current) {
      restored.current = true;
      if (!(wanted.current && playPath(wanted.current))) {
        const s = ctx.prefs.get('session', null);
        if (s) {
          const queue = s.queue.filter((id) => byId.current.has(id));
          const id = s.queue[s.index];
          const index = queue.indexOf(id);
          player.restore({ queue, index, time: index >= 0 ? s.time : 0 });
        }
      }
      wanted.current = null;
      return;
    }
    player.prune((id) => byId.current.has(id));
    if (wanted.current && playPath(wanted.current)) wanted.current = null;
  }, [files]);

  useEffect(() => ctx.onArgs((a) => {
    if (a.path) {
      // A file that only just appeared is played as soon as the library has it.
      wanted.current = playPath(a.path) ? null : a.path;
    } else if (a.collection === 'playlists' && a.id) setView('list:' + a.id);
  }), []);
  useEffect(() => { if (ctx.args.collection === 'playlists' && ctx.args.id) setView('list:' + ctx.args.id); }, []);

  const current = player.id ? byId.current.get(player.id) : null;
  const [unlocks, setUnlocks] = useState(0);
  useEffect(() => ctx.on('unlocked', () => setUnlocks((n) => n + 1)), []);
  useEffect(() => {
    ctx.setTitle(current ? title(current) : '');
    if (navigator.mediaSession && window.MediaMetadata) {
      // The system shows this outside the page, so a song that starts while the screen is locked goes unnamed.
      const locked = document.body.classList.contains('locked');
      navigator.mediaSession.metadata = current ? new MediaMetadata({ title: locked ? 'Music' : title(current), artist: 'Understory' }) : null;
    }
  }, [current?.id, current?.name, unlocks]);

  const playlist = view.startsWith('list:') ? playlists?.find((p) => 'list:' + p.id === view) : null;
  const shownView = view.startsWith('list:') && playlists && !playlist ? 'library' : view;
  const tracks = useMemo(() => {
    if (!files) return [];
    let list;
    if (shownView === 'queue') list = st.queue.map((id) => byId.current.get(id)).filter(Boolean);
    else if (playlist) list = playlist.tracks.map((id) => byId.current.get(id)).filter(Boolean);
    else list = sort === 'new' ? files.slice().sort((a, b) => b.created - a.created) : files;
    const q = query.trim().toLowerCase();
    return q ? list.filter((f) => f.path.toLowerCase().includes(q)) : list;
  }, [files, shownView, playlist, query, sort, st.queue.join()]);

  // ---------------------------------------------------------------- playlists and file actions

  const newPlaylist = async (ids = []) => {
    const name = (await ctx.prompt('Playlist name', { title: 'New playlist', ok: 'Create' }))?.trim();
    if (!name) return;
    const made = await lists.create({ name, tracks: ids });
    setView('list:' + made.id);
  };
  const addTo = async (list, id) => {
    if (list.tracks.includes(id)) { ctx.toast(`Already in ${list.name}`); return; }
    await lists.update(list.id, { tracks: [...list.tracks, id] });
    ctx.toast(`Added to ${list.name}`);
  };
  const setTracks = (list, next) => lists.update(list.id, { tracks: next }).catch((e) => ctx.toast(e.message));
  const renamePlaylist = async (list) => {
    const name = (await ctx.prompt('Playlist name', { title: 'Rename playlist', value: list.name, ok: 'Rename' }))?.trim();
    if (name) lists.update(list.id, { name });
  };
  const deletePlaylist = async (list) => {
    if (!(await ctx.confirm(`Delete the playlist “${list.name}”? The songs stay in your files.`, { title: 'Delete playlist?', ok: 'Delete', danger: true }))) return;
    await lists.remove(list.id);
    setView('library');
  };
  const trash = async (file) => {
    try {
      const gone = await ctx.fs.trash(file.path);
      ctx.toast(`Moved “${title(file)}” to the Trash`, { action: 'Undo', onAction: () => ctx.fs.restore(gone?.id || file.id).catch((e) => ctx.toast(e.message)) });
    } catch (e) { ctx.toast(e.message); }
  };

  const rename = async (file) => {
    const ext = file.name.slice(file.name.lastIndexOf('.'));
    const name = (await ctx.prompt('Song name', { title: 'Rename file', value: title(file), ok: 'Rename' }))?.trim();
    if (!name || name === title(file)) return;
    if (name.includes('/')) { ctx.toast('A name cannot contain “/”.'); return; }
    ctx.fs.move(file.path, ctx.paths.join(ctx.paths.dirname(file.path), name + ext)).catch((e) => ctx.toast(e.message));
  };

  /** Where row i sits in the queue or playlist `ids`; the same song can be in there twice. */
  const position = (ids, i) => {
    let skip = tracks.slice(0, i).filter((f) => f.id === tracks[i].id).length;
    return ids.findIndex((id) => id === tracks[i].id && skip-- === 0);
  };

  const playTrack = (i) => {
    if (shownView === 'queue') player.jump(position(st.queue, i));
    else player.playList(tracks.map((f) => f.id), i);
  };

  const menu = (e, file, i) => {
    e.preventDefault();
    const items = [
      { label: 'Play', icon: 'play', onClick: () => playTrack(i) },
      { label: 'Play next', icon: 'skip-forward', onClick: () => player.add([file.id], true) },
      { label: 'Add to queue', icon: 'plus', onClick: () => player.add([file.id]) },
      'separator',
      ...(playlists || []).map((p) => ({ label: `Add to “${p.name}”`, icon: 'list', onClick: () => addTo(p, file.id) })),
      { label: 'Add to new playlist…', icon: 'plus', onClick: () => newPlaylist([file.id]) },
      'separator',
    ];
    const at = shownView === 'queue' ? position(st.queue, i) : playlist ? position(playlist.tracks, i) : -1;
    if (shownView === 'queue') {
      items.push(
        { label: 'Move up', icon: 'arrow-up', disabled: at <= 0, onClick: () => player.move(at, at - 1) },
        { label: 'Move down', icon: 'arrow-down', disabled: at >= st.queue.length - 1, onClick: () => player.move(at, at + 1) },
        { label: 'Remove from queue', icon: 'x', onClick: () => player.remove(at) },
      );
    } else if (playlist) {
      const swap = (d) => { const next = playlist.tracks.slice(); [next[at], next[at + d]] = [next[at + d], next[at]]; setTracks(playlist, next); };
      items.push(
        { label: 'Move up', icon: 'arrow-up', disabled: at <= 0, onClick: () => swap(-1) },
        { label: 'Move down', icon: 'arrow-down', disabled: at >= playlist.tracks.length - 1, onClick: () => swap(1) },
        { label: 'Remove from playlist', icon: 'x', onClick: () => setTracks(playlist, playlist.tracks.filter((_, j) => j !== at)) },
      );
    }
    items.push(
      { label: 'Rename file…', icon: 'pencil', onClick: () => rename(file) },
      { label: 'Download', icon: 'download', onClick: () => Object.assign(document.createElement('a'), { href: ctx.fs.url(file.path, { download: true }), download: file.name }).click() },
      { label: 'Show in Files', icon: 'folder-open', onClick: () => ctx.openApp('files', { path: ctx.paths.dirname(file.path) }) },
      { label: 'Move file to Trash', icon: 'trash-2', danger: true, onClick: () => trash(file) },
    );
    ctx.contextMenu(e, items);
  };

  // ---------------------------------------------------------------- bringing music in

  const addFiles = async (list) => {
    const good = [...list].filter((f) => AUDIO.includes(ctx.paths.extname(f.name)));
    const skipped = list.length - good.length;
    if (!good.length) { ctx.toast(`Only audio files can go here (${AUDIO.join(', ')})`); return; }
    let done = 0;
    for (const file of good) {
      setWorking(`Adding ${file.name}…`);
      const ext = ctx.paths.extname(file.name);
      const base = file.name.slice(0, file.name.length - ext.length);
      for (let n = 1; n <= 50; n++) {
        try {
          await ctx.fs.write(`/Music/${n === 1 ? base : `${base} (${n})`}${file.name.slice(-ext.length)}`, file, { overwrite: false });
          done += 1;
          break;
        } catch (e) {
          if (e.status !== 409) { ctx.toast(`${file.name}: ${e.message}`); break; }
        }
      }
    }
    setWorking('');
    ctx.toast(`Added ${done} ${done === 1 ? 'song' : 'songs'} to Music${skipped ? `; ${skipped} other ${skipped === 1 ? 'file was' : 'files were'} skipped` : ''}`);
  };

  const composing = useRef(false);
  const addSamples = async () => {
    if (composing.current) return;
    composing.current = true;
    setWorking('Composing sample tracks…');
    let made = 0;
    try {
      for (let i = 0; i < SAMPLES.length; i++) {
        const song = SAMPLES[i]();
        const path = `/Music/${song.name}.wav`;
        if (await ctx.fs.exists(path)) continue;
        setWorking(`Composing “${song.name}” (${i + 1} of ${SAMPLES.length})…`);
        await ctx.fs.write(path, await renderSample(song), { overwrite: false });
        made += 1;
      }
      ctx.toast(made ? `Composed ${made} sample ${made === 1 ? 'track' : 'tracks'} into Music` : 'The sample tracks are already in Music');
    } catch (e) {
      ctx.toast('Could not add the samples: ' + e.message);
    }
    composing.current = false;
    setWorking('');
  };

  const drop = (e) => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    setDropping(false);
    addFiles(e.dataTransfer.files);
  };
  const over = (e) => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    setDropping(true);
  };

  // ---------------------------------------------------------------- transport

  const playPause = () => {
    if (st.index < 0) { if (tracks.length) player.playList(tracks.map((f) => f.id), 0); return; }
    player.toggle();
  };
  const toggleShuffle = () => { player.setShuffle(!st.shuffle); ctx.prefs.set('shuffle', st.shuffle); };
  const cycleRepeat = () => {
    const mode = { off: 'all', all: 'one', one: 'off' }[st.repeat];
    player.setRepeat(mode);
    ctx.prefs.set('repeat', mode);
  };

  const live = useRef({});
  live.current = { playPause, toggleShuffle, cycleRepeat };
  useEffect(() => {
    const el = ctx.window.el;
    const down = (e) => {
      if (e.altKey || e.target.matches?.('input:not([type=range]), textarea, select')) return;
      const onRange = e.target.matches?.('input[type=range]');
      const mod = e.ctrlKey || e.metaKey;
      const api = live.current;
      if (e.code === 'Space') api.playPause();
      else if (e.key === 'ArrowRight' && mod) player.next();
      else if (e.key === 'ArrowLeft' && mod) player.previous();
      else if (mod || onRange) return;
      else if (e.key === 'ArrowRight') player.seek(player.time + 5);
      else if (e.key === 'ArrowLeft') player.seek(player.time - 5);
      else if (e.key === 'ArrowUp') setVolume((v) => Math.min(1, +(v + 0.05).toFixed(2)));
      else if (e.key === 'ArrowDown') setVolume((v) => Math.max(0, +(v - 0.05).toFixed(2)));
      else if (e.key === 'm') setMuted((v) => !v);
      else if (e.key === 's') api.toggleShuffle();
      else if (e.key === 'r') api.cycleRepeat();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    const up = (e) => { if (e.code === 'Space') e.preventDefault(); };
    el.addEventListener('keydown', down);
    el.addEventListener('keyup', up);
    if (navigator.mediaSession) {
      const set = (name, fn) => { try { navigator.mediaSession.setActionHandler(name, fn); } catch {} };
      set('play', () => live.current.playPause());
      set('pause', () => live.current.playPause());
      set('nexttrack', () => player.next());
      set('previoustrack', () => player.previous());
    }
    return () => {
      el.removeEventListener('keydown', down);
      el.removeEventListener('keyup', up);
      if (navigator.mediaSession) for (const n of ['play', 'pause', 'nexttrack', 'previoustrack']) { try { navigator.mediaSession.setActionHandler(n, null); } catch {} }
    };
  }, []);

  // A row or button that vanishes would otherwise take the keyboard with it.
  useEffect(() => { if (ctx.window.isFocused() && document.activeElement === document.body) ctx.window.el.focus({ preventScroll: true }); });

  const duration = player.duration;
  const time = seeking ?? player.time;
  const sampleButton = html`<${Button} small icon="sparkles" disabled=${!!working} onClick=${addSamples}>Add sample tracks<//>`;
  const uploadButton = html`<${Button} small icon="upload" disabled=${!!working} onClick=${() => upload.current.click()}>Upload<//>`;
  const heading = shownView === 'now' ? 'Now playing' : shownView === 'queue' ? 'Queue' : playlist ? playlist.name : 'Library';
  const isHidden = () => ctx.window.el.classList.contains('hidden');
  const upNext = st.order.slice(st.order.indexOf(st.index) + 1, st.order.indexOf(st.index) + 4).map((i) => [i, byId.current.get(st.queue[i])]).filter(([, f]) => f);

  // Songs can be dragged onto a playlist, or up and down inside the queue and playlists.
  const sortable = !query && (shownView === 'queue' || !!playlist);
  const TRACK = 'application/x-understory-track';
  const carries = (e) => e.dataTransfer.types.includes(TRACK) && dragged.current;
  const dragRow = (e, file, i) => {
    dragged.current = { id: file.id, i };
    e.dataTransfer.setData(TRACK, file.id);
    e.dataTransfer.effectAllowed = 'copyMove';
  };
  const endDrag = () => { dragged.current = null; setOver(null); };
  const dropRow = (e, i) => {
    if (!sortable || !carries(e)) return;
    e.preventDefault();
    const { i: from } = dragged.current;
    endDrag();
    if (shownView === 'queue') player.move(from, i);
    else {
      const next = playlist.tracks.slice();
      const [moved] = next.splice(position(playlist.tracks, from), 1);
      next.splice(position(playlist.tracks, i), 0, moved);
      setTracks(playlist, next);
    }
  };
  const dropOnList = (e, list) => {
    if (!carries(e)) return;
    e.preventDefault();
    const { id } = dragged.current;
    endDrag();
    addTo(list, id);
  };
  /** Delete takes a song out of the queue or playlist; in the Library it moves the file to the Trash (with Undo). */
  const rowKey = (e, file, i) => {
    if (e.key !== 'Delete') return;
    e.preventDefault();
    if (shownView === 'library') trash(file);
    else if (!sortable) return;
    else if (shownView === 'queue') player.remove(i);
    else {
      const at = position(playlist.tracks, i);
      setTracks(playlist, playlist.tracks.filter((_, j) => j !== at));
    }
  };

  return html`<div class=${cls('app music', dropping && 'dropping')} data-state=${player.playing ? 'playing' : current ? 'paused' : 'idle'} data-track=${current ? title(current) : ''} data-time=${player.time.toFixed(2)}
    onDragOver=${over} onDragLeave=${(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDropping(false); }} onDrop=${drop}>
    <div class="app-row">
      <nav class="sidebar music-side">
        <button type="button" class=${cls('side-item', shownView === 'library' && 'active')} onClick=${() => setView('library')}><${Icon} name="music" size=${15} /><span class="grow ellipsis">Library</span><span class="count">${files?.length ?? ''}</span></button>
        <button type="button" class=${cls('side-item', shownView === 'queue' && 'active')} onClick=${() => setView('queue')}><${Icon} name="list" size=${15} /><span class="grow ellipsis">Queue</span><span class="count">${st.queue.length}</span></button>
        <button type="button" class=${cls('side-item', shownView === 'now' && 'active')} onClick=${() => setView('now')}><${Icon} name="activity" size=${15} /><span class="grow ellipsis">Now playing</span></button>
        <div class="side-title">Playlists</div>
        ${(playlists || []).slice().sort((a, b) => a.name.localeCompare(b.name)).map((p) => html`<button type="button" key=${p.id} class=${cls('side-item', shownView === 'list:' + p.id && 'active', over_ === p.id && 'over')} onClick=${() => setView('list:' + p.id)} title=${`${p.name} (drop songs here, right-click for more)`}
          onDragOver=${(e) => { if (carries(e)) { e.preventDefault(); setOver(p.id); } }} onDragLeave=${() => setOver(null)} onDrop=${(e) => dropOnList(e, p)}
          onContextMenu=${(e) => { e.preventDefault(); ctx.contextMenu(e, [{ label: 'Play', icon: 'play', disabled: !p.tracks.length, onClick: () => player.playList(p.tracks.filter((id) => byId.current.has(id))) }, { label: 'Rename…', icon: 'pencil', onClick: () => renamePlaylist(p) }, { label: 'Delete', icon: 'trash-2', danger: true, onClick: () => deletePlaylist(p) }]); }}>
          <${Icon} name="heart" size=${14} /><span class="grow ellipsis">${p.name}</span><span class="count">${p.tracks.filter((id) => byId.current.has(id)).length}</span></button>`)}
        <button type="button" class="side-item" onClick=${() => newPlaylist()}><${Icon} name="plus" size=${15} /><span class="grow ellipsis">New playlist</span></button>
      </nav>
      <div class="app-main music-main">
        <div class="music-head">
          <h2 class="ellipsis">${heading}</h2>
          ${playlist && html`<${IconButton} icon="pencil" title="Rename playlist" size=${15} onClick=${() => renamePlaylist(playlist)} />
            <${IconButton} icon="trash-2" title="Delete playlist" size=${15} onClick=${() => deletePlaylist(playlist)} />`}
          <div class="spacer"></div>
          ${shownView === 'library' && files?.length > 1 && html`<${Segmented} value=${sort} onChange=${setSort} options=${[{ value: 'name', label: 'A–Z' }, { value: 'new', label: 'Newest' }]} />`}
          ${shownView === 'now' ? html`
            <${Segmented} value=${vizMode} onChange=${setVizMode} options=${[{ value: 'bars', label: 'Bars' }, { value: 'wave', label: 'Wave' }]} />` : shownView === 'queue' ? html`
            <${Button} small icon="list" disabled=${!st.queue.length} onClick=${() => newPlaylist(st.queue.slice())}>Save as playlist<//>
            <${Button} small icon="x" disabled=${!st.queue.length} onClick=${() => player.clear()}>Clear queue<//>` : html`
            <${Button} small variant="primary" icon="play" disabled=${!tracks.length} onClick=${() => player.playList(tracks.map((f) => f.id), st.shuffle ? Math.floor(Math.random() * tracks.length) : 0)}>Play all<//>
            <${Button} small icon="shuffle" disabled=${!tracks.length} onClick=${() => { if (!st.shuffle) toggleShuffle(); player.playList(tracks.map((f) => f.id), Math.floor(Math.random() * tracks.length)); }}>Shuffle<//>`}
          ${shownView !== 'now' && uploadButton}
          ${shownView !== 'now' && sampleButton}
        </div>
        ${shownView === 'now' && html`<div class="music-stage">
          <${Visualiser} player=${player} playing=${player.playing} hidden=${isHidden} mode=${vizMode} bars=${64} big=${true} />
          <h3 class="ellipsis">${current ? title(current) : 'Nothing playing'}</h3>
          <div class="muted small">${current ? `${ctx.paths.dirname(current.path)} · ${clock(duration || NaN)}` : 'Pick a song in the Library.'}</div>
          ${upNext.length > 0 && html`<div class="music-upnext"><span class="muted small">Up next</span>
            ${upNext.map(([i, f]) => html`<${Button} small variant="ghost" icon="play" onClick=${() => player.jump(i)}>${title(f)}<//>`)}</div>`}
        </div>`}
        ${shownView !== 'now' && (files?.length > 6 || query) && html`<${SearchBox} value=${query} onInput=${setQuery} placeholder="Search songs" />`}
        <input type="file" ref=${upload} class="hidden" multiple accept=${AUDIO.join(',')} aria-label="Choose audio files" onChange=${(e) => { if (e.target.files.length) addFiles([...e.target.files]); e.target.value = ''; }} />
        ${working && html`<div class="music-working" role="status">${working}</div>`}
        ${shownView !== 'now' && files && !tracks.length && html`<${EmptyState} icon="music"
          title=${query ? 'No songs match' : shownView === 'queue' ? 'The queue is empty' : playlist ? 'This playlist is empty' : 'No music yet'}
          hint=${query ? '' : shownView === 'queue' ? 'Play something from the Library.' : playlist ? `${isTouch() ? 'Touch and hold' : 'Right-click'} a song in the Library and choose “Add to” this playlist.` : 'Drop audio files here, upload them, or let the forest compose some.'} />`}
        ${shownView !== 'now' && tracks.length > 0 && html`<ul class="music-list" aria-label=${heading}>
          ${tracks.map((f, i) => {
            const isNow = shownView === 'queue' && !query ? i === st.index : f.id === player.id;
            return html`<li key=${shownView === 'library' ? f.id : i + f.id} class=${cls('music-track', isNow && 'now', over_ === i && 'over')} draggable="true" onContextMenu=${(e) => menu(e, f, i)}
              onDragStart=${(e) => dragRow(e, f, i)} onDragEnd=${endDrag} onDragOver=${(e) => { if (sortable && carries(e)) { e.preventDefault(); setOver(i); } }} onDrop=${(e) => dropRow(e, i)} onKeyDown=${(e) => rowKey(e, f, i)}>
              <button type="button" class="music-play" aria-label=${`Play ${title(f)}`} onClick=${() => (isNow ? player.toggle() : playTrack(i))}>
                <span class="music-num">${isNow ? html`<${Icon} name=${player.playing ? 'pause' : 'play'} size=${14} />` : i + 1}</span>
                <span class="music-what"><span class="ellipsis">${title(f)}</span><span class="muted small ellipsis">${ctx.paths.dirname(f.path)} · ${ctx.paths.extname(f.name).slice(1).toUpperCase()} · ${fmt.bytes(f.size)}</span></span>
                <span class="muted small music-len">${clock(durationOf(f))}</span>
              </button>
              <${IconButton} icon="more-horizontal" title=${`More for ${title(f)}`} size=${16} onClick=${(e) => menu(e, f, i)} />
            </li>`;
          })}
        </ul>`}
      </div>
    </div>
    <div class="music-bar">
      <div class="music-now">
        <button type="button" class="music-viz-button" title="Open Now playing" aria-label="Open Now playing" onClick=${() => setView('now')}><${Visualiser} player=${player} playing=${player.playing} hidden=${isHidden} /></button>
        <div class="ellipsis music-title">${current ? title(current) : 'Nothing playing'}</div>
      </div>
      <div class="music-controls">
        <div class="music-buttons">
          <${IconButton} icon="shuffle" title="Shuffle (S)" active=${st.shuffle} onClick=${toggleShuffle} />
          <${IconButton} icon="skip-back" title="Previous (Ctrl+Left)" disabled=${!current} onClick=${() => player.previous()} />
          <button type="button" class="music-main-button" title=${`${player.playing ? 'Pause' : 'Play'} (Space)`} aria-label=${player.playing ? 'Pause' : 'Play'} disabled=${!current && !tracks.length} onClick=${playPause}><${Icon} name=${player.playing ? 'pause' : 'play'} size=${20} /></button>
          <${IconButton} icon="skip-forward" title="Next (Ctrl+Right)" disabled=${!current || !player.hasNext} onClick=${() => player.next()} />
          <span class="music-repeat">
            <${IconButton} icon="repeat" title=${`Repeat: ${st.repeat} (R)`} active=${st.repeat !== 'off'} onClick=${cycleRepeat} />
            ${st.repeat === 'one' && html`<span class="music-one">1</span>`}
          </span>
        </div>
        <div class="music-seek">
          <span class="small muted">${clock(time)}</span>
          <input type="range" min="0" max=${duration || 1} step="0.1" value=${Math.min(time, duration || 1)} disabled=${!duration} aria-label="Seek"
            onInput=${(e) => setSeeking(Number(e.target.value))} onChange=${(e) => { player.seek(Number(e.target.value)); setSeeking(null); }} />
          <span class="small muted">${clock(current ? duration || NaN : NaN)}</span>
        </div>
      </div>
      <div class="music-volume">
        <${IconButton} icon=${muted || !volume ? 'volume-x' : 'volume-2'} title=${muted ? 'Unmute (M)' : 'Mute (M)'} active=${muted} onClick=${() => setMuted(!muted)} />
        <input type="range" min="0" max="1" step="0.01" value=${muted ? 0 : volume} aria-label="Volume" onInput=${(e) => { setMuted(false); setVolume(Number(e.target.value)); }} />
      </div>
    </div>
    ${dropping && html`<div class="music-drop"><${Icon} name="upload" size=${34} />Drop to add to Music</div>`}
  </div>`;
}

export default function mount(el, ctx) {
  if (!document.getElementById('css-music')) document.head.append(Object.assign(document.createElement('link'), { id: 'css-music', rel: 'stylesheet', href: '/apps/music/style.css' }));
  render(html`<${Music} ctx=${ctx} />`, el);
  return () => render(null, el);
}
