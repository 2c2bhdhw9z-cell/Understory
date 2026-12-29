// The picture editing pipeline: rotate and flip, then crop, then adjustments.
export const ADJUST = [
  { key: 'brightness', label: 'Brightness', min: 20, max: 200, base: 100, unit: '%' },
  { key: 'contrast', label: 'Contrast', min: 20, max: 200, base: 100, unit: '%' },
  { key: 'saturation', label: 'Saturation', min: 0, max: 200, base: 100, unit: '%' },
  { key: 'warmth', label: 'Warmth', min: -100, max: 100, base: 0, unit: '' },
  { key: 'blur', label: 'Blur', min: 0, max: 20, base: 0, unit: ' px' },
];
export const NO_EDIT = { rot: 0, flipH: false, flipV: false, crop: null, brightness: 100, contrast: 100, saturation: 100, warmth: 0, blur: 0 };
export const isEdited = (e) => Object.keys(NO_EDIT).some((k) => e[k] !== NO_EDIT[k]);

/** Size of the picture after rotation, before any crop. */
export const turned = (nw, nh, rot) => (rot % 180 ? { w: nh, h: nw } : { w: nw, h: nh });

/** Turns what is on screen a quarter (dir 1 = clockwise), keeping the crop on the same pixels. */
export function rotate(edit, dir, nw, nh) {
  const { w, h } = turned(nw, nh, edit.rot);
  const c = edit.crop;
  const crop = c && (dir > 0 ? { x: h - c.y - c.h, y: c.x, w: c.h, h: c.w } : { x: c.y, y: w - c.x - c.w, w: c.h, h: c.w });
  return { ...edit, rot: (edit.rot + dir * 90 + 360) % 360, flipH: edit.flipV, flipV: edit.flipH, crop };
}
export function flip(edit, axis, nw, nh) {
  const { w, h } = turned(nw, nh, edit.rot);
  const c = edit.crop;
  if (axis === 'h') return { ...edit, flipH: !edit.flipH, crop: c && { ...c, x: w - c.x - c.w } };
  return { ...edit, flipV: !edit.flipV, crop: c && { ...c, y: h - c.y - c.h } };
}

/** Renders the edited picture, no larger than maxSide on its long side. */
export function renderEdit(img, edit, maxSide = 6000) {
  const nw = img.naturalWidth;
  const nh = img.naturalHeight;
  const full = turned(nw, nh, edit.rot);
  const crop = edit.crop || { x: 0, y: 0, w: full.w, h: full.h };
  const scale = Math.min(1, maxSide / Math.max(crop.w, crop.h));
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(crop.w * scale));
  out.height = Math.max(1, Math.round(crop.h * scale));
  const g = out.getContext('2d', { willReadFrequently: true });
  const draw = (filter) => {
    g.save();
    g.filter = filter;
    g.scale(scale, scale);
    g.translate(full.w / 2 - crop.x, full.h / 2 - crop.y);
    g.scale(edit.flipH ? -1 : 1, edit.flipV ? -1 : 1);
    g.rotate((edit.rot * Math.PI) / 180);
    g.drawImage(img, -nw / 2, -nh / 2, nw, nh);
    g.restore();
  };
  const tone = `brightness(${edit.brightness}%) contrast(${edit.contrast}%) saturate(${edit.saturation}%)`;
  draw(tone);
  // The blurred pass goes over the sharp one, so the borders never fade to transparent.
  if (edit.blur) draw(`${tone} blur(${edit.blur * scale}px)`);
  if (edit.warmth) {
    const data = g.getImageData(0, 0, out.width, out.height);
    const d = data.data;
    const k = edit.warmth * 0.55;
    for (let i = 0; i < d.length; i += 4) {
      d[i] += k;
      d[i + 1] += k * 0.15;
      d[i + 2] -= k;
    }
    g.putImageData(data, 0, 0);
  }
  return out;
}
