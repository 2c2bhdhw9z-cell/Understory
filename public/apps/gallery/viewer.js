// One picture at a time: zoom and pan, turn and flip, adjust, crop, slideshow, info.
import { html, useState, useEffect, useRef, useLayoutEffect, Button, IconButton, Icon, cls, fmt } from '@os/ui';
import { Roots, fileRef } from '/core/roots.js';
import { isPhone, isTouch } from '/core/device.js';
import { ADJUST, NO_EDIT, isEdited, turned, rotate, flip, renderEdit } from './edit.js';

const RATIOS = [['Free', 0], ['Square', 1], ['4:3', 4 / 3], ['16:9', 16 / 9]];
export const srcOf = (ctx, f) => `${ctx.fs.url(f.path)}&v=${f.modified}-${f.size}`;

const FlipIcon = ({ turn = 0 }) => html`<svg class="icon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style=${`transform:rotate(${turn}deg)`}><path d="M12 3v2M12 9v2M12 15v2M12 21v-.5M8 7 3 17h5ZM16 7l5 10h-5Z" /></svg>`;

export function Viewer({ ctx, item, list, onShow, onClose, onFavourite, onTrash, onRename, onMove }) {
  const [loaded, setLoaded] = useState(null);
  const [edit, setEdit] = useState(NO_EDIT);
  const [panel, setPanel] = useState(null); // 'adjust' | 'crop' | 'info'
  const [zoom, setZoom] = useState(null); // null = fitted, else { z, x, y }
  const [stage, setStage] = useState({ w: 800, h: 500 });
  const [box, setBox] = useState(null);
  const [ratio, setRatio] = useState(0);
  const [show, setShow] = useState(null); // slideshow: { playing, secs }
  const [busy, setBusy] = useState(false);
  const stageRef = useRef();
  const canvasRef = useRef();
  const drag = useRef(null);
  const fingers = useRef(new Map()); // touches on the picture, by pointer id
  const swipe = useRef(null);
  const pinch = useRef(null);
  const [slide, setSlide] = useState(0); // how far a swipe has dragged the picture
  const index = Math.max(0, list.findIndex((f) => f.id === item.id));
  const src = srcOf(ctx, item);

  useEffect(() => {
    let alive = true;
    const i = new Image();
    i.onload = () => alive && setLoaded({ src, el: i });
    i.onerror = () => alive && ctx.toast(`${item.name} could not be shown.`);
    i.src = src;
    return () => { alive = false; };
  }, [src]);
  const img = loaded?.src === src ? loaded.el : null;
  // Neighbours are fetched ahead, so paging through is instant.
  useEffect(() => { for (const d of [1, -1]) { const f = list[(index + d + list.length) % list.length]; if (f) new Image().src = srcOf(ctx, f); } }, [item.id, list.length]);
  useEffect(() => { setEdit(NO_EDIT); setZoom(null); setPanel((p) => (p === 'info' ? p : null)); setBox(null); setSlide(0); }, [item.id]);
  useEffect(() => {
    const el = stageRef.current;
    const r = new ResizeObserver(() => el.isConnected && setStage({ w: el.clientWidth, h: el.clientHeight }));
    r.observe(el);
    el.focus({ preventScroll: true });
    return () => r.disconnect();
  }, []);

  // Closing the window with unsaved changes asks first.
  const dirty = useRef(false);
  dirty.current = isEdited(edit);
  useEffect(() => ctx.onClose(() => !dirty.current || ctx.confirm('The changes to this picture have not been saved as a copy.', { title: 'Close without saving?', ok: 'Close anyway', danger: true })), []);

  const cropping = panel === 'crop';
  const useCanvas = cropping || isEdited(edit);
  const nw = img?.naturalWidth || 1;
  const nh = img?.naturalHeight || 1;
  const full = turned(nw, nh, edit.rot);
  const shown = cropping || !edit.crop ? full : edit.crop;
  const margin = show ? 0 : stage.w < 440 ? 8 : 56;
  const fitZ = Math.min((stage.w - margin * 2) / shown.w, (stage.h - (show ? 0 : 32)) / shown.h, show || /\.svg$/i.test(item.name) ? 4 : 1) || 1; // vector pictures scale up cleanly
  const z = zoom && !show ? zoom.z : Math.max(0.01, fitZ);
  const left = stage.w / 2 + (show ? 0 : zoom?.x || 0) + slide - (shown.w * z) / 2;
  const top = stage.h / 2 + (show ? 0 : zoom?.y || 0) - (shown.h * z) / 2;

  useLayoutEffect(() => {
    if (!img || !useCanvas || !canvasRef.current) return undefined;
    const frame = requestAnimationFrame(() => {
      const out = renderEdit(img, cropping ? { ...edit, crop: null } : edit, 1600);
      const c = canvasRef.current;
      if (!c) return;
      c.width = out.width;
      c.height = out.height;
      c.getContext('2d').drawImage(out, 0, 0);
    });
    return () => cancelAnimationFrame(frame);
  }, [img, edit, cropping, useCanvas]);

  const saveCopy = async () => {
    if (!img) return null;
    setBusy(true);
    try {
      const jpg = /\.jpe?g$/i.test(item.name);
      const ext = jpg ? '.jpg' : '.png';
      const blob = await new Promise((r) => renderEdit(img, edit, 8000).toBlob(r, jpg ? 'image/jpeg' : 'image/png', 0.92));
      const base = item.name.replace(/\.[^.]+$/, '').replace(/ \(edited( \d+)?\)$/, '');
      const folder = ctx.paths.dirname(item.path);
      let saved = null;
      for (let n = 1; !saved; n++) {
        try {
          saved = await ctx.fs.write(ctx.paths.join(folder, `${base} (edited${n > 1 ? ' ' + n : ''})${ext}`), blob, { overwrite: false });
        } catch (e) { if (e.status !== 409 || n > 99) throw e; }
      }
      setEdit(NO_EDIT);
      setPanel(null);
      ctx.toast(`Saved a copy as ${saved.name}`);
      await onShow(saved.id, saved);
      return saved;
    } catch (e) {
      ctx.toast('Could not save the copy: ' + e.message);
      return null;
    } finally {
      setBusy(false);
    }
  };

  /** Runs fn, but first asks what to do with changes that are not saved. */
  const leave = async (fn) => {
    if (!isEdited(edit)) return fn();
    const answer = await ctx.modal(({ close }) => html`<h3>Unsaved changes</h3>
      <div>Keep your changes to ${item.name} as a copy?</div>
      <div class="actions"><button class="btn" onClick=${() => close(null)}>Cancel</button>
        <button class="btn btn-danger" onClick=${() => close('discard')}>Discard</button>
        <button class="btn btn-primary" onClick=${() => close('save')}>Save a copy</button></div>`);
    if (!answer) return undefined;
    const copy = answer === 'save' ? await saveCopy() : null;
    if (answer === 'save' && !copy) return undefined;
    setEdit(NO_EDIT);
    return fn(copy || item);
  };

  const step = (dir) => {
    if (list.length < 2) return;
    const next = list[(index + dir + list.length) % list.length];
    leave(() => onShow(next.id));
  };
  const zoomBy = (factor, cx = stage.w / 2, cy = stage.h / 2) => {
    const nz = Math.min(16, Math.max(0.05, z * factor));
    const ox = stage.w / 2 + (zoom?.x || 0);
    const oy = stage.h / 2 + (zoom?.y || 0);
    setZoom({ z: nz, x: cx - ((cx - ox) * nz) / z - stage.w / 2, y: cy - ((cy - oy) * nz) / z - stage.h / 2 });
  };
  const turn = (dir) => { setEdit((e) => rotate(e, dir, nw, nh)); setZoom(null); setBox(null); if (cropping) setPanel(null); };
  const mirror = (axis) => { setEdit((e) => flip(e, axis, nw, nh)); if (cropping) setPanel(null); };

  const startCrop = () => {
    setBox(edit.crop || { x: full.w * 0.1, y: full.h * 0.1, w: full.w * 0.8, h: full.h * 0.8 });
    setRatio(0);
    setZoom(null);
    setPanel('crop');
  };
  const applyCrop = () => {
    const x = Math.round(box.x);
    const y = Math.round(box.y);
    setEdit({ ...edit, crop: { x, y, w: Math.max(1, Math.min(full.w - x, Math.round(box.w))), h: Math.max(1, Math.min(full.h - y, Math.round(box.h))) } });
    setPanel(null);
    setZoom(null);
  };
  /** A crop box from a fixed corner to the pointer, inside the picture and in the chosen shape. */
  const span = (a, p, r) => {
    const dx = p.x >= a.x ? 1 : -1;
    const dy = p.y >= a.y ? 1 : -1;
    let w = Math.min(Math.abs(p.x - a.x), dx > 0 ? full.w - a.x : a.x);
    let h = Math.min(Math.abs(p.y - a.y), dy > 0 ? full.h - a.y : a.y);
    if (r) {
      if (w / r > h) w = h * r;
      else h = w / r;
    }
    return { x: dx > 0 ? a.x : a.x - w, y: dy > 0 ? a.y : a.y - h, w, h };
  };
  const chooseRatio = (r) => {
    setRatio(r);
    if (!r) return;
    let w = full.w * 0.8;
    let h = w / r;
    if (h > full.h * 0.8) { h = full.h * 0.8; w = h * r; }
    setBox({ x: (full.w - w) / 2, y: (full.h - h) / 2, w, h });
  };

  /** Two fingers zoom about the point between them; one finger on a fitted picture swipes to the next. */
  const between = () => {
    const [a, b] = [...fingers.current.values()];
    const rect = stageRef.current.getBoundingClientRect();
    return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top };
  };
  const touchDown = (e, onControl) => {
    if (e.isPrimary) fingers.current.clear();
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.current.size === 2) {
      swipe.current = null;
      drag.current = null;
      setSlide(0);
      pinch.current = { ...between(), z, ox: stage.w / 2 + (zoom?.x || 0), oy: stage.h / 2 + (zoom?.y || 0), last: z };
      return true;
    }
    if (onControl) return true; // one finger on a button is just a press
    if (show || !zoom || zoom.z <= fitZ * 1.02) {
      swipe.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
      return true;
    }
    return false; // zoomed in: the finger pans, like the mouse
  };

  const down = (e) => {
    const onControl = !!e.target.closest('button, .gallery-slidebar');
    // A pinch may start with a finger on an arrow, so fingers are counted before buttons are left alone.
    const handled = e.pointerType === 'touch' && !cropping && touchDown(e, onControl);
    if (e.button !== 0 || onControl) return;
    e.preventDefault();
    stageRef.current.focus({ preventScroll: true });
    if (handled || show) return;
    const rect = stageRef.current.getBoundingClientRect();
    const p = { x: (e.clientX - rect.left - left) / z, y: (e.clientY - rect.top - top) / z };
    if (cropping) {
      const near = (isTouch() ? 28 : 14) / z;
      const corners = [[box.x, box.y], [box.x + box.w, box.y], [box.x, box.y + box.h], [box.x + box.w, box.y + box.h]];
      const hit = corners.findIndex(([x, y]) => Math.abs(p.x - x) < near && Math.abs(p.y - y) < near);
      if (hit >= 0) drag.current = { kind: 'crop', anchor: { x: corners[3 - hit][0], y: corners[3 - hit][1] } };
      else if (p.x > box.x && p.x < box.x + box.w && p.y > box.y && p.y < box.y + box.h) drag.current = { kind: 'slide', p, box };
      else drag.current = { kind: 'crop', anchor: { x: Math.min(full.w, Math.max(0, p.x)), y: Math.min(full.h, Math.max(0, p.y)) }, fresh: true };
    } else drag.current = { kind: 'pan', x: e.clientX, y: e.clientY, from: { z, x: zoom?.x || 0, y: zoom?.y || 0 } };
    try { stageRef.current.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
  };
  const move = (e) => {
    if (e.pointerType === 'touch' && fingers.current.has(e.pointerId)) {
      fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const from = pinch.current;
      if (from && fingers.current.size === 2) {
        if (show) return;
        const now = between();
        const nz = Math.min(16, Math.max(0.05, (from.z * now.d) / from.d));
        from.last = nz;
        setZoom({ z: nz, x: now.x - ((from.x - from.ox) * nz) / from.z - stage.w / 2, y: now.y - ((from.y - from.oy) * nz) / from.z - stage.h / 2 });
        return;
      }
      if (swipe.current?.id === e.pointerId) {
        if (list.length > 1 && !show) setSlide(e.clientX - swipe.current.x);
        return;
      }
    }
    const d = drag.current;
    if (!d) return;
    if (d.kind === 'pan') {
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (Math.abs(dx) + Math.abs(dy) > 2) setZoom({ z: d.from.z, x: d.from.x + dx, y: d.from.y + dy });
      return;
    }
    const rect = stageRef.current.getBoundingClientRect();
    const p = { x: (e.clientX - rect.left - left) / z, y: (e.clientY - rect.top - top) / z };
    if (d.kind === 'slide') {
      setBox({ ...d.box, x: Math.min(full.w - d.box.w, Math.max(0, d.box.x + p.x - d.p.x)), y: Math.min(full.h - d.box.h, Math.max(0, d.box.y + p.y - d.p.y)) });
    } else {
      const next = span(d.anchor, p, ratio);
      if (!d.fresh || (next.w * z > 4 && next.h * z > 4)) setBox(next);
    }
  };
  const up = (e) => {
    drag.current = null;
    fingers.current.delete(e.pointerId);
    if (pinch.current && fingers.current.size < 2) {
      if (pinch.current.last <= fitZ * 1.05) setZoom(null); // pinched back to fitted: swiping works again
      pinch.current = null;
    }
    const from = swipe.current;
    if (!from || from.id !== e.pointerId) return;
    swipe.current = null;
    setSlide(0);
    const dx = e.clientX - from.x;
    if (e.type === 'pointerup' && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.clientY - from.y) * 1.5) step(dx < 0 ? 1 : -1);
  };

  const wheelRef = useRef();
  wheelRef.current = (e) => {
    e.preventDefault();
    if (show || cropping) return;
    const rect = stageRef.current.getBoundingClientRect();
    zoomBy(Math.exp(-e.deltaY * 0.0016), e.clientX - rect.left, e.clientY - rect.top);
  };
  useEffect(() => {
    const el = stageRef.current;
    const wheel = (e) => wheelRef.current(e);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  // Without this the browser turns a swipe into a fling and swallows the next tap.
  useEffect(() => {
    const el = stageRef.current;
    const hold = (e) => e.preventDefault();
    el.addEventListener('touchmove', hold, { passive: false });
    return () => el.removeEventListener('touchmove', hold);
  }, []);

  useEffect(() => {
    if (!show?.playing || list.length < 2) return undefined;
    const t = setTimeout(() => onShow(list[(index + 1) % list.length].id), show.secs * 1000);
    return () => clearTimeout(t);
  }, [show?.playing, show?.secs, item.id, list.length]);

  const startShow = () => leave(() => { setPanel(null); setZoom(null); setShow({ playing: true, secs: 4 }); stageRef.current.focus(); });

  const keys = useRef();
  keys.current = (e) => {
    if (e.target.closest?.('input, textarea, select') || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (k === 'ArrowLeft') step(-1);
    else if (k === 'ArrowRight') step(1);
    else if (k === 'Escape') {
      if (show) setShow(null);
      else if (panel) setPanel(null);
      else leave(onClose);
    } else if (k === ' ' && !e.target.closest('button')) { if (show) setShow({ ...show, playing: !show.playing }); else startShow(); }
    else if (show) return;
    else if (k === '+' || k === '=') zoomBy(1.25);
    else if (k === '-') zoomBy(0.8);
    else if (k === '0') setZoom(null);
    else if (k === 'r') turn(1);
    else if (k === 'f') onFavourite(item);
    else if (k === 'i') setPanel(panel === 'info' ? null : 'info');
    else if (k === 'Delete') onTrash(item);
    else if (k === 'Enter' && cropping) applyCrop();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  useEffect(() => {
    // Keys also count when a vanished button has dropped the focus to the page.
    const onKey = (e) => {
      if (ctx.window.el.contains(e.target) || (e.target === document.body && ctx.window.isFocused() && !document.querySelector('.modal-back, .menu'))) keys.current(e);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const pct = (v) => Math.round(v * 100) + '%';
  const download = () => { const a = Object.assign(document.createElement('a'), { href: ctx.fs.url(item.path, { download: true }), download: item.name }); document.body.append(a); a.click(); a.remove(); };
  const sketch = () => leave((target = item) => ctx.openApp('sketch', { path: target.path }));
  const phone = isPhone();
  // A phone keeps Favourite and Trash in reach; everything else shares one menu.
  const more = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    ctx.contextMenu({ x: r.right - 220, y: r.bottom + 4 }, [
      { label: 'Start slideshow', icon: 'play', onClick: startShow },
      { label: 'Rotate left', icon: 'rotate-ccw', onClick: () => turn(-1) },
      { label: 'Rotate right', icon: 'rotate-cw', onClick: () => turn(1) },
      { label: 'Flip horizontally', icon: 'arrow-right', onClick: () => mirror('h') },
      { label: 'Flip vertically', icon: 'arrow-up-down', onClick: () => mirror('v') },
      { label: 'Adjust', icon: 'sliders-horizontal', onClick: () => setPanel('adjust') },
      { label: 'Crop', icon: 'crop', onClick: startCrop },
      'separator',
      { label: 'Info', icon: 'info', onClick: () => setPanel('info') },
      { label: 'Rename', icon: 'pencil', onClick: () => onRename(item) },
      { label: 'Move to folder…', icon: 'folder', onClick: () => onMove(item) },
      { label: 'Edit in Sketch', icon: 'brush', onClick: sketch },
      { label: 'Download', icon: 'download', onClick: download },
    ]);
  };
  const closePanel = phone && html`<${IconButton} icon="x" title="Close panel" class="gallery-closepanel" onClick=${() => setPanel(null)} />`;
  return html`<div class=${cls('gallery-viewer', show && 'slides')}>
    ${!show && html`<div class="toolbar gallery-vbar">
      <${Button} icon="arrow-left" small onClick=${() => leave(onClose)} title="Back to the grid">Back<//>
      <span class="title ellipsis" title=${item.path}>${item.name}</span>
      <span class="muted small">${index + 1} of ${list.length}</span>
      <div class="spacer"></div>
      <${IconButton} icon="star" class=${item.starred ? 'gallery-starred' : ''} active=${!!item.starred} title=${item.starred ? 'Remove from favourites' : 'Add to favourites'} onClick=${() => onFavourite(item)} />
      ${phone ? html`
      <${IconButton} icon="trash-2" title="Move to Trash" onClick=${() => onTrash(item)} />
      <${IconButton} icon="more-horizontal" title="More actions" onClick=${more} />` : html`
      <${IconButton} icon="play" title="Start slideshow" onClick=${startShow} />
      <${IconButton} icon="rotate-ccw" title="Rotate left" onClick=${() => turn(-1)} />
      <${IconButton} icon="rotate-cw" title="Rotate right" onClick=${() => turn(1)} />
      <button type="button" class="iconbtn" title="Flip horizontally" aria-label="Flip horizontally" onClick=${() => mirror('h')}><${FlipIcon} /></button>
      <button type="button" class="iconbtn" title="Flip vertically" aria-label="Flip vertically" onClick=${() => mirror('v')}><${FlipIcon} turn=${90} /></button>
      <${Button} icon="sliders-horizontal" small active=${panel === 'adjust'} onClick=${() => setPanel(panel === 'adjust' ? null : 'adjust')}>Adjust<//>
      <${Button} icon="crop" small active=${cropping} onClick=${() => (cropping ? setPanel(null) : startCrop())}>Crop<//>
      <${Button} icon="brush" small onClick=${sketch}>Edit in Sketch<//>
      <${IconButton} icon="info" title="Info" active=${panel === 'info'} onClick=${() => setPanel(panel === 'info' ? null : 'info')} />
      <${IconButton} icon="download" title="Download" onClick=${download} />
      <${IconButton} icon="trash-2" title="Move to Trash" onClick=${() => onTrash(item)} />`}
    </div>`}
    ${cropping && html`<div class="gallery-subbar">
      <span class="muted small">Drag the box or its corners.</span>
      ${RATIOS.map(([name, r]) => html`<${Button} small active=${ratio === r} onClick=${() => chooseRatio(r)}>${name}<//>`)}
      <div class="spacer"></div>
      <span class="muted small">${box ? `${Math.round(box.w)} × ${Math.round(box.h)}` : ''}</span>
      <${Button} small onClick=${() => setPanel(null)}>Cancel<//>
      <${Button} small variant="primary" onClick=${applyCrop}>Apply crop<//>
    </div>`}
    ${!show && !cropping && isEdited(edit) && html`<div class="gallery-subbar">
      <span class="small">Changes are not saved yet. The original stays as it is.</span>
      <div class="spacer"></div>
      <${Button} small onClick=${() => { setEdit(NO_EDIT); setZoom(null); }}>Reset<//>
      <${Button} small variant="primary" icon="save" disabled=${busy} onClick=${saveCopy}>Save a copy<//>
    </div>`}
    <div class="gallery-body">
      <div class="gallery-stage" ref=${stageRef} tabindex="0" onContextMenu=${(e) => {
        e.preventDefault();
        if (cropping) return;
        ctx.contextMenu(e, [
          { label: item.starred ? 'Remove from favourites' : 'Add to favourites', icon: 'star', onClick: () => onFavourite(item) },
          { label: 'Start slideshow', icon: 'play', onClick: startShow },
          { label: 'Fit to window', icon: 'maximize-2', onClick: () => setZoom(null) },
          { label: 'Edit in Sketch', icon: 'brush', onClick: () => leave((target = item) => ctx.openApp('sketch', { path: target.path })) },
          { label: 'Rename', icon: 'pencil', onClick: () => onRename(item) },
          { label: 'Move to folder…', icon: 'folder', onClick: () => onMove(item) },
          'separator',
          { label: 'Move to Trash', icon: 'trash-2', danger: true, onClick: () => onTrash(item) },
        ]);
      }} onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerCancel=${up}
        onDblClick=${(e) => { if (cropping || show || e.target.closest('button')) return; if (zoom) setZoom(null); else { const r = stageRef.current.getBoundingClientRect(); zoomBy(Math.max(2, 1 / z), e.clientX - r.left, e.clientY - r.top); } }}>
        ${!img && html`<div class="gallery-loading muted">Loading…</div>`}
        ${img && (useCanvas
          ? html`<canvas key="edit" ref=${canvasRef} class="gallery-picture" aria-label=${item.name} style=${`left:${left}px;top:${top}px;width:${shown.w * z}px;height:${shown.h * z}px`}></canvas>`
          : html`<img key=${item.id} class="gallery-picture" src=${src} alt=${item.name} draggable="false" style=${`left:${left}px;top:${top}px;width:${shown.w * z}px;height:${shown.h * z}px`} />`)}
        ${img && cropping && box && html`<div class="gallery-crop" style=${`left:${left + box.x * z}px;top:${top + box.y * z}px;width:${box.w * z}px;height:${box.h * z}px`}><i></i><i></i><i></i><i></i></div>`}
        ${!show && !cropping && list.length > 1 && html`
          <button type="button" class="gallery-arrow left" title="Previous picture" aria-label="Previous picture" onClick=${() => step(-1)}><${Icon} name="chevron-left" size=${24} /></button>
          <button type="button" class="gallery-arrow right" title="Next picture" aria-label="Next picture" onClick=${() => step(1)}><${Icon} name="chevron-right" size=${24} /></button>`}
        ${!show && html`<div class="gallery-zoom">
          <${IconButton} icon="zoom-out" title="Zoom out" onClick=${() => zoomBy(0.8)} />
          <button type="button" class="btn btn-small btn-ghost" title="Actual size" onClick=${() => setZoom({ z: 1, x: 0, y: 0 })}>${pct(z)}</button>
          <${IconButton} icon="zoom-in" title="Zoom in" onClick=${() => zoomBy(1.25)} />
          <${IconButton} icon="maximize-2" title="Fit to window" onClick=${() => setZoom(null)} />
        </div>`}
        ${show && html`<div class="gallery-slidebar">
          <${IconButton} icon="skip-back" title="Previous picture" onClick=${() => step(-1)} />
          <${IconButton} icon=${show.playing ? 'pause' : 'play'} title=${show.playing ? 'Pause slideshow' : 'Resume slideshow'} onClick=${() => setShow({ ...show, playing: !show.playing })} />
          <${IconButton} icon="skip-forward" title="Next picture" onClick=${() => step(1)} />
          <select class="input" aria-label="Seconds per picture" value=${show.secs} onChange=${(e) => setShow({ ...show, secs: +e.target.value })}>${[2, 4, 8].map((s) => html`<option value=${s}>${s} s</option>`)}</select>
          <span class="small ellipsis">${item.name} · ${index + 1}/${list.length}</span>
          <${IconButton} icon="x" title="End slideshow" onClick=${() => setShow(null)} />
        </div>`}
      </div>
      ${!show && panel === 'adjust' && html`<div class="gallery-panel">
        <div class="side-title">Adjustments${closePanel}</div>
        ${ADJUST.map((a) => html`<div class="gallery-slider" key=${a.key}><span>${a.label}<output>${edit[a.key]}${a.unit}</output></span>
          <input type="range" aria-label=${a.label} min=${a.min} max=${a.max} value=${edit[a.key]} onInput=${(e) => setEdit({ ...edit, [a.key]: +e.target.value })} onDblClick=${() => setEdit({ ...edit, [a.key]: a.base })} /></div>`)}
        <${Button} small onClick=${() => setEdit({ ...edit, ...Object.fromEntries(ADJUST.map((a) => [a.key, a.base])) })}>Reset adjustments<//>
        <${Button} small variant="primary" icon="save" disabled=${busy || !isEdited(edit)} onClick=${saveCopy}>Save a copy<//>
      </div>`}
      ${!show && panel === 'info' && html`<div class="gallery-panel gallery-info">
        <div class="side-title">Info${closePanel}</div>
        <dl>
          <dt>Name</dt><dd>${item.name}</dd>
          <dt>Folder</dt><dd>${ctx.paths.dirname(item.path)}</dd>
          <dt>Dimensions</dt><dd>${img ? `${img.naturalWidth} × ${img.naturalHeight} px` : '…'}</dd>
          <dt>Size</dt><dd>${fmt.bytes(item.size)}</dd>
          <dt>Type</dt><dd>${item.mime || ctx.paths.extname(item.name).slice(1).toUpperCase()}</dd>
          <dt>Added</dt><dd>${fmt.date(item.created)}, ${fmt.time(item.created)}</dd>
          <dt>Changed</dt><dd>${fmt.date(item.modified)}, ${fmt.time(item.modified)}</dd>
          <dt>Favourite</dt><dd>${item.starred ? 'Yes' : 'No'}</dd>
        </dl>
        <${Button} small icon="pencil" onClick=${() => onRename(item)}>Rename<//>
        <${Button} small icon="folder" onClick=${() => onMove(item)}>Move to folder<//>
        <${Roots} key=${item.id} ctx=${ctx} item=${fileRef(item)} />
      </div>`}
    </div>
  </div>`;
}
