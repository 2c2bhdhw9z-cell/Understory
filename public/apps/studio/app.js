// Studio: a drum machine and synth sketchbook. The song lives in a draft on the server and, once saved, in /Music/*.song.
import { html, render, useState, useEffect, useRef, useAutosave, usePref, cls, Button, IconButton, Icon, Segmented, SaveState } from '@os/ui';
import { createEngine } from './engine.js';
import { DRUMS, PRESETS } from './synth.js';
import { NOTE_NAMES, SCALES, PATTERNS, MAX_SLOTS, inScale, noteName, emptyPattern, isEmptyPattern, newSong, starterSong, normalizeSong, parseSong, lengthOf } from './model.js';
import { renderSong, encodeWav } from './render.js';
import { DrumGrid, MelodyGrid, Mixer, Keys, keyToMidi } from './grids.js';
import { SoundPanel, SongPanel, ForestPanel, duration } from './panels.js';
import { isPhone, isTouch } from '/core/device.js';

const TABS = [['drums', 'Drums', 'circle'], ['melody', 'Melody', 'music'], ['sound', 'Sound', 'sliders-horizontal'], ['song', 'Arrange', 'list'], ['forest', 'Forest', 'trees']];
const hasContent = (song) => PATTERNS.some((id) => !isEmptyPattern(song.patterns[id]));
const stem = (path) => path.split('/').pop().replace(/\.[^.]+$/, '');

