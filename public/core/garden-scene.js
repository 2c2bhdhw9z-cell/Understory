/**
 * The forest floor, painted procedurally. createScene(host, { seed, weather }) → { update(opts), destroy() }.
 * Scenery is painted once on a canvas (again on resize, theme, time of day or weather);
 * fireflies, rain and snow live on a second canvas that only animates when there is something to move.
 */
const TAU = Math.PI * 2;

/** Which light the forest is in, by the local clock. */
export function phaseAt(date = new Date()) {
  const h = date.getHours() + date.getMinutes() / 60;
  if (h < 5 || h >= 20.5) return 'night';
  if (h < 8) return 'dawn';
  if (h < 17) return 'day';
  return 'dusk';
}

export function hashText(text) {
  let h = 2166136261;
  for (const ch of String(text)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

export function seeded(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.between = (lo, hi) => lo + next() * (hi - lo);
  next.pick = (list) => list[Math.floor(next() * list.length)];
  return next;
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => { const x = rgb(a); const y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * t)); };
const alpha = (a, o) => `rgba(${rgb(a).join(',')},${o})`;

const palette = (sky, haze, far, trunk, canopy, ridges, moss, litter, stone, fern, near, caps, stem, light, shade) =>
  ({ sky, haze, far, trunk, canopy, ridges, moss, litter, stone, fern, near, caps, stem, light, shade });

// "Dusk" theme variants are deep and calm; "Mist" variants are pale and hazy.
const PALETTES = {
  night: {
    dark: palette(['#050d17', '#0a1a23', '#17332a'], '#13291f', '#0f221d', '#08130f', ['#040b07', '#07110c', '#0b1a10'],
      [['#173021', '#102417'], ['#152718', '#0e1c11'], ['#13200f', '#080f09']], ['#2c4b2d', '#3b6037', '#1f3a22', '#46693a'],
      ['#4a3620', '#553d25', '#39371d', '#452b1c'], ['#47534d', '#1f2824'], ['#1b3826', '#24472d', '#163020'], ['#0a1a11', '#0f2417'],
      ['#8a4836', '#9a784f', '#6a4763'], '#b3a88c', '#bcd6ff', 0.5),
    light: palette(['#687c9a', '#8ca1b3', '#bccbc4'], '#8ea6a0', '#778e8c', '#4a5e59', ['#2d443c', '#39524a', '#263d35'],
      [['#83a08c', '#6a8573'], ['#6e887a', '#586f61'], ['#546c5d', '#3d5245']], ['#6d8f70', '#85a882', '#58775c', '#9ab894'],
      ['#8a7358', '#9a8064', '#6f7052', '#7c5f4d'], ['#b9c6c2', '#73857f'], ['#557a62', '#67907a', '#456652'], ['#2e4b3c', '#3b5c4a'],
      ['#9c6a62', '#bca584', '#8a6c8c'], '#e4e0cf', '#f2f7ff', 0.16),
  },
  dawn: {
    dark: palette(['#263649', '#66677a', '#d89a7c'], '#8b7f76', '#5d5d5c', '#2b312c', ['#11201b', '#192c23', '#213427'],
      [['#617158', '#3d4d39'], ['#4a5c3e', '#2f3f29'], ['#32422b', '#152017']], ['#728f4f', '#8ea75d', '#567440', '#a6b768'],
      ['#96672e', '#7f5029', '#b08a44', '#72422a'], ['#8f978c', '#4a524a'], ['#4a7040', '#5f8a4b', '#385a33'], ['#19301f', '#243f28'],
      ['#bb5f43', '#c9a36b', '#94607c'], '#e2d7bd', '#ffc9a0', 0.36),
    light: palette(['#c6d5e3', '#ebe0d8', '#f9d2b4'], '#d9cabb', '#c3b6a8', '#8d8977', ['#7b9474', '#6c8666', '#90a580'],
      [['#c1c9a3', '#a2ac87'], ['#aab68a', '#8c996f'], ['#8c9d6b', '#66764c']], ['#86a352', '#a1ba60', '#6e8d44', '#b9c872'],
      ['#c28a45', '#ab6e37', '#d6aa5c', '#99603c'], ['#dcdcd0', '#a2a495'], ['#66904a', '#80a85c', '#54803f'], ['#466b3a', '#5b824a'],
      ['#c96a4c', '#ddb375', '#ad6b88'], '#f6eeda', '#ffe3c2', 0.1),
  },
  day: {
    dark: palette(['#274539', '#40684f', '#7c9a68'], '#5f815c', '#46654f', '#2c3b29', ['#13291b', '#1b3724', '#25452a'],
      [['#4b6b40', '#33492d'], ['#3c5832', '#283d23'], ['#2c4126', '#142117']], ['#6f9b4a', '#8cb458', '#557d3b', '#a0c668'],
      ['#ac7830', '#8e5b2a', '#c29746', '#7f4b27'], ['#97a297', '#505c53'], ['#4f813f', '#69994a', '#3b6533'], ['#1d3a21', '#2a4f2f'],
      ['#c4603f', '#d3aa6b', '#9c5b7b'], '#e8dec2', '#ffe8a8', 0.3),
    light: palette(['#c9e0d0', '#e3eed8', '#f5f2d8'], '#c2d6b3', '#adc3a4', '#86997a', ['#7b9d68', '#688d59', '#8fae78'],
      [['#bdd29d', '#9fb984'], ['#a7c285', '#8ba76d'], ['#8aa966', '#66834b']], ['#79a54b', '#95bf5a', '#66903f', '#adcd6c'],
      ['#cc923f', '#b27330', '#dfb257', '#9c5c31'], ['#dde2d6', '#9da797'], ['#5c8f44', '#7aaa57', '#497937'], ['#3c6832', '#537f42'],
      ['#d2653f', '#e2b66e', '#b2668b'], '#f7efd9', '#fff6c8', 0.08),
  },
  dusk: {
    dark: palette(['#1b1e36', '#4b3250', '#bd6a48'], '#6b4a52', '#4c3945', '#241d24', ['#0d1817', '#142220', '#1b2a22'],
      [['#4a4b3a', '#2c3228'], ['#363e2a', '#212a1d'], ['#252d1e', '#0f150f']], ['#69763d', '#818a45', '#505f30', '#98964a'],
      ['#9c5a2c', '#844427', '#ae7a3c', '#6d3425'], ['#8d8890', '#443f48'], ['#3c5a35', '#4c6d3c', '#2f482b'], ['#121f17', '#1b2d1e'],
      ['#ad5138', '#bd9160', '#87506f'], '#d8c9ae', '#ffb467', 0.42),
    light: palette(['#b7b4d0', '#e8c2b4', '#f7be86'], '#cda68e', '#b39080', '#7d6b5f', ['#5d6f57', '#50604b', '#6f7f5f'],
      [['#b4aa79', '#978e63'], ['#9c955f', '#817c4f'], ['#7d7b47', '#575832']], ['#8e8f45', '#a8a552', '#737638', '#c0b45e'],
      ['#c47a3a', '#a85c31', '#d99b4a', '#8e4a33'], ['#dacfcb', '#98898a'], ['#6a7f40', '#83974c', '#566a34'], ['#48592f', '#5d6e3b'],
      ['#bf5a3c', '#d3a066', '#9e5a7c'], '#f2e6cf', '#ffd19a', 0.12),
  },
};

function weathered(p, weather, theme) {
  if (weather === 'rain') {
    const grey = theme === 'dark' ? '#2a3742' : '#9fb0bd';
    const t = (c, k) => mix(c, grey, k);
    return { ...p, sky: p.sky.map((c) => t(c, 0.6)), haze: t(p.haze, 0.45), far: t(p.far, 0.3), ridges: p.ridges.map((r) => r.map((c) => t(c, 0.18))), moss: p.moss.map((c) => t(c, 0.12)), light: t(p.light, 0.6), shade: p.shade + 0.04 };
  }
  if (weather === 'snow') {
    const snow = theme === 'dark' ? '#a3b8cc' : '#f4f8fb';
    const t = (c, k) => mix(c, snow, k);
    return { ...p, sky: p.sky.map((c) => t(c, theme === 'dark' ? 0.18 : 0.45)), haze: t(p.haze, 0.4), far: t(p.far, 0.25), canopy: p.canopy.map((c) => t(c, 0.12)), ridges: p.ridges.map(([a, b]) => [t(a, 0.7), t(b, 0.42)]), moss: p.moss.map((c) => t(c, 0.3)), fern: p.fern.map((c) => t(c, 0.28)), litter: p.litter.map((c) => t(c, 0.3)) };
  }
  return p;
}

// ---------------------------------------------------------------- shapes

function sheet(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

/**
 * A soft layer: draw() paints on a small sheet which is blurred once and laid back over the scene.
 * (Putting a blur filter on the scene itself would blur every single shape and takes seconds.)
 */
function soft(c, W, H, { res, blur = 0, blend = 'source-over' }, draw) {
  const small = sheet(W * res, H * res);
  const s = small.getContext('2d');
  s.scale(res, res);
  draw(s);
  let out = small;
  if (blur) {
    out = sheet(small.width, small.height);
    const o = out.getContext('2d');
    o.filter = `blur(${Math.max(0.6, blur * res)}px)`;
    o.drawImage(small, 0, 0);
  }
  c.save();
  c.globalCompositeOperation = blend;
  c.drawImage(out, 0, 0, W, H);
  c.restore();
}

/** A pointed leaf from (x, y) towards angle. */
function leaf(c, x, y, len, wid, angle) {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const mx = x + dx * len * 0.5;
  const my = y + dy * len * 0.5;
  c.beginPath();
  c.moveTo(x, y);
  c.quadraticCurveTo(mx - dy * wid, my + dx * wid, x + dx * len, y + dy * len);
  c.quadraticCurveTo(mx + dy * wid, my - dx * wid, x, y);
  c.fill();
}

/** A fern frond along a quadratic curve, with paired leaflets that shrink towards the tip. */
function frond(c, r, [x0, y0], [cx, cy], [x1, y1], size, color) {
  const at = (t) => [(1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t * t * x1, (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t * t * y1];
  const slope = (t) => Math.atan2(2 * (1 - t) * (cy - y0) + 2 * t * (y1 - cy), 2 * (1 - t) * (cx - x0) + 2 * t * (x1 - cx));
  const length = Math.hypot(cx - x0, cy - y0) + Math.hypot(x1 - cx, y1 - cy);
  c.strokeStyle = color;
  c.fillStyle = color;
  c.lineWidth = Math.max(1, size * 0.09);
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(x0, y0);
  c.quadraticCurveTo(cx, cy, x1, y1);
  c.stroke();
  const step = Math.max(0.035, (size * 0.34) / length);
  for (let t = 0.1; t < 0.97; t += step) {
    const [px, py] = at(t);
    const a = slope(t);
    const l = size * (1 - t * 0.72) * r.between(0.85, 1.12);
    leaf(c, px, py, l, l * 0.3, a + 1.08);
    leaf(c, px, py, l, l * 0.3, a - 1.08);
  }
  leaf(c, x1, y1, size * 0.45, size * 0.12, slope(1));
}

/** A clump of fronds rising from one point. */
function clump(c, r, x, y, reach, colors, { fronds = 7, spread = 1 } = {}) {
  for (let i = 0; i < fronds; i++) {
    const u = fronds === 1 ? 0.5 : i / (fronds - 1);
    const a = -Math.PI / 2 + (u - 0.5) * 2.5 * spread + r.between(-0.12, 0.12);
    const len = reach * r.between(0.7, 1.05);
    const tip = [x + Math.cos(a) * len, y + Math.sin(a) * len * 0.82 + len * 0.22 * Math.abs(Math.cos(a))];
    const ctrl = [x + Math.cos(a) * len * 0.42, y + Math.sin(a) * len * 1.04];
    frond(c, r, [x, y], ctrl, tip, reach * 0.14, r.pick(colors));
  }
}

function blob(c, r, x, y, rx, ry, points = 9, jitter = 0.16) {
  const pts = Array.from({ length: points }, (_, i) => {
    const a = (i / points) * TAU;
    const k = 1 + r.between(-jitter, jitter);
    return [x + Math.cos(a) * rx * k, y + Math.sin(a) * ry * k];
  });
  const mid = (i) => [(pts[i][0] + pts[(i + 1) % points][0]) / 2, (pts[i][1] + pts[(i + 1) % points][1]) / 2];
  c.beginPath();
  c.moveTo(...mid(points - 1));
  for (let i = 0; i < points; i++) c.quadraticCurveTo(...pts[i], ...mid(i));
  c.closePath();
}

function trunk(c, r, x, baseY, topY, w, color, bark) {
  const lean = r.between(-w * 0.8, w * 0.8);
  const midY = (baseY + topY) / 2;
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(x - w * 1.05, baseY + w * 0.3);
  c.quadraticCurveTo(x - w * 0.45, baseY - w * 0.9, x - w * 0.46, baseY - w * 2.2);
  c.quadraticCurveTo(x - w * 0.5 + lean * 0.3, midY, x - w * 0.36 + lean, topY);
  c.lineTo(x + w * 0.36 + lean, topY);
  c.quadraticCurveTo(x + w * 0.5 + lean * 0.3, midY, x + w * 0.46, baseY - w * 2.2);
  c.quadraticCurveTo(x + w * 0.45, baseY - w * 0.9, x + w * 1.05, baseY + w * 0.3);
  c.closePath();
  c.fill();
  if (!bark) return;
  c.save();
  c.clip();
  c.lineCap = 'round';
  for (let i = 0; i < Math.ceil(w / 3); i++) {
    const bx = x + r.between(-w * 0.45, w * 0.45);
    let by = r.between(topY, baseY);
    c.strokeStyle = i % 3 ? alpha('#000000', 0.28) : alpha(bark, 0.16);
    c.lineWidth = r.between(1, 2.6);
    c.beginPath();
    c.moveTo(bx + lean * (1 - (by - topY) / (baseY - topY)), by);
    for (let k = 0; k < 4; k++) c.lineTo(bx + r.between(-3, 3) + lean * 0.5, (by += r.between(14, 34)));
    c.stroke();
  }
  const g = c.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
  g.addColorStop(0, alpha(bark, 0.22));
  g.addColorStop(0.45, alpha(bark, 0));
  g.addColorStop(1, 'rgba(0,0,0,.25)');
  c.fillStyle = g;
  c.fillRect(x - w * 2, topY, w * 4, baseY - topY + w);
  c.restore();
}

/** A rolling band of ground; returns a function giving its height at x. */
function ridge(c, r, W, H, base, amp, [top, bottom]) {
  const step = Math.max(90, W / 11);
  const pts = [];
  for (let x = -step; x <= W + step * 2; x += step) pts.push([x, base + r.between(-amp, amp)]);
  c.beginPath();
  c.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length - 1; i++) c.quadraticCurveTo(...pts[i], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
  c.lineTo(W + step, H + 10);
  c.lineTo(-step, H + 10);
  c.closePath();
  const g = c.createLinearGradient(0, base - amp, 0, base + (H - base) * 0.9);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  c.fillStyle = g;
  c.fill();
  return (x) => {
    let i = 1;
    while (i < pts.length - 2 && x > (pts[i][0] + pts[i + 1][0]) / 2) i++;
    const from = [(pts[i - 1][0] + pts[i][0]) / 2, (pts[i - 1][1] + pts[i][1]) / 2];
    const to = [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2];
    const t = Math.min(1, Math.max(0, (x - from[0]) / (to[0] - from[0])));
    return (1 - t) ** 2 * from[1] + 2 * (1 - t) * t * pts[i][1] + t * t * to[1];
  };
}

/** Cushions of moss with a fuzz of tiny blades along a ridge. */
function mossCrest(c, r, W, yAt, colors, density, scale) {
  for (let x = r.between(0, 30); x < W; x += r.between(14, 46) / density) {
    const y = yAt(x) + r.between(2, 12) * scale;
    const w = r.between(8, 30) * scale;
    const color = r.pick(colors);
    const soft = c.createLinearGradient(0, y - w * 0.34, 0, y + w * 0.3);
    soft.addColorStop(0, alpha(color, 0.9));
    soft.addColorStop(1, alpha(color, 0));
    c.fillStyle = soft;
    c.beginPath();
    c.ellipse(x, y, w, w * 0.34, 0, 0, TAU);
    c.fill();
    c.strokeStyle = color;
    c.lineWidth = Math.max(0.8, 1.1 * scale);
    for (let i = 0; i < w * 0.7; i++) {
      const bx = x + r.between(-w, w);
      const top = y - Math.sqrt(Math.max(0, 1 - ((bx - x) / w) ** 2)) * w * 0.34;
      c.beginPath();
      c.moveTo(bx, top + 2);
      c.lineTo(bx + r.between(-2, 2) * scale, top - r.between(2, 7) * scale);
      c.stroke();
    }
  }
}

function grass(c, r, x, y, h, color) {
  c.strokeStyle = color;
  c.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    const dx = r.between(-h * 0.55, h * 0.55);
    c.lineWidth = r.between(0.9, 2);
    c.beginPath();
    c.moveTo(x + r.between(-5, 5), y);
    c.quadraticCurveTo(x + dx * 0.25, y - h * r.between(0.6, 1), x + dx, y - h * r.between(0.45, 0.95));
    c.stroke();
  }
}

function stone(c, r, x, y, w, p, snow) {
  const h = w * r.between(0.48, 0.68);
  c.fillStyle = 'rgba(0,0,0,.25)';
  c.beginPath();
  c.ellipse(x + w * 0.08, y + h * 0.42, w * 0.62, h * 0.24, 0, 0, TAU);
  c.fill();
  const g = c.createLinearGradient(x, y - h / 2, x + w * 0.2, y + h / 2);
  g.addColorStop(0, p.stone[0]);
  g.addColorStop(1, p.stone[1]);
  blob(c, r, x, y, w / 2, h / 2, 8, 0.12);
  c.fillStyle = g;
  c.fill();
  c.save();
  c.clip();
  c.fillStyle = snow ? alpha('#eef4fa', 0.92) : alpha(r.pick(p.moss), 0.9);
  blob(c, r, x - w * 0.1, y - h * 0.48, w * 0.46, h * 0.3, 11, 0.3);
  c.fill();
  c.fillStyle = 'rgba(255,255,255,.14)';
  for (let i = 0; i < w / 5; i++) c.fillRect(x + r.between(-w, w) / 2, y + r.between(-h, h) / 2, 1.6, 1.6);
  c.restore();
}

function mushroom(c, r, x, y, s, cap, stem, snow = false) {
  const tilt = r.between(-0.22, 0.22);
  c.save();
  c.translate(x, y);
  c.rotate(tilt);
  c.fillStyle = 'rgba(0,0,0,.22)';
  c.beginPath();
  c.ellipse(0, 1, s * 0.7, s * 0.14, 0, 0, TAU);
  c.fill();
  c.fillStyle = stem;
  c.beginPath();
  c.moveTo(-s * 0.2, 0);
  c.quadraticCurveTo(-s * 0.06, -s * 0.6, -s * 0.12, -s);
  c.lineTo(s * 0.12, -s);
  c.quadraticCurveTo(s * 0.08, -s * 0.6, s * 0.2, 0);
  c.closePath();
  c.fill();
  const g = c.createLinearGradient(0, -s * 1.6, 0, -s * 0.9);
  g.addColorStop(0, mix(cap, '#ffffff', 0.2));
  g.addColorStop(1, mix(cap, '#000000', 0.18));
  c.fillStyle = g;
  c.beginPath();
  c.moveTo(-s * 0.72, -s * 0.92);
  c.bezierCurveTo(-s * 0.7, -s * 1.75, s * 0.7, -s * 1.75, s * 0.72, -s * 0.92);
  c.quadraticCurveTo(0, -s * 0.74, -s * 0.72, -s * 0.92);
  c.fill();
  c.fillStyle = alpha(stem, 0.75);
  for (let i = 0; i < 4; i++) {
    c.beginPath();
    c.ellipse(r.between(-s * 0.4, s * 0.4), -s * r.between(1.12, 1.42), s * 0.07, s * 0.05, 0, 0, TAU);
    c.fill();
  }
  if (snow) {
    c.fillStyle = 'rgba(240,246,252,.95)';
    c.beginPath();
    c.moveTo(-s * 0.5, -s * 1.36);
    c.bezierCurveTo(-s * 0.4, -s * 1.75, s * 0.4, -s * 1.75, s * 0.5, -s * 1.36);
    c.quadraticCurveTo(0, -s * 1.46, -s * 0.5, -s * 1.36);
    c.fill();
  }
  c.restore();
}

/** A gnarled root: a tapering shape with a lit upper edge. */
function root(c, from, ctrl, to, width, color, light) {
  const at = (t, i) => (1 - t) ** 2 * from[i] + 2 * (1 - t) * t * ctrl[i] + t * t * to[i];
  const upper = [];
  const lower = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const x = at(t, 0) + Math.sin(t * 9 + width) * width * 0.14;
    const y = at(t, 1) + Math.sin(t * 13 + width) * width * 0.11;
    const half = (width * (1 - t) ** 1.3 + 0.6) / 2;
    upper.push([x, y - half]);
    lower.unshift([x, y + half]);
  }
  c.fillStyle = color;
  c.beginPath();
  for (const [i, point] of [...upper, ...lower].entries()) c[i ? 'lineTo' : 'moveTo'](...point);
  c.fill();
  c.strokeStyle = alpha(light, 0.2);
  c.lineWidth = 1.4;
  c.beginPath();
  upper.slice(0, -2).forEach((point, i) => c[i ? 'lineTo' : 'moveTo'](...point));
  c.stroke();
}

/** A fallen, mossy trunk with its rings showing at one end. */
function log(c, r, x, y, len, thick, p, bark, snow) {
  const wood = mix(bark, p.light, 0.3);
  c.save();
  c.translate(x, y);
  c.rotate(r.between(-0.07, -0.02));
  c.fillStyle = 'rgba(0,0,0,.3)';
  c.beginPath();
  c.ellipse(len * 0.5, thick * 0.5, len * 0.58, thick * 0.3, 0, 0, TAU);
  c.fill();
  const g = c.createLinearGradient(0, -thick / 2, 0, thick / 2);
  g.addColorStop(0, mix(bark, p.light, 0.22));
  g.addColorStop(0.45, bark);
  g.addColorStop(1, mix(bark, '#000000', 0.45));
  c.fillStyle = g;
  c.beginPath();
  c.moveTo(0, -thick / 2);
  c.quadraticCurveTo(len * 0.5, -thick * 0.6, len, -thick * 0.42);
  c.lineTo(len, thick * 0.42);
  c.quadraticCurveTo(len * 0.5, thick * 0.62, 0, thick / 2);
  c.closePath();
  c.fill();
  c.strokeStyle = 'rgba(0,0,0,.28)';
  c.lineWidth = 1.4;
  for (let i = 0; i < len / 9; i++) {
    const sx = r.between(6, len - 24);
    const sy = r.between(-thick * 0.3, thick * 0.4);
    c.beginPath();
    c.moveTo(sx, sy);
    c.lineTo(sx + r.between(8, 30), sy + r.between(-2, 2));
    c.stroke();
  }
  c.fillStyle = mix(wood, '#d9b98a', 0.35);
  c.beginPath();
  c.ellipse(0, 0, thick * 0.3, thick * 0.5, 0, 0, TAU);
  c.fill();
  c.strokeStyle = alpha(bark, 0.75);
  c.lineWidth = 1.2;
  for (const k of [0.72, 0.46, 0.2]) {
    c.beginPath();
    c.ellipse(0, 0, thick * 0.3 * k, thick * 0.5 * k, 0, 0, TAU);
    c.stroke();
  }
  for (let i = 0; i < 7; i++) {
    const mx = r.between(thick * 0.5, len - 12);
    c.fillStyle = snow ? alpha('#eef4fa', 0.92) : alpha(r.pick(p.moss), 0.92);
    blob(c, r, mx, -thick * 0.48, r.between(10, 28), r.between(4, thick * 0.2), 9, 0.35);
    c.fill();
  }
  c.restore();
}

/** Foxfire: small mushrooms that shine on their own at night. */
function foxfire(c, r, x, y, s) {
  const halo = c.createRadialGradient(x, y - s, 0, x, y - s, s * 5);
  halo.addColorStop(0, 'rgba(120,240,200,.3)');
  halo.addColorStop(1, 'rgba(120,240,200,0)');
  c.fillStyle = halo;
  c.fillRect(x - s * 5, y - s * 6, s * 10, s * 10);
  for (let i = 0; i < 4; i++) {
    const k = s * r.between(0.45, 1);
    mushroom(c, r, x + (i - 1.5) * s * 0.85 + r.between(-3, 3), y + r.between(-3, 4), k, '#74d8b4', '#cdeedd');
  }
}

/** Soft snow lying along a crest, drawn before whatever stands on it. */
function drift(c, r, W, H, yAt, depth, theme) {
  soft(c, W, H, { res: 0.4, blur: 3 }, (s) => {
    s.fillStyle = alpha(theme === 'dark' ? '#c2d3e6' : '#ffffff', 0.55);
    for (let x = r.between(-20, 20); x < W + 40; x += r.between(30, 90)) {
      const w = r.between(26, 80);
      blob(s, r, x, yAt(x) + depth * r.between(0.6, 1.2), w, depth * r.between(0.5, 1), 10, 0.3);
      s.fill();
    }
  });
}

function canopyCluster(c, r, x, y, radius, p, snow) {
  const n = Math.round(radius * radius * 0.022) + 20;
  for (let i = 0; i < n; i++) {
    const d = Math.sqrt(r()) * radius;
    const a = r() * TAU;
    const px = x + Math.cos(a) * d * 1.35;
    const py = y + Math.sin(a) * d * 0.72;
    c.fillStyle = r.pick(p.canopy);
    leaf(c, px, py, r.between(13, 27), r.between(5, 10), Math.PI / 2 + r.between(-1.3, 1.3));
  }
  if (snow) {
    c.fillStyle = 'rgba(236,244,250,.5)';
    for (let i = 0; i < n / 7; i++) {
      c.beginPath();
      c.ellipse(x + r.between(-radius, radius), y + r.between(-radius, radius) * 0.6, r.between(2, 6), r.between(1.2, 3), 0, 0, TAU);
      c.fill();
    }
  }
}

function vine(c, r, x, length, p) {
  const sway = r.between(-30, 30);
  c.strokeStyle = p.canopy[1];
  c.lineWidth = 1.6;
  c.beginPath();
  c.moveTo(x, -5);
  c.quadraticCurveTo(x + sway, length * 0.55, x + sway * 0.4, length);
  c.stroke();
  for (let t = 0.12; t <= 1; t += 0.07) {
    const px = (1 - t) ** 2 * x + 2 * (1 - t) * t * (x + sway) + t * t * (x + sway * 0.4);
    const py = (1 - t) ** 2 * -5 + 2 * (1 - t) * t * length * 0.55 + t * t * length;
    c.fillStyle = r.pick(p.canopy);
    leaf(c, px, py, r.between(9, 16), r.between(4, 7), Math.PI / 2 + (Math.round(t * 50) % 2 ? 0.9 : -0.9));
  }
}

// ---------------------------------------------------------------- the painting

export function paintScene(c, W, H, { seed, phase, theme, weather }) {
  const p = weathered(PALETTES[phase][theme], weather, theme);
  const r = (name) => seeded(hashText(`${seed}:${name}`));
  const snow = weather === 'snow';
  const rain = weather === 'rain';

  const sky = c.createLinearGradient(0, 0, 0, H * 0.72);
  p.sky.forEach((color, i) => sky.addColorStop(i / (p.sky.length - 1), color));
  c.fillStyle = sky;
  c.fillRect(0, 0, W, H);

  // Sun or moon.
  const glowAt = (x, y, radius, color, strength) => {
    const g = c.createRadialGradient(x, y, 0, x, y, radius);
    g.addColorStop(0, alpha(color, strength));
    g.addColorStop(0.35, alpha(color, strength * 0.35));
    g.addColorStop(1, alpha(color, 0));
    c.fillStyle = g;
    c.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  };
  const lightX = W * { dawn: 0.2, day: 0.36, dusk: 0.79, night: 0.72 }[phase];
  if (phase === 'night') {
    const rs = r('stars');
    for (let i = 0; i < 110; i++) {
      c.fillStyle = alpha('#eaf2ff', rs.between(0.15, 0.75) * (rain || snow ? 0.3 : 1));
      c.fillRect(rs() * W, rs() * H * 0.45, rs.between(0.8, 1.9), rs.between(0.8, 1.9));
    }
    if (!rain && !snow && weather !== 'plain') {
      glowAt(lightX, H * 0.2, H * 0.34, p.light, 0.34);
      c.fillStyle = '#eef3ff';
      c.beginPath();
      c.arc(lightX, H * 0.2, Math.max(15, H * 0.03), 0, TAU);
      c.fill();
      c.fillStyle = alpha('#aebfd8', 0.5);
      for (const [dx, dy, s] of [[-6, -4, 5], [5, 6, 3.5], [7, -7, 2.5]]) { c.beginPath(); c.arc(lightX + dx, H * 0.2 + dy, s, 0, TAU); c.fill(); }
    }
  } else if (!rain) glowAt(lightX, phase === 'day' ? H * 0.08 : H * 0.56, H * (phase === 'day' ? 0.75 : 0.6), p.light, snow ? 0.3 : 0.62);

  if (weather === 'plain') {
    ridge(c, r('plain-a'), W, H, H * 0.74, H * 0.03, p.ridges[0]);
    ridge(c, r('plain-b'), W, H, H * 0.86, H * 0.025, p.ridges[2]);
    finish(c, W, H, p, r, { plain: true });
    return;
  }

  // Distant treeline: haze, then many thin trunks.
  const rh = r('haze');
  soft(c, W, H, { res: 0.25, blur: 7 }, (s) => {
    s.fillStyle = alpha(p.haze, 0.85);
    for (let x = -40; x < W + 40; x += rh.between(26, 54)) {
      const tall = H * rh.between(0.04, 0.15);
      const wide = rh.between(30, 62);
      const y = H * 0.63 - tall * 0.35;
      s.beginPath();
      s.ellipse(x, y, wide * 0.8, tall * 0.8, 0, 0, TAU);
      // Leaf clumps around the top, so the far trees have ragged crowns rather than domes.
      for (let i = 0; i <= 8; i++) {
        const a = Math.PI * (1 + i / 8);
        const radius = wide * rh.between(0.2, 0.42);
        const cx = x + Math.cos(a) * wide * 0.68;
        const cy = y + Math.sin(a) * tall * rh.between(0.62, 0.9);
        s.moveTo(cx + radius, cy);
        s.arc(cx, cy, radius, 0, TAU);
      }
      s.fill();
    }
  });
  const rf = r('far');
  soft(c, W, H, { res: 0.5, blur: 2 }, (s) => {
    for (let x = rf.between(0, 40); x < W; x += rf.between(28, 96)) trunk(s, rf, x, H * rf.between(0.62, 0.66), -20, rf.between(4, 13), alpha(p.far, rf.between(0.45, 0.85)));
  });

  // Light falling through the leaves.
  if ((phase === 'day' || phase === 'dawn') && !rain && !snow) {
    const rs = r('shafts');
    soft(c, W, H, { res: 0.2, blur: 14, blend: 'screen' }, (s) => {
      for (let i = 0; i < 6; i++) {
        const x = W * rs.between(0.02, 0.8);
        const w = rs.between(24, 90);
        const g = s.createLinearGradient(0, 0, 0, H * 0.8);
        g.addColorStop(0, alpha(p.light, theme === 'dark' ? 0.2 : 0.42));
        g.addColorStop(1, alpha(p.light, 0));
        s.fillStyle = g;
        s.beginPath();
        s.moveTo(x, -20);
        s.lineTo(x + w * 0.5, -20);
        s.lineTo(x + H * 0.34 + w, H * 0.82);
        s.lineTo(x + H * 0.34 - w * 0.4, H * 0.82);
        s.fill();
      }
    });
  }

  // Mid-distance trunks, kept out of the middle so windows and plants have room.
  const rm = r('trunks');
  const bigness = Math.min(1.15, Math.max(0.6, W / 1366));
  const tree = (x, base, size, side) => {
    trunk(c, rm, x, base, -30, size, p.trunk, mix(p.trunk, p.light, 0.5));
    if (size < 24) return;
    c.strokeStyle = p.trunk;
    c.lineCap = 'round';
    c.lineWidth = size * 0.18;
    const y = H * rm.between(0.14, 0.32);
    c.beginPath();
    c.moveTo(x, y + size);
    c.quadraticCurveTo(x + side * size * 1.3, y + size * 0.2, x + side * size * 2.6, y - size * 0.9);
    c.stroke();
  };
  for (const [at, w] of [[0.17, 26], [0.285, 14], [0.76, 18], [0.865, 34]]) {
    tree(W * at + rm.between(-18, 18), H * rm.between(0.66, 0.7), w * bigness, at < 0.5 ? 1 : -1);
  }
  const great = [[W * 0.052, 60 * bigness, 1], [W * 0.962, 70 * bigness, -1]];

  // Ground: three rolling bands, far to near.
  // Shadowed hollows are faint on light ground and cool on snow, where black would look like soot.
  const hollow = snow ? 'rgba(110,140,170,.14)' : `rgba(0,0,0,${theme === 'dark' ? 0.14 : 0.06})`;
  const back = ridge(c, r('ridge-back'), W, H, H * 0.655, H * 0.02, p.ridges[0]);
  if (snow) drift(c, r('drift-back'), W, H, back, 7, theme);
  const rd = r('detail-back');
  mossCrest(c, rd, W, back, p.moss.map((m) => mix(m, p.haze, 0.35)), 0.7, 0.6);
  for (let i = 0; i < W / 130; i++) {
    const x = rd() * W;
    clump(c, rd, x, back(x) + 10, rd.between(28, 62), p.fern.map((f) => mix(f, p.haze, 0.4)), { fronds: 5 });
  }
  // Dapples and small tufts, so the far bank is not a bare slope on tall screens.
  const rb = r('bank');
  soft(c, W, H, { res: 0.25, blur: 8 }, (s) => {
    for (let i = 0; i < W / 90; i++) {
      const x = rb() * W;
      s.fillStyle = i % 2 ? alpha(mix(p.moss[1], p.haze, 0.3), 0.3) : hollow;
      blob(s, rb, x, back(x) + rb.between(22, H * 0.09), rb.between(40, 130), rb.between(5, 13), 9, 0.4);
      s.fill();
    }
  });
  for (let x = rb.between(0, 80); x < W; x += rb.between(50, 150)) grass(c, rb, x, back(x) + rb.between(22, H * 0.085), rb.between(6, 12), alpha(mix(rb.pick(p.moss), p.haze, 0.3), 0.75));

  const mid = ridge(c, r('ridge-mid'), W, H, H * 0.755, H * 0.026, p.ridges[1]);
  if (snow) drift(c, r('drift-mid'), W, H, mid, 12, theme);
  const rt = r('roots');
  const bark = mix(p.trunk, p.litter[1], 0.3);
  for (const [x, size, side] of great) {
    const base = mid(x) - 6;
    const spread = size * rt.between(2.4, 3.2);
    root(c, [x, base - size * 0.4], [x + side * spread * 0.45, base - size * 0.1], [x + side * spread, base + rt.between(14, 34)], size * 0.5, p.trunk, p.light);
    root(c, [x - side * size * 0.2, base - size * 0.3], [x + side * spread * 0.1, base + size * 0.5], [x + side * spread * 0.45, base + rt.between(56, 80)], size * 0.44, p.trunk, p.light);
    root(c, [x - side * size * 0.3, base - size * 0.3], [x - side * size * 1.1, base + size * 0.2], [x - side * spread * 0.8, base + rt.between(30, 56)], size * 0.4, p.trunk, p.light);
    tree(x, base, size, side);
  }
  const re = r('detail-mid');
  mossCrest(c, re, W, mid, p.moss, 0.9, 0.85);
  for (const at of [0.1, 0.21, 0.79, 0.92]) {
    const x = W * at + re.between(-30, 30);
    clump(c, re, x, mid(x) + 18, re.between(70, 130), p.fern, { fronds: 7 });
  }
  for (let i = 0; i < W / 240 + 2; i++) {
    const x = re() * W;
    stone(c, re, x, mid(x) + re.between(14, 46), re.between(26, 74), p, snow);
  }
  for (const at of [0.075, 0.245, 0.71, 0.9]) {
    const x = W * at + re.between(-24, 24);
    const y = mid(x) + re.between(16, 34);
    // Small and earthy, so they are never mistaken for the plants that stand for tasks.
    const cap = mix(p.caps[1], p.ridges[1][0], 0.18);
    const n = 2 + Math.floor(re() * 3);
    for (let i = 0; i < n; i++) mushroom(c, re, x + i * re.between(9, 15), y + re.between(-4, 6), re.between(6, 13), cap, p.stem, snow);
  }

  const front = ridge(c, r('ridge-front'), W, H, H * 0.875, H * 0.022, p.ridges[2]);
  if (snow) drift(c, r('drift-front'), W, H, front, 17, theme);

  // Bare soil and darker hollows break up the green.
  const rs = r('soil');
  const soil = mix(p.litter[1], p.ridges[2][1], snow ? 0.75 : 0.5);
  soft(c, W, H, { res: 0.25, blur: 9 }, (s) => {
    for (let i = 0; i < W / 85; i++) {
      const x = rs() * W;
      const y = mid(x) + rs.between(10, H * 0.22);
      s.fillStyle = i % 3 ? alpha(soil, rs.between(0.25, 0.6)) : hollow;
      blob(s, rs, x, y, rs.between(30, 110), rs.between(7, 20), 9, 0.4);
      s.fill();
    }
  });
  if (phase === 'night' && !rain) {
    const pool = c.createRadialGradient(0, 0, 0, 0, 0, W * 0.26);
    pool.addColorStop(0, alpha(p.light, 0.11));
    pool.addColorStop(1, alpha(p.light, 0));
    c.save();
    c.translate(W * 0.6, H * 0.8);
    c.scale(1, 0.32);
    c.fillStyle = pool;
    c.fillRect(-W * 0.3, -W * 0.3, W * 0.6, W * 0.6);
    c.restore();
  }

  const rl = r('log');
  const logX = W * 0.3;
  const logY = mid(logX) + H * 0.062;
  const logLen = Math.min(250, Math.max(110, W * 0.16));
  log(c, rl, logX, logY, logLen, Math.max(24, H * 0.047), p, bark, snow);
  for (let i = 0; i < 3; i++) mushroom(c, rl, logX + logLen * (0.55 + i * 0.12), logY - H * 0.02 - rl.between(0, 4), rl.between(7, 13), p.caps[1], p.stem, snow);
  if (phase === 'night' && !snow && !rain) {
    foxfire(c, rl, logX + logLen * 0.2, logY + H * 0.03, 11);
    foxfire(c, rl, W * 0.85, mid(W * 0.85) + H * 0.085, 13);
    foxfire(c, rl, W * 0.64, front(W * 0.64) + 18, 8);
  }

  const rg = r('detail-front');
  // Leaf litter and grit, larger towards the viewer.
  for (let i = 0; i < (W * H) / 5200; i++) {
    const x = rg() * W;
    const y = back(x) + 8 + rg() ** 0.8 * (H - back(x) - 8);
    const near = (y - H * 0.6) / (H * 0.4);
    if (rg() < 0.42) {
      c.fillStyle = alpha(rg.pick(p.litter), rg.between(0.55, 0.95));
      const len = 7 + near * 13;
      c.save();
      c.translate(x, y);
      c.scale(1, 0.55);
      leaf(c, 0, 0, len, len * 0.34, rg() * TAU);
      c.restore();
    } else {
      c.fillStyle = rg() < 0.5 ? 'rgba(0,0,0,.24)' : alpha(rg.pick(snow ? ['#ffffff'] : p.moss), 0.5);
      c.beginPath();
      c.ellipse(x, y, rg.between(0.8, 2.6), rg.between(0.6, 1.6), 0, 0, TAU);
      c.fill();
    }
  }
  mossCrest(c, rg, W, front, p.moss, 1.15, 1.15);
  for (let x = rg.between(0, 60); x < W; x += rg.between(40, 150)) grass(c, rg, x, front(x) + rg.between(8, 40), rg.between(12, 30), alpha(rg.pick(p.moss), 0.9));
  for (let i = 0; i < W / 300 + 1; i++) {
    const x = rg() * W;
    stone(c, rg, x, Math.min(H - 10, front(x) + rg.between(20, 60)), rg.between(22, 58), p, snow);
  }
  // Little star flowers.
  if (!snow) {
    for (let i = 0; i < W / 55; i++) {
      const x = rg() * W;
      const y = mid(x) + rg.between(12, H * 0.2);
      c.fillStyle = alpha(rg.pick(['#f3ead2', '#f3ead2', '#f0c9d6', '#cfe2f3']), phase === 'night' ? 0.4 : 0.85);
      for (let k = 0; k < 5; k++) {
        c.beginPath();
        c.arc(x + Math.cos((k / 5) * TAU) * 2.4, y + Math.sin((k / 5) * TAU) * 1.7, 1.5, 0, TAU);
        c.fill();
      }
    }
  }

  if (rain) {
    const rp = r('puddles');
    for (let i = 0; i < W / 260 + 1; i++) {
      const x = rp() * W;
      const y = Math.min(H - 16, mid(x) + rp.between(30, H * 0.17));
      const w = rp.between(30, 90);
      c.fillStyle = alpha(p.sky[1], 0.75);
      blob(c, rp, x, y, w, w * 0.16, 9, 0.2);
      c.fill();
      c.strokeStyle = 'rgba(220,235,250,.35)';
      c.lineWidth = 1;
      c.beginPath();
      c.ellipse(x - w * 0.15, y - 1, w * 0.45, w * 0.07, 0, Math.PI * 0.1, Math.PI * 0.9);
      c.stroke();
    }
  }
  finish(c, W, H, p, r, { snow });
}

/** Canopy overhead, ferns close to the eye, and a soft vignette. */
function finish(c, W, H, p, r, { snow = false, plain = false } = {}) {
  if (!plain) {
    const rc = r('canopy');
    for (let x = -40; x < W + 60; x += rc.between(56, 96)) {
      const edge = Math.max(0, 1 - Math.min(x, W - x) / (W * 0.3));
      canopyCluster(c, rc, x, rc.between(-34, -6) + edge * 34, 34 + edge * edge * 92 + rc.between(0, 18), p, snow);
    }
    const rv = r('vines');
    for (const at of [0.035, 0.12, 0.2, 0.83, 0.93]) vine(c, rv, W * at + rv.between(-16, 16), H * rv.between(0.14, 0.34), p);

    const rn = r('near');
    const reach = Math.min(300, H * 0.36, W * 0.22);
    // Painted a little small, so that the nearest leaves are slightly out of focus.
    soft(c, W, H, { res: 0.62 }, (s) => {
      clump(s, rn, -12, H + 18, reach * 1.12, p.near, { fronds: 8, spread: 0.85 });
      clump(s, rn, W + 14, H + 22, reach, p.near, { fronds: 8, spread: 0.85 });
    });
  }

  const v = c.createRadialGradient(W / 2, H * 0.52, Math.min(W, H) * 0.35, W / 2, H * 0.52, Math.hypot(W, H) * 0.62);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, `rgba(4,10,7,${p.shade})`);
  c.fillStyle = v;
  c.fillRect(0, 0, W, H);
}

// ---------------------------------------------------------------- moving things

function glowSprite() {
  const s = document.createElement('canvas');
  s.width = s.height = 64;
  const c = s.getContext('2d');
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,250,214,1)');
  g.addColorStop(0.12, 'rgba(255,226,120,.95)');
  g.addColorStop(0.36, 'rgba(240,200,80,.3)');
  g.addColorStop(1, 'rgba(240,190,60,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  return s;
}

function particlesFor(W, H, phase, weather) {
  const r = seeded((Math.random() * 2 ** 32) >>> 0);
  const many = (n, make) => Array.from({ length: Math.round(n * Math.min(1.6, (W * H) / 1_100_000)) }, make);
  if (weather === 'rain') return { kind: 'rain', list: many(230, () => ({ x: r() * W, y: r() * H, len: r.between(9, 22), speed: r.between(620, 900) })) };
  if (weather === 'snow') return { kind: 'snow', list: many(190, () => ({ x: r() * W, y: r() * H, size: r.between(0.8, 3), speed: r.between(16, 46), phase: r() * TAU })) };
  if (weather === 'plain' || (phase !== 'night' && phase !== 'dusk')) return null;
  return {
    kind: 'fireflies',
    list: many(phase === 'night' ? 34 : 12, () => ({ x: r() * W, y: H * r.between(0.3, 0.95), a: r() * TAU, speed: r.between(7, 20), size: r.between(14, 30), phase: r() * TAU, rate: r.between(0.5, 1.4) })),
  };
}

export function createScene(host, { seed = 'understory', weather = 'forest' } = {}) {
  const still = document.createElement('canvas');
  const moving = document.createElement('canvas');
  still.className = 'forest-still';
  moving.className = 'forest-moving';
  still.setAttribute('aria-hidden', 'true');
  moving.setAttribute('aria-hidden', 'true');
  host.classList.add('forest-scene');
  host.replaceChildren(still, moving);

  const options = { weather };
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const sprite = glowSprite();
  let W = 0;
  let H = 0;
  let scale = 1;
  let phase = phaseAt();
  let particles = null;
  let frame = 0;
  let last = 0;
  let covered = false;
  let checked = 0;

  function paint() {
    const box = host.getBoundingClientRect();
    if (!box.width || !box.height) return;
    W = Math.round(box.width);
    H = Math.round(box.height);
    scale = Math.min(2, devicePixelRatio || 1);
    for (const canvas of [still, moving]) {
      canvas.width = Math.round(W * scale);
      canvas.height = Math.round(H * scale);
    }
    phase = phaseAt();
    const theme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
    const c = still.getContext('2d');
    c.setTransform(scale, 0, 0, scale, 0, 0);
    paintScene(c, W, H, { seed, phase, theme, weather: options.weather });
    host.dataset.phase = phase;
    host.dataset.weather = options.weather;
    particles = reduced.matches ? null : particlesFor(W, H, phase, options.weather);
    moving.getContext('2d').clearRect(0, 0, moving.width, moving.height);
    run();
  }

  function step(now) {
    frame = requestAnimationFrame(step);
    if (now - last < 32) return; // about 30 frames a second is plenty
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (now - checked > 800) {
      checked = now;
      covered = !!host.closest('.hidden') || !!document.querySelector('.desktop .window.maximized:not(.hidden)');
    }
    if (covered && host.closest('.desktop')) return;
    const c = moving.getContext('2d');
    c.setTransform(scale, 0, 0, scale, 0, 0);
    c.clearRect(0, 0, W, H);
    const t = now / 1000;
    if (particles.kind === 'fireflies') {
      for (const f of particles.list) {
        f.a += Math.sin(t * f.rate + f.phase) * dt * 1.6;
        f.x = (f.x + Math.cos(f.a) * f.speed * dt + W) % W;
        f.y += Math.sin(f.a) * f.speed * dt * 0.6;
        if (f.y < H * 0.25 || f.y > H * 0.97) f.a = -f.a;
        c.globalAlpha = Math.max(0.08, Math.sin(t * f.rate * 1.7 + f.phase)) * 0.95;
        c.drawImage(sprite, f.x - f.size / 2, f.y - f.size / 2, f.size, f.size);
      }
      c.globalAlpha = 1;
    } else if (particles.kind === 'rain') {
      c.strokeStyle = 'rgba(196,220,240,.38)';
      c.lineWidth = 1;
      c.beginPath();
      for (const d of particles.list) {
        d.y += d.speed * dt;
        d.x -= d.speed * dt * 0.13;
        if (d.y > H) { d.y = -d.len; d.x = Math.random() * (W + 80); }
        c.moveTo(d.x, d.y);
        c.lineTo(d.x - d.len * 0.13, d.y + d.len);
      }
      c.stroke();
    } else {
      c.fillStyle = 'rgba(244,249,255,.85)';
      c.beginPath();
      for (const s of particles.list) {
        s.y += s.speed * dt * (0.6 + s.size / 3);
        s.x += Math.sin(t * 0.8 + s.phase) * dt * 12;
        if (s.y > H + 4) { s.y = -4; s.x = Math.random() * W; }
        c.moveTo(s.x + s.size, s.y);
        c.arc(s.x, s.y, s.size, 0, TAU);
      }
      c.fill();
    }
  }

  function run() {
    cancelAnimationFrame(frame);
    frame = 0;
    if (particles && !document.hidden) {
      last = performance.now();
      checked = 0;
      frame = requestAnimationFrame(step);
    }
  }

  let resizeTimer = 0;
  const resize = new ResizeObserver(() => {
    const box = host.getBoundingClientRect();
    if (Math.round(box.width) === W && Math.round(box.height) === H) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(paint, W ? 140 : 0);
  });
  resize.observe(host);
  const themeWatch = new MutationObserver(paint);
  themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const clock = setInterval(() => { if (phaseAt() !== phase) paint(); }, 30_000);
  const visibility = () => { if (!document.hidden && phaseAt() !== phase) paint(); else run(); };
  document.addEventListener('visibilitychange', visibility);
  reduced.addEventListener('change', paint);
  paint();

  return {
    update(next) {
      if (next.weather && next.weather !== options.weather) {
        options.weather = next.weather;
        paint();
      }
    },
    destroy() {
      cancelAnimationFrame(frame);
      clearInterval(clock);
      clearTimeout(resizeTimer);
      resize.disconnect();
      themeWatch.disconnect();
      document.removeEventListener('visibilitychange', visibility);
      reduced.removeEventListener('change', paint);
      host.replaceChildren();
      host.classList.remove('forest-scene');
    },
  };
}