function Studio({ ctx }) {
  const draft = useRef(ctx.prefs.get('draft', null)).current;
  const [doc, setDoc] = useState(null); // {song, path, fileId, key}: key changes with each song opened
  const opened = useRef(0);
  const docRef = useRef(null);
  const [tab, setTab] = usePref(ctx, 'tab', 'drums');
  const [keysShown, setKeysShown] = usePref(ctx, 'keys', true);
  const [patternId, setPatternId] = useState('A');
  const [songMode, setSongMode] = useState(false);
  const [recording, setRecording] = useState(false);
  const [metronome, setMetronome] = useState(false);
  const [pos, setPos] = useState(null);
  const [octave, setOctave] = useState(4);
  const [gridOctave, setGridOctave] = useState(4);
  const [sounding, setSounding] = useState(() => new Set());
  const [tempoDraft, setTempoDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [, setTick] = useState(0);
  const history = useRef({ past: [], future: [], key: null, at: 0 });
  const clipboard = useRef(null);
  const held = useRef(new Map()); // source -> {off, midi, rec}
  const engineRef = useRef(null);
  if (!engineRef.current) engineRef.current = createEngine(() => docRef.current.song, setPos);
  const engine = engineRef.current;
  const live = useRef({});

  // A song in a file is read back from the file; only an unsaved one needs its content in the draft.
  // Written at once (not with the autosave) so that a reload cannot lose the last edit.
  const keepDraft = () => {
    const { song, path } = docRef.current;
    ctx.prefs.set('draft', path ? { path } : { song });
  };
  const persist = async ({ song, path, key }) => {
    if (path) {
      const info = await ctx.fs.write(path, JSON.stringify(song));
      if (key === docRef.current.key) docRef.current.fileId = info.id;
    }
  };
  const saver = useAutosave(ctx, persist, 700);

  /** Shows a document without recording history (opening, undo, edits). */
  const show = (next) => {
    docRef.current = next;
    setDoc(next);
  };

  const commit = (song) => {
    show({ ...docRef.current, song });
    keepDraft();
    engine.update();
    engine.ambience(song.ambience);
    saver.queue({ song, path: docRef.current.path, key: docRef.current.key });
  };

  /** Every edit goes through here so it can be undone. Edits with the same key within a second join up. */
  const change = (mutate, key) => {
    const old = docRef.current.song;
    const next = structuredClone(old);
    mutate(next);
    if (JSON.stringify(next) === JSON.stringify(old)) return;
    const h = history.current;
    const now = Date.now();
    if (!key || h.key !== key || now - h.at > 1200) {
      h.past.push(old);
      if (h.past.length > 200) h.past.shift();
    }
    h.key = key || null;
    h.at = now;
    h.future = [];
    commit(next);
  };
  const step = (from, to) => {
    const h = history.current;
    if (!h[from].length) return;
    h[to].push(docRef.current.song);
    h.key = null;
    commit(h[from].pop());
    setTick((n) => n + 1);
  };
  const undo = () => step('past', 'future');
  const redo = () => step('future', 'past');

  // ---------------------------------------------------------------- opening and saving

  const load = (song, path = null, fileId = null) => {
    engine.stop();
    setRecording(false);
    history.current = { past: [], future: [], key: null, at: 0 };
    setPatternId('A');
    setSongMode(song.arrangement.length > 1);
    show({ song, path, fileId, key: (opened.current += 1) });
    engine.update();
    if (!song.ambience.on) engine.ambience(song.ambience);
    keepDraft();
    ctx.remember(path ? { path } : {});
  };

  const openPath = async (path) => {
    try {
      const info = await ctx.fs.stat(path);
      load(parseSong(await ctx.fs.readText(path)), info.path, info.id);
    } catch (e) {
      ctx.toast(`Could not open ${path.split('/').pop()}: ${e.message}`);
      if (!docRef.current) load(newSong());
    }
  };

  /** A song that is in no file yet is about to be replaced. */
  const mayDiscard = async () => {
    const d = docRef.current;
    if (!d || d.path || !hasContent(d.song)) {
      await saver.flush();
      return true;
    }
    return ctx.confirm(`“${d.song.name}” is not saved to a file yet. Discard it?`, { title: 'Discard this song?', ok: 'Discard', danger: true });
  };

  const newOne = async () => { if (await mayDiscard()) load(newSong()); };

  const open = async () => {
    const path = await ctx.pickFile({ extensions: ['.song'], folder: '/Music' });
    if (path && (await mayDiscard())) openPath(path);
  };

  const saveAs = async () => {
    const d = docRef.current;
    const path = await ctx.saveFile({ defaultName: `${d.song.name.replace(/\//g, '-').trim() || 'Untitled'}.song`, extensions: ['.song'], folder: '/Music' });
    if (!path) return;
    const song = { ...docRef.current.song, name: stem(path) };
    try {
      const info = await ctx.fs.write(path, JSON.stringify(song));
      show({ ...docRef.current, song, path: info.path, fileId: info.id });
      keepDraft();
      ctx.remember({ path: info.path });
      ctx.toast(`Saved to ${info.path}. Changes now save by themselves.`);
    } catch (e) { ctx.toast('Could not save: ' + e.message); }
  };

  const save = async () => {
    const d = docRef.current;
    if (!d.path) return saveAs();
    saver.queue({ song: d.song, path: d.path, key: d.key });
    await saver.flush();
    ctx.toast(`Saved to ${d.path}`);
  };

  useEffect(() => {
    const asked = ctx.args.path;
    const restore = () => load(draft?.song ? normalizeSong(draft.song) : newSong());
    if (asked) {
      // Opening a file must not throw away work that was never saved.
      if (draft?.song && hasContent(normalizeSong(draft.song))) {
        restore();
        mayDiscard().then((ok) => ok && openPath(asked));
      } else openPath(asked);
    } else if (draft?.path) openPath(draft.path);
    else restore();
    const offArgs = ctx.onArgs(async (a) => { if (a.path && a.path !== docRef.current?.path && (await mayDiscard())) openPath(a.path); });
    const offFs = ctx.on('fs', (ev) => {
      const d = docRef.current;
      if (!d?.path || !ev.file || ev.file.id !== d.fileId) return;
      if (ev.action === 'move') {
        show({ ...d, path: ev.file.path });
        keepDraft();
        ctx.remember({ path: ev.file.path });
      } else if (ev.action === 'delete') {
        // Keep the work, stop writing to a file the person threw away.
        show({ ...d, path: null, fileId: null });
        keepDraft();
        ctx.remember({});
      }
    });
    return () => { offArgs?.(); offFs?.(); engine.dispose(); };
  }, []);

  useEffect(() => { if (doc) ctx.setTitle(doc.song.name); }, [doc?.song.name]);

  // ---------------------------------------------------------------- playing and recording

  const transport = () => ({ songMode: live.current.songMode, pattern: live.current.patternId });
  const play = () => { engine.play(transport()); engine.ambience(docRef.current.song.ambience); };
  const toggle = () => {
    if (engine.playing) { engine.stop(); setRecording(false); } else play();
  };
  useEffect(() => { engine.follow({ songMode, pattern: patternId }); }, [songMode, patternId]);
  const playSong = () => { live.current.songMode = true; setSongMode(true); play(); };

  const record = () => {
    const on = !live.current.recording;
    live.current.recording = on;
    setRecording(on);
    if (on && !engine.playing) {
      // Record into the pattern on screen, so what you play shows up in front of you.
      live.current.songMode = false;
      setSongMode(false);
      play();
    }
  };

  const press = (source, midi) => {
    release(source);
    const off = engine.noteOn(midi);
    let rec = null;
    if (live.current.recording) {
      const at = engine.nearestStep();
      if (at) {
        const key = 'rec-' + Date.now();
        rec = { ...at, key, start: engine.now() };
        engine.skipOnce(at.step, midi);
        change((s) => {
          const p = s.patterns[at.pattern];
          p.notes = p.notes.filter((n) => !(n.midi === midi && n.step === at.step));
          p.notes.push({ step: at.step, midi, len: 1 });
        }, key);
      }
    }
    held.current.set(source, { off, midi, rec });
    setSounding(new Set([...held.current.values()].map((h) => h.midi)));
  };
  const release = (source) => {
    const h = held.current.get(source);
    if (!h) return;
    held.current.delete(source);
    h.off();
    if (h.rec) {
      const s = docRef.current.song;
      const steps = s.patterns[h.rec.pattern].steps;
      const len = Math.max(1, Math.min(steps - h.rec.step, Math.round((engine.now() - h.rec.start) / (60 / s.tempo / 4))));
      if (len > 1) {
        change((song) => {
          const n = song.patterns[h.rec.pattern].notes.find((x) => x.midi === h.midi && x.step === h.rec.step);
          if (n) n.len = len;
        }, h.rec.key);
      }
    }
    setSounding(new Set([...held.current.values()].map((x) => x.midi)));
  };
  const releaseAll = () => { for (const source of [...held.current.keys()]) release(source); };

  const hit = (id) => {
    engine.hit(id);
    if (!live.current.recording) return;
    const at = engine.nearestStep();
    if (!at) return;
    engine.skipOnce(at.step, id);
    change((s) => {
      const hits = s.patterns[at.pattern].drums[id];
      if (!hits.includes(at.step)) hits.push(at.step);
    });
  };

  const shiftOctave = (d) => { releaseAll(); setOctave((o) => Math.min(6, Math.max(2, o + d))); };

  live.current = { ...live.current, songMode, patternId, recording, octave, press, release, releaseAll, hit, toggle, shiftOctave };

  useEffect(() => {
    const el = ctx.window.el;
    const typing = (t) => t.matches?.('textarea, input:not([type=range]):not([type=checkbox])');
    const down = (e) => {
      if (!docRef.current || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      const api = live.current;
      // A focused dropdown keeps Space; note keys still play instead of jumping through its options.
      if (e.code === 'Space') { if (e.target.tagName === 'SELECT') return; e.preventDefault(); if (!e.repeat) api.toggle(); return; }
      const digit = /^(?:Digit|Numpad)([1-8])$/.exec(e.code);
      if (digit) { e.preventDefault(); if (!e.repeat) api.hit(DRUMS[digit[1] - 1].id); return; }
      if (e.code === 'KeyZ' || e.code === 'KeyX') { e.preventDefault(); if (!e.repeat) api.shiftOctave(e.code === 'KeyZ' ? -1 : 1); return; }
      const midi = keyToMidi(e.code, docRef.current.song, api.octave);
      if (midi === null) return;
      e.preventDefault();
      if (!e.repeat) api.press(e.code, midi);
    };
    const up = (e) => {
      if (e.code === 'Space' && !typing(e.target)) e.preventDefault();
      live.current.release(e.code);
    };
    const away = () => live.current.releaseAll();
    // A key let go after focus moved elsewhere still ends its note; other windows keep their keys.
    const letGo = (e) => live.current.release(e.code);
    // A click anywhere wakes the audio, so a saved forest layer starts with the first touch.
    const wake = () => { if (docRef.current?.song.ambience.on) engine.ambience(docRef.current.song.ambience); };
    el.addEventListener('keydown', down);
    el.addEventListener('keyup', up);
    el.addEventListener('pointerdown', wake);
    const unlock = (e) => { if (e.pointerType === 'touch') engine.unlock(); };
    el.addEventListener('pointerup', unlock, true);
    addEventListener('blur', away);
    addEventListener('keyup', letGo);
    return () => {
      el.removeEventListener('keydown', down);
      el.removeEventListener('keyup', up);
      el.removeEventListener('pointerdown', wake);
      el.removeEventListener('pointerup', unlock, true);
      removeEventListener('blur', away);
      removeEventListener('keyup', letGo);
    };
  }, []);

  useEffect(() => {
    ctx.shortcut('ctrl+z', () => undo());
    ctx.shortcut('ctrl+shift+z', () => redo());
    ctx.shortcut('ctrl+y', () => redo());
    ctx.shortcut('ctrl+s', () => { save(); });
    ctx.shortcut('ctrl+o', () => { open(); });
  }, []);

  // ---------------------------------------------------------------- export

  const exportWav = async () => {
    const song = docRef.current.song;
    const ids = song.arrangement;
    const choice = await ctx.modal(({ close }) => html`
      <h3>Export WAV</h3>
      <p class="muted">The sound file is saved in your Music folder.</p>
      <div class="studio-export">
        <${Button} variant="primary" onClick=${() => close('song')}>Whole song (${ids.join('')}, ${duration(lengthOf(song, ids))})<//>
        <${Button} onClick=${() => close('pattern')}>Pattern ${patternId}, twice (${duration(lengthOf(song, [patternId, patternId]))})<//>
      </div>
      <div class="actions"><${Button} onClick=${() => close(null)}>Cancel<//></div>`);
    if (!choice) return;
    const list = choice === 'song' ? ids : [patternId, patternId];
    if (list.every((id) => isEmptyPattern(song.patterns[id])) && !song.ambience.on) { ctx.toast('Nothing to export yet: add some notes or drum hits first.'); return; }
    const path = await ctx.saveFile({ defaultName: `${song.name.replace(/\//g, '-').trim() || 'Untitled'}.wav`, extensions: ['.wav'], folder: '/Music' });
    if (!path) return;
    setBusy(true);
    try {
      const blob = encodeWav(await renderSong(song, list));
      const info = await ctx.fs.write(path, blob);
      ctx.toast(`Exported ${info.path}`, { action: 'Play in Music', onAction: () => ctx.openPath(info.path) });
    } catch (e) {
      ctx.toast('Export failed: ' + e.message);
    } finally { setBusy(false); }
  };

  // A control that vanishes or greys out would otherwise take the keyboard with it.
  useEffect(() => { if (ctx.window.isFocused() && document.activeElement === document.body) ctx.window.el.focus({ preventScroll: true }); });

  if (!doc) return html`<div class="app studio"></div>`;
  const song = doc.song;
  const pattern = song.patterns[patternId];
  const playing = !!pos;
  const playStep = pos && pos.pattern === patternId ? pos.step : -1;
  const h = history.current;

  const setSteps = (steps) => {
    change((s) => { s.patterns[patternId].steps = steps; });
    const p = docRef.current.song.patterns[patternId];
    const laterEmpty = !p.notes.some((n) => n.step >= 16) && !Object.values(p.drums).some((x) => x.some((i) => i >= 16));
    if (steps === 32 && laterEmpty && !isEmptyPattern(p)) {
      ctx.toast('The second bar is empty.', {
        action: 'Copy bar 1 into it',
        onAction: () => change((s) => {
          const q = s.patterns[patternId];
          for (const hits of Object.values(q.drums)) hits.push(...hits.filter((i) => i < 16).map((i) => i + 16));
          for (const [k, level] of Object.entries(q.levels)) { const [id, i] = k.split(':'); if (i < 16) q.levels[`${id}:${Number(i) + 16}`] = level; }
          q.notes.push(...q.notes.filter((n) => n.step < 16).map((n) => ({ ...n, step: n.step + 16 })));
        }),
      });
    }
  };

  const onTrack = (id, patch, key) => change((s) => Object.assign(s.tracks[id], patch), key);
  const onStep = (id, i, on, key) => {
    change((s) => {
      const hits = s.patterns[patternId].drums[id].filter((x) => x !== i);
      if (on) hits.push(i);
      else delete s.patterns[patternId].levels[`${id}:${i}`];
      s.patterns[patternId].drums[id] = hits.sort((a, b) => a - b);
    }, key);
    if (on && !engine.playing) engine.hit(id);
  };
  const addNote = (midi, i, key) => {
    change((s) => { s.patterns[patternId].notes.push({ step: i, midi, len: 1 }); }, key);
    if (!engine.playing) engine.ping(midi);
  };
  const noteLength = (midi, start, len, key) => change((s) => {
    const p = s.patterns[patternId];
    const n = p.notes.find((x) => x.midi === midi && x.step === start);
    if (!n) return;
    // A longer note swallows the ones it now covers.
    p.notes = p.notes.filter((x) => x === n || x.midi !== midi || x.step <= start || x.step >= start + len);
    n.len = len;
  }, key);
  const removeNote = (note) => change((s) => {
    const p = s.patterns[patternId];
    p.notes = p.notes.filter((n) => !(n.midi === note.midi && n.step === note.step));
  });

  const drumMenu = (e, drum, cellStep) => {
    const steps = pattern.steps;
    const put = (make, moved) => () => change((s) => {
      const p = s.patterns[patternId];
      // Steps past the current length are kept as they were.
      const later = p.drums[drum.id].filter((i) => i >= steps);
      p.drums[drum.id] = [...make(p.drums[drum.id].filter((i) => i < steps)), ...later].sort((a, b) => a - b);
      // Accents travel with their hits when the row is shifted, and go when it is cleared or refilled.
      const kept = Object.entries(p.levels).filter(([k]) => k.startsWith(`${drum.id}:`) && Number(k.split(':')[1]) < steps);
      for (const [k] of kept) delete p.levels[k];
      if (moved) for (const [k, level] of kept) p.levels[`${drum.id}:${moved(Number(k.split(':')[1]))}`] = level;
    });
    const every = (from, gap) => () => Array.from({ length: Math.ceil((steps - from) / gap) }, (_, i) => from + i * gap);
    const i = cellStep === undefined ? null : Number(cellStep);
    const hit = i !== null && pattern.drums[drum.id].includes(i);
    const level = hit ? pattern.levels?.[`${drum.id}:${i}`] : undefined;
    const setLevel = (to) => () => change((s) => {
      const p = s.patterns[patternId];
      if (to) p.levels = { ...p.levels, [`${drum.id}:${i}`]: to };
      else delete p.levels[`${drum.id}:${i}`];
    });
    const later = (x) => (x + 1) % steps;
    const sooner = (x) => (x + steps - 1) % steps;
    // Mute, solo and volume have no room beside a phone's grid, so they are in the hold menu.
    const t = song.tracks[drum.id];
    const mix = isTouch() ? [
      { label: t.mute ? `Unmute ${drum.name}` : `Mute ${drum.name}`, icon: 'volume-x', onClick: () => onTrack(drum.id, { mute: !t.mute }) },
      { label: t.solo ? 'Stop solo' : `Solo ${drum.name}`, onClick: () => onTrack(drum.id, { solo: !t.solo }) },
      { label: 'Louder', icon: 'volume-2', disabled: t.volume >= 1, onClick: () => onTrack(drum.id, { volume: Math.min(1, t.volume + 0.15) }) },
      { label: 'Quieter', disabled: t.volume <= 0, onClick: () => onTrack(drum.id, { volume: Math.max(0, t.volume - 0.15) }) },
      'separator',
    ] : [];
    ctx.contextMenu(e, [
      ...mix,
      ...(hit ? [
        { label: 'Accent this hit', icon: 'chevron-up', disabled: level === 'accent', onClick: setLevel('accent') },
        { label: 'Soften this hit', icon: 'chevron-down', disabled: level === 'soft', onClick: setLevel('soft') },
        { label: 'Normal hit', icon: 'circle', disabled: !level, onClick: setLevel(null) },
        'separator',
      ] : []),
      { label: `${drum.name}: on every beat`, onClick: put(every(0, 4)) },
      { label: 'Between the beats', onClick: put(every(2, 4)) },
      { label: 'Every other step', onClick: put(every(0, 2)) },
      { label: 'Every step', onClick: put(every(0, 1)) },
      'separator',
      { label: 'Shift one step later', icon: 'arrow-right', onClick: put((hits) => hits.map(later), later) },
      { label: 'Shift one step earlier', icon: 'arrow-left', onClick: put((hits) => hits.map(sooner), sooner) },
      { label: `Clear ${drum.name}`, icon: 'eraser', danger: true, onClick: put(() => []) },
    ]);
  };
  const noteMenu = (e, note) => {
    const edit = (fn) => () => change((s) => {
      const p = s.patterns[patternId];
      const n = p.notes.find((x) => x.midi === note.midi && x.step === note.step);
      if (n) fn(n, p);
    });
    // Up and down move through the scale when it is locked, by semitones otherwise.
    const near = (d) => { let m = note.midi + d; while (song.lock && !inScale(m, song.root, song.scale)) m += d; return m; };
    ctx.contextMenu(e, [
      { label: 'Longer', icon: 'arrow-right', disabled: note.step + note.len >= pattern.steps, onClick: () => noteLength(note.midi, note.step, note.len + 1) },
      { label: 'Shorter', icon: 'arrow-left', disabled: note.len <= 1, onClick: edit((n) => { n.len -= 1; }) },
      { label: `Up to ${noteName(near(1))}`, icon: 'arrow-up', onClick: edit((n) => { n.midi = near(1); }) },
      { label: `Down to ${noteName(near(-1))}`, icon: 'arrow-down', onClick: edit((n) => { n.midi = near(-1); }) },
      { label: 'Delete note', icon: 'trash-2', danger: true, onClick: () => removeNote(note) },
    ]);
  };
  const patternMenu = (e, id) => {
    e.preventDefault();
    const empty = isEmptyPattern(song.patterns[id]);
    ctx.contextMenu(e, [
      ...PATTERNS.filter((x) => x !== id).map((to) => ({ label: `Copy ${id} into ${to}`, icon: 'copy', disabled: empty, onClick: () => { change((s) => { s.patterns[to] = structuredClone(s.patterns[id]); }); setPatternId(to); } })),
      ...[[12, 'up', 'arrow-up'], [-12, 'down', 'arrow-down']].map(([d, word, icon]) => ({
        label: `Melody of ${id} ${word} an octave`, icon, disabled: !song.patterns[id].notes.length || song.patterns[id].notes.some((n) => n.midi + d < 24 || n.midi + d > 108),
        onClick: () => { change((s) => { for (const n of s.patterns[id].notes) n.midi += d; }); setPatternId(id); setGridOctave((o) => Math.min(5, Math.max(2, o + d / 12))); },
      })),
      { label: 'Add to the song', icon: 'plus', disabled: song.arrangement.length >= MAX_SLOTS, onClick: () => { change((s) => { s.arrangement.push(id); }); ctx.toast(`Pattern ${id} added to the end of the song`); } },
      { label: `Clear ${id}`, icon: 'eraser', danger: true, disabled: empty, onClick: () => change((s) => { s.patterns[id] = emptyPattern(s.patterns[id].steps); }) },
    ]);
  };
  const taps = useRef([]);
  const tap = () => {
    const now = performance.now();
    if (taps.current.length && now - taps.current.at(-1) > 2000) taps.current = [];
    taps.current = [...taps.current.slice(-4), now];
    if (taps.current.length < 2) return;
    const gap = (now - taps.current[0]) / (taps.current.length - 1);
    change((s) => { s.tempo = Math.round(Math.min(220, Math.max(50, 60000 / gap))); }, 'tap');
    setTempoDraft(null);
  };

  const copy = () => { clipboard.current = structuredClone(pattern); setTick((n) => n + 1); ctx.toast(`Copied pattern ${patternId}`); };
  const paste = () => change((s) => { s.patterns[patternId] = structuredClone(clipboard.current); });
  const clear = () => {
    change((s) => { s.patterns[patternId] = emptyPattern(s.patterns[patternId].steps); });
    ctx.toast(`Cleared pattern ${patternId}`, { action: 'Undo', onAction: undo });
  };

  const tempoInput = (e) => {
    const text = e.target.value;
    setTempoDraft(text);
    const v = Number(text);
    if (v >= 50 && v <= 220) change((s) => { s.tempo = Math.round(v); }, 'tempo');
  };

  const phone = isPhone();
  const touch = isTouch();
  const fileMenu = (e) => ctx.contextMenu(e, [
    { label: 'New song', icon: 'file-plus', onClick: newOne },
    { label: 'Open…', icon: 'folder-open', onClick: open },
    { label: 'Save', icon: 'save', onClick: save },
    { label: 'Save as…', icon: 'save', onClick: saveAs },
    { label: busy ? 'Rendering…' : 'Export WAV', icon: 'download', disabled: busy, onClick: exportWav },
    'separator',
    { label: keysShown ? 'Hide keys and pads' : 'Show keys and pads', icon: 'music', onClick: () => setKeysShown(!keysShown) },
  ]);

  return html`<div class="app studio" data-playing=${playing ? '1' : '0'} data-step=${pos ? pos.step : ''} data-pattern=${pos ? pos.pattern : ''} data-recording=${recording ? '1' : '0'}>
    <div class="toolbar">
      ${!phone && html`<${Button} small icon="file-plus" onClick=${newOne}>New<//>
      <${Button} small icon="folder-open" onClick=${open} title="Open a song (Ctrl+O)">Open<//>
      <${Button} small icon="save" onClick=${save} title="Save (Ctrl+S)">Save<//>
      <${Button} small onClick=${saveAs}>Save as<//>
      <${Button} small icon="download" onClick=${exportWav} disabled=${busy}>${busy ? 'Rendering…' : 'Export WAV'}<//>`}
      <input class="input studio-title" type="text" aria-label="Song name" value=${song.name} maxlength="60"
        onInput=${(e) => change((s) => { s.name = e.target.value; }, 'name')} onKeyDown=${(e) => { if (e.key === 'Enter') e.target.blur(); }} />
      <${IconButton} icon="undo-2" title="Undo (Ctrl+Z)" disabled=${!h.past.length} onClick=${undo} />
      <${IconButton} icon="redo-2" title="Redo (Ctrl+Shift+Z)" disabled=${!h.future.length} onClick=${redo} />
      ${phone && html`<${IconButton} icon="more-horizontal" title="Song file: new, open, save, export" onClick=${fileMenu} />`}
    </div>
    <div class="toolbar studio-transport">
      <${Button} variant="primary" small icon=${playing ? 'square' : 'play'} onClick=${toggle} title="Play or stop (Space)">${playing ? 'Stop' : 'Play'}<//>
      <${Button} small class=${cls('studio-rec', recording && 'on')} icon="circle" aria-pressed=${recording} onClick=${record} title="Record what you play into the pattern">${recording ? 'Recording' : 'Record'}<//>
      <${IconButton} icon="timer" title="Metronome" active=${metronome} onClick=${() => { engine.metronome(!metronome); setMetronome(!metronome); }} />
      <${Segmented} value=${songMode ? 'song' : 'pattern'} onChange=${(v) => setSongMode(v === 'song')} options=${[{ value: 'pattern', label: 'Loop pattern', title: 'Play repeats the pattern you see' }, { value: 'song', label: 'Play song', title: 'Play follows the arrangement' }]} />
      <label class="studio-field" title="Beats per minute">Tempo
        <input class="input studio-tempo" type="number" min="50" max="220" aria-label="Tempo" value=${tempoDraft ?? song.tempo} onInput=${tempoInput} onBlur=${() => setTempoDraft(null)} onKeyDown=${(e) => { if (e.key === 'Enter') e.target.blur(); }} />
      </label>
      <${Button} small onClick=${tap} title="Tap this in time to set the tempo">Tap<//>
      <label class="studio-field">Swing
        <input type="range" min="0" max="0.6" step="0.01" value=${song.swing} aria-label="Swing" onInput=${(e) => change((s) => { s.swing = Number(e.target.value); }, 'swing')} />
        <span class="studio-read">${Math.round(song.swing * 100)}%</span>
      </label>
      <label class="studio-field" title="Master volume"><${Icon} name="volume-2" size=${14} />
        <input type="range" min="0" max="1" step="0.01" value=${song.volume} aria-label="Master volume" onInput=${(e) => change((s) => { s.volume = Number(e.target.value); }, 'master')} />
      </label>
    </div>
    <div class="studio-bar">
      <div class="studio-patterns" role="group" aria-label="Patterns">
        ${PATTERNS.map((id) => html`<button type="button" class=${cls('studio-pattern', id === patternId && 'active', pos?.pattern === id && 'play', !isEmptyPattern(song.patterns[id]) && 'full')} aria-pressed=${id === patternId} aria-label=${`Pattern ${id}`} title=${`Pattern ${id} (${touch ? 'hold' : 'right-click'} to copy or clear)`} onClick=${() => setPatternId(id)} onContextMenu=${(e) => patternMenu(e, id)}>${id}</button>`)}
      </div>
      <${Segmented} value=${pattern.steps} onChange=${setSteps} options=${[{ value: 16, label: phone ? '16' : '16 steps' }, { value: 32, label: phone ? '32' : '32 steps' }]} />
      <${IconButton} icon="copy" title="Copy pattern" onClick=${copy} />
      <${IconButton} icon="clipboard" title="Paste over this pattern" disabled=${!clipboard.current} onClick=${paste} />
      <${IconButton} icon="eraser" title="Clear pattern" disabled=${isEmptyPattern(pattern)} onClick=${clear} />
      <div class="spacer"></div>
      <div class="studio-tabs" role="tablist">
        ${TABS.map(([id, label, icon]) => html`<button type="button" role="tab" aria-selected=${tab === id} aria-label=${label} title=${label} class=${cls(tab === id && 'active')} onClick=${() => setTab(id)}><${Icon} name=${icon} size=${14} /><span>${label}</span></button>`)}
      </div>
    </div>
    <div class="app-main studio-main">
      ${tab === 'drums' && html`
        ${!hasContent(song) && html`<div class="studio-hint">${touch ? 'Tap the squares to place sounds, then tap Play.' : 'Click the squares to place sounds, then press Play.'}
          <${Button} small icon="sparkles" onClick=${() => { change((s) => Object.assign(s, starterSong(s))); setSongMode(true); }}>Load a starter groove<//></div>`}
        <${DrumGrid} song=${song} pattern=${pattern} playStep=${playStep} onStep=${onStep} onTrack=${onTrack} onAudition=${hit} onMenu=${drumMenu} />`}
      ${tab === 'melody' && html`
        <div class="studio-melody-bar">
          <label class="studio-field">Key
            <select class="input" aria-label="Key" value=${song.root} onChange=${(e) => change((s) => { s.root = Number(e.target.value); })}>
              ${NOTE_NAMES.map((n, i) => html`<option value=${i}>${n}</option>`)}
            </select>
          </label>
          <select class="input" aria-label="Scale" value=${song.scale} onChange=${(e) => change((s) => { s.scale = e.target.value; })}>
            ${Object.keys(SCALES).map((n) => html`<option value=${n}>${n}</option>`)}
          </select>
          <label class="switch"><input type="checkbox" checked=${song.lock} onChange=${(e) => change((s) => { s.lock = e.target.checked; })} /><span>Scale lock</span></label>
          <div class="studio-field">
            <${IconButton} icon="chevron-down" title="Show lower notes" size=${15} onClick=${() => setGridOctave((o) => Math.max(2, o - 1))} />
            <span class="small">From ${NOTE_NAMES[song.root]}${gridOctave}</span>
            <${IconButton} icon="chevron-up" title="Show higher notes" size=${15} onClick=${() => setGridOctave((o) => Math.min(5, o + 1))} />
          </div>
          <span class="studio-sound muted small">${song.preset} · ${touch ? 'hold a note to lengthen it' : 'drag right for long notes'}</span>
          <${Mixer} id="synth" name="Synth" track=${song.tracks.synth} onTrack=${onTrack} />
        </div>
        <${MelodyGrid} song=${song} pattern=${pattern} octave=${gridOctave} playStep=${playStep} onAdd=${addNote} onLength=${noteLength} onRemove=${removeNote} onMenu=${noteMenu} />`}
      ${tab === 'sound' && html`<${SoundPanel} song=${song}
        onPreset=${(name) => { change((s) => { s.preset = name; s.synth = { ...PRESETS[name] }; }); setTimeout(() => engine.ping(60 + song.root, 0.4), 0); }}
        onSynth=${(key, v) => change((s) => { s.synth[key] = v; }, 'synth-' + key)}
        onFx=${(key, v) => change((s) => { s.fx[key] = v; }, 'fx-' + key)}
        onTest=${() => engine.ping(60 + song.root, 0.6)} />`}
      ${tab === 'song' && html`<${SongPanel} song=${song} songMode=${songMode} playing=${playing} playSlot=${pos?.slot ?? -1} editing=${patternId} onPlaySong=${playSong}
        onArrange=${(a) => change((s) => { s.arrangement = a; })} onEdit=${(id) => setPatternId(id)} />`}
      ${tab === 'forest' && html`<${ForestPanel} song=${song}
        onAmbience=${(key, v) => change((s) => { s.ambience[key] = v; }, 'amb-' + key)} />`}
    </div>
    ${keysShown && html`<${Keys} song=${song} octave=${octave} sounding=${sounding} onOctave=${shiftOctave} onDown=${press} onUp=${release} onDrum=${hit} />`}
    <div class="statusbar">
      <span class="ellipsis">${doc.path || 'Not in a file yet: Save keeps it in Music'}</span>
      <${SaveState} status=${saver.status} />
      <span class="grow"></span>
      ${recording && html`<span class="studio-recnote">Recording into pattern ${pos?.pattern || patternId}</span>`}
      <button type="button" class="studio-link" onClick=${() => setKeysShown(!keysShown)}>${keysShown ? 'Hide keys' : 'Show keys'}</button>
    </div>
  </div>`;
}

export default function mount(el, ctx) {
  if (!document.getElementById('css-studio')) document.head.append(Object.assign(document.createElement('link'), { id: 'css-studio', rel: 'stylesheet', href: '/apps/studio/style.css' }));
  render(html`<${Studio} ctx=${ctx} />`, el);
  return () => render(null, el);
}
