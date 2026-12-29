/**
 * The demo woodland's pictures: original drawings made in code for Understory (no outside artwork).
 * Each function returns an SVG string. A seeded random number generator keeps every copy identical.
 */

const rng = (seed) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const f = (n) => Number(n.toFixed(1));

const svg = (w, h, body, defs = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${defs ? `<defs>${defs}</defs>` : ''}${body}</svg>`;

const gradient = (name, stops, vertical = true) =>
  `<linearGradient id="${name}" x1="0" y1="0" x2="${vertical ? 0 : 1}" y2="${vertical ? 1 : 0}">${stops.map(([at, color]) => `<stop offset="${at}" stop-color="${color}"/>`).join('')}</linearGradient>`;

const circle = (x, y, r, fill, extra = '') => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${fill}"${extra}/>`;
const ellipse = (x, y, rx, ry, fill, extra = '') => `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(rx)}" ry="${f(ry)}" fill="${fill}"${extra}/>`;

/** A branching tree drawn as tapering strokes. `tips` collects the ends for leaves. */
function branches(r, x, y, angle, len, width, depth, color, tips) {
  const x2 = x + Math.cos(angle) * len;
  const y2 = y + Math.sin(angle) * len;
  const bend = (r() - 0.5) * len * 0.25;
  let out = `<path d="M${f(x)} ${f(y)} Q${f((x + x2) / 2 + bend)} ${f((y + y2) / 2)} ${f(x2)} ${f(y2)}" stroke="${color}" stroke-width="${f(width)}" fill="none" stroke-linecap="round"/>`;
  if (depth <= 0) {
    tips?.push([x2, y2]);
    return out;
  }
  const kids = r() < 0.35 ? 3 : 2;
  for (let i = 0; i < kids; i++) {
    const spread = (i - (kids - 1) / 2) * (0.62 + r() * 0.3) + (r() - 0.5) * 0.25;
    out += branches(r, x2, y2, angle + spread, len * (0.66 + r() * 0.16), width * 0.64, depth - 1, color, tips);
  }
  return out;
}

export function brookAtDawn() {
  const r = rng(11);
  let body = '<rect width="960" height="600" fill="url(#sky)"/>';
  body += circle(650, 250, 118, '#ffd9a0', ' opacity="0.45"') + circle(650, 250, 62, '#fff1c9');
  body += '<path d="M0 300 C150 240 260 300 420 268 S700 230 960 286 V600 H0 Z" fill="#8fa8a0"/>';
  body += '<path d="M0 338 C180 290 330 350 520 312 S820 300 960 330 V600 H0 Z" fill="#5f8172"/>';
  for (let i = 0; i < 70; i++) {
    const x = r() * 980 - 10;
    if (x > 560 && x < 720) continue;
    const h = 40 + r() * 80;
    const base = 352 + r() * 30;
    body += `<rect x="${f(x)}" y="${f(base - h)}" width="${f(2 + r() * 4)}" height="${f(h)}" fill="#2f4a3f" opacity="0.85"/>`;
    for (let j = 0; j < 4; j++) body += circle(x + (r() - 0.5) * 26, base - h + (r() - 0.3) * 28, 9 + r() * 14, ['#3d5e4a', '#4a6b4f', '#56774f'][Math.floor(r() * 3)], ' opacity="0.8"');
  }
  body += '<path d="M0 372 C220 350 420 392 600 366 S840 356 960 376 V600 H0 Z" fill="url(#meadow)"/>';
  body += '<path d="M612 368 C566 398 700 410 640 446 C560 492 404 486 388 600 L676 600 C650 520 800 492 776 446 C756 408 612 414 646 368 Z" fill="url(#water)"/>';
  for (let i = 0; i < 46; i++) {
    const t = r();
    const y = 385 + t * 210;
    const x = 632 - t * 110 + (r() - 0.5) * (30 + t * 190);
    body += `<path d="M${f(x)} ${f(y)} q${f(12 + t * 20)} ${f(-3 - r() * 3)} ${f(24 + t * 40)} 0" stroke="#fdf6dd" stroke-width="${f(1 + t * 2)}" fill="none" opacity="${f(0.25 + r() * 0.5)}" stroke-linecap="round"/>`;
  }
  for (let i = 0; i < 16; i++) body += ellipse(330 + r() * 640, 420 + r() * 170, 10 + r() * 26, 6 + r() * 12, '#6f7f72', ' opacity="0.9"');
  for (let i = 0; i < 620; i++) {
    const x = r() * 960;
    const y = 430 + r() * 180;
    if (x > 400 + (600 - y) * 0.7 && x < 780) continue;
    body += `<path d="M${f(x)} ${f(y)} q${f((r() - 0.5) * 14)} ${f(-14 - r() * 20)} ${f((r() - 0.5) * 22)} ${f(-22 - r() * 30)}" stroke="${['#33533a', '#476b42', '#6d8a46', '#a59a55'][Math.floor(r() * 4)]}" stroke-width="${f(1 + r() * 1.6)}" fill="none" stroke-linecap="round"/>`;
  }
  for (const [y, o] of [[366, 0.34], [396, 0.2], [440, 0.12]]) for (let i = 0; i < 7; i++) body += ellipse(r() * 960, y + r() * 16, 90 + r() * 110, 9 + r() * 9, '#fff6e6', ` opacity="${o}"`);
  return svg(960, 600, body, gradient('sky', [[0, '#7d9dbd'], [0.35, '#d7c3b4'], [0.55, '#f6c596']]) + gradient('meadow', [[0, '#7b9355'], [1, '#2f4b32']]) + gradient('water', [[0, '#f3cfa2'], [0.4, '#8fb3c4'], [1, '#3f6e86']]));
}

export function grandmotherOak() {
  const r = rng(29);
  let body = '<rect width="960" height="600" fill="url(#sky)"/>';
  body += '<path d="M0 470 C240 440 420 488 640 462 S880 450 960 468 V600 H0 Z" fill="#6f8f4c"/>';
  const tips = [];
  let limbs = '';
  for (const [dx, dy, angle, len, width] of [[-22, 0, -2.45, 130, 34], [24, -8, -0.68, 138, 32], [-6, -34, -1.95, 128, 30], [10, -36, -1.14, 124, 28], [-30, 26, -2.95, 118, 22], [34, 22, -0.14, 116, 20], [0, -40, -1.57, 108, 24]]) {
    limbs += branches(r, 480 + dx, 352 + dy, angle, len * 0.87, width, 3, '#4b3526', tips);
  }
  for (const [x, y] of tips) for (let i = 0; i < 4; i++) body += circle(x + (r() - 0.5) * 46, y + (r() - 0.5) * 40, 15 + r() * 22, ['#4d6b38', '#6a8a3f', '#8a9c45', '#b08b39', '#c9a14a'][Math.floor(r() * 5)], ' opacity="0.55"');
  body += limbs;
  body += '<path d="M416 540 C440 500 444 420 434 340 C452 300 510 292 530 332 C518 420 524 500 560 538 C524 528 512 548 488 532 C470 552 446 530 416 540 Z" fill="#54402f"/>';
  for (let i = 0; i < 46; i++) {
    const x = 444 + r() * 74;
    const y = 320 + r() * 190;
    body += `<path d="M${f(x)} ${f(y)} q${f((r() - 0.5) * 12)} ${f(18 + r() * 24)} ${f((r() - 0.5) * 10)} ${f(32 + r() * 30)}" stroke="#2f2218" stroke-width="${f(1.5 + r() * 2.5)}" fill="none" opacity="0.6" stroke-linecap="round"/>`;
  }
  body += ellipse(478, 388, 19, 27, '#211710') + ellipse(478, 394, 11, 13, '#b89a72') + circle(473, 390, 3.4, '#1b120b') + circle(484, 390, 3.4, '#1b120b') + '<path d="M476 396 l2.5 5 2.5-5 Z" fill="#d9a441"/>';
  for (let i = 0; i < 90; i++) body += circle(440 + r() * 100, 440 + r() * 98, 2 + r() * 6, '#7ea04d', ' opacity="0.55"');
  for (let i = 0; i < 520; i++) {
    const x = r() * 960;
    const y = 488 + r() * 116;
    body += `<path d="M${f(x)} ${f(y)} q${f((r() - 0.5) * 10)} -10 ${f((r() - 0.5) * 16)} ${f(-12 - r() * 16)}" stroke="${['#4d6b35', '#83a04b', '#b9a457'][Math.floor(r() * 3)]}" stroke-width="1.6" fill="none"/>`;
  }
  for (let i = 0; i < 80; i++) {
    const x = r() * 960;
    const y = 500 + r() * 96;
    body += ellipse(x, y, 5, 2.6, ['#c8872f', '#a9662a', '#d3a43c'][Math.floor(r() * 3)], ` transform="rotate(${f(r() * 180)} ${f(x)} ${f(y)})"`);
  }
  return svg(960, 600, body, gradient('sky', [[0, '#9ec3d6'], [0.75, '#eae6c8']]));
}

export function bluebellBank() {
  const r = rng(47);
  let body = '<rect width="960" height="600" fill="url(#light)"/>';
  for (let i = 0; i < 190; i++) body += circle(r() * 960, r() * 250 - 40, 24 + r() * 46, ['#7fa84a', '#9cc25a', '#bfd872', '#5f8a3e'][Math.floor(r() * 4)], ' opacity="0.34"');
  for (const [x, w] of [[96, 46], [212, 20], [318, 32], [560, 24], [700, 58], [828, 26], [905, 38], [455, 14]]) {
    body += `<path d="M${x - w / 2} 430 C${x - w / 3} 300 ${x - w / 3} 120 ${x - w / 2.6} -10 H${x + w / 2.6} C${x + w / 3} 140 ${x + w / 3} 320 ${x + w / 2} 430 Z" fill="#8b8c78"/>`;
    for (let i = 0; i < w / 2; i++) body += `<path d="M${f(x - w / 3 + r() * w * 0.66)} ${f(r() * 380)} v${f(20 + r() * 40)}" stroke="#6b6c5b" stroke-width="1.6" opacity="0.6"/>`;
  }
  body += '<path d="M0 382 C200 340 360 410 560 372 S840 360 960 388 V600 H0 Z" fill="#46693a"/>';
  for (let i = 0; i < 900; i++) {
    const t = r() ** 0.7;
    const x = r() * 960;
    const y = 378 + t * 222;
    body += `<path d="M${f(x)} ${f(y + 12)} q${f((r() - 0.5) * 8)} -14 ${f((r() - 0.5) * 14)} ${f(-10 - t * 26)}" stroke="#3f7138" stroke-width="${f(0.8 + t * 1.6)}" fill="none"/>`;
    const s = 1.8 + t * 4.6;
    const hx = x + (r() - 0.5) * 10;
    const hy = y - 4 - t * 18;
    body += `<path d="M${f(hx - s)} ${f(hy + s)} Q${f(hx - s)} ${f(hy - s)} ${f(hx)} ${f(hy - s)} Q${f(hx + s)} ${f(hy - s)} ${f(hx + s)} ${f(hy + s)} L${f(hx)} ${f(hy + s * 0.4)} Z" fill="${['#5a5fc4', '#7468cf', '#4b54ab', '#8f86dd'][Math.floor(r() * 4)]}"/>`;
  }
  for (let i = 0; i < 60; i++) body += circle(r() * 960, 400 + r() * 200, 2 + r() * 2.5, '#fffdf0', ' opacity="0.9"');
  return svg(960, 600, body, gradient('light', [[0, '#cfe39a'], [0.55, '#eef4cf'], [1, '#9fbd72']]));
}

export function woodMap() {
  const r = rng(5);
  const tree = (x, y, s, fill) => circle(x, y - s, s, fill) + circle(x - s * 0.7, y - s * 0.55, s * 0.7, fill) + circle(x + s * 0.7, y - s * 0.55, s * 0.7, fill) + `<rect x="${f(x - 1.5)}" y="${f(y - s * 0.4)}" width="3" height="${f(s * 0.8)}" fill="#6b4a30"/>`;
  const scatter = (cx, cy, rx, ry, count, size, fill) => Array.from({ length: count }, () => {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r());
    return tree(cx + Math.cos(a) * d * rx, cy + Math.sin(a) * d * ry, size * (0.7 + r() * 0.5), fill);
  }).join('');
  const label = (x, y, text, size = 19, weight = 600) => `<text x="${x}" y="${y}" font-family="Figtree, Verdana, sans-serif" font-size="${size}" font-weight="${weight}" fill="#27362a" text-anchor="middle" stroke="#f3eeda" stroke-width="4" paint-order="stroke">${text}</text>`;
  const area = (d, fill) => `<path d="${d}" fill="${fill}" opacity="0.75" stroke="#7f8f6a" stroke-width="1.5"/>`;
  let body = '<rect width="960" height="640" fill="#f3eeda"/>';
  body += '<path d="M90 130 L380 66 L690 92 L884 190 L858 468 L640 560 L300 548 L104 440 Z" fill="#dbe4bf" stroke="#5b6b4a" stroke-width="3" stroke-dasharray="12 7"/>';
  body += area('M130 160 C210 120 320 120 350 190 C372 262 268 300 188 282 C120 266 96 196 130 160 Z', '#a9c583') + scatter(232, 208, 84, 52, 11, 17, '#5e8a43');
  body += area('M390 102 C480 84 600 96 640 150 C660 214 560 240 470 228 C400 220 358 140 390 102 Z', '#e8dfa6') + scatter(516, 164, 96, 44, 6, 10, '#8aa05a');
  body += area('M668 140 C750 130 840 190 850 260 C838 326 740 320 690 278 C650 240 630 172 668 140 Z', '#c3d69a') + scatter(752, 232, 66, 56, 16, 12, '#6f9446');
  body += area('M640 340 C730 320 840 352 832 440 C800 510 690 524 640 480 C598 438 590 366 640 340 Z', '#c3d69a') + scatter(726, 424, 78, 60, 18, 12, '#7c9f4a');
  body += area('M150 320 C230 300 330 330 330 400 C322 478 220 488 166 450 C120 414 104 344 150 320 Z', '#f0d9b4');
  for (let i = 0; i < 7; i++) body += tree(182 + (i % 4) * 38, 372 + Math.floor(i / 4) * 52, 13, i === 6 ? '#b9a23f' : '#97ae55');
  body += '<path d="M62 300 C200 250 300 330 420 320 S560 250 620 330 C660 392 560 452 600 510 S720 570 790 610" stroke="#6fa9c4" stroke-width="17" fill="none" stroke-linecap="round"/>';
  body += '<path d="M62 300 C200 250 300 330 420 320 S560 250 620 330 C660 392 560 452 600 510 S720 570 790 610" stroke="#d6eef4" stroke-width="3" stroke-dasharray="16 18" fill="none"/>';
  for (const x of [362, 398, 540]) body += `<path d="M${x} ${x === 540 ? 280 : 304} l14 34" stroke="#7a5534" stroke-width="8" stroke-linecap="round"/>`;
  body += ellipse(470, 446, 50, 30, '#8fc0d4', ' stroke="#4f86a0" stroke-width="2"');
  body += '<path d="M300 548 C330 480 380 420 420 330 C452 260 520 250 560 196 S640 120 690 92" stroke="#9a7448" stroke-width="4" stroke-dasharray="3 9" fill="none" stroke-linecap="round"/>';
  body += tree(420, 290, 34, '#3f6b33');
  body += '<rect x="283" y="538" width="34" height="18" rx="3" fill="#8a5a33"/>';
  body += label(232, 144, 'Old oak wood') + label(512, 128, 'Glade (ash gaps)') + label(762, 330, 'Hazel coupe A') + label(718, 532, 'Hazel coupe B') + label(232, 500, 'Old orchard') + label(420, 344, 'Grandmother oak', 17) + label(470, 498, 'Pond', 17) + label(350, 582, 'Gate on the lane', 17) + label(112, 336, 'Willow Brook', 18) + label(400, 374, 'leaky dams', 14, 500);
  body += '<g transform="translate(888 86)"><circle r="34" fill="#f8f4e4" stroke="#5b6b4a" stroke-width="2"/><path d="M0 -27 L9 6 L0 0 L-9 6 Z" fill="#a8452f"/><text y="25" font-family="Figtree, Verdana, sans-serif" font-size="16" font-weight="700" text-anchor="middle" fill="#27362a">N</text></g>';
  body += `<text x="36" y="46" font-family="Fraunces, Georgia, serif" font-size="30" font-weight="700" fill="#27362a">Willow Brook Wood</text><text x="36" y="70" font-family="Figtree, Verdana, sans-serif" font-size="15" fill="#54634d">3.5 acres · dotted line: footpath · dashed line: boundary</text>`;
  return svg(960, 640, body);
}

export function tawnyOwl() {
  const r = rng(83);
  let body = '<rect width="720" height="720" fill="url(#night)"/>';
  for (let i = 0; i < 120; i++) body += circle(r() * 720, r() * 520, 0.6 + r() * 1.6, '#f4f1d8', ` opacity="${f(0.3 + r() * 0.7)}"`);
  body += circle(552, 168, 86, '#f7efc6') + circle(520, 146, 14, '#e8dca8') + circle(586, 196, 20, '#e8dca8') + circle(560, 130, 8, '#e8dca8');
  body += branches(r, -20, 560, -0.12, 190, 30, 2, '#2b1f17');
  body += '<path d="M-20 548 C180 520 420 548 740 500" stroke="#3a2a1e" stroke-width="34" fill="none" stroke-linecap="round"/>';
  body += '<path d="M360 190 C250 190 222 290 232 380 C240 470 292 528 362 528 C432 528 486 470 492 380 C500 290 470 190 360 190 Z" fill="#9a6a41"/>';
  body += ellipse(362, 404, 82, 112, '#e0c49a');
  for (let i = 0; i < 70; i++) {
    const x = 298 + r() * 128;
    const y = 330 + r() * 160;
    body += `<path d="M${f(x)} ${f(y)} l7 11 7-11" stroke="#8a5a36" stroke-width="3" fill="none" stroke-linecap="round"/>`;
  }
  body += '<path d="M244 312 C210 372 222 462 290 506 C272 430 268 372 274 318 Z M480 312 C516 372 502 462 434 506 C452 430 456 372 450 318 Z" fill="#6e4628"/>';
  body += ellipse(316, 274, 66, 70, '#c99d6d') + ellipse(408, 274, 66, 70, '#c99d6d');
  for (const x of [318, 406]) body += circle(x, 274, 31, '#2a1a0f') + circle(x + 10, 264, 8, '#fff8e0') + circle(x, 274, 39, 'none', ' stroke="#7c5131" stroke-width="7"');
  body += '<path d="M362 290 L348 312 L362 336 L376 312 Z" fill="#dca23e"/><path d="M262 214 C300 178 340 210 362 240 C384 210 424 178 462 214 C430 196 396 210 362 262 C328 210 294 196 262 214 Z" fill="#6e4628"/>';
  for (const x of [316, 392]) for (let i = 0; i < 3; i++) body += `<path d="M${x + i * 14} 522 q-2 18 6 26" stroke="#dca23e" stroke-width="7" fill="none" stroke-linecap="round"/>`;
  return svg(720, 720, body, gradient('night', [[0, '#141d3a'], [0.7, '#2c4560'], [1, '#22372f']]));
}

export function winterTreeline() {
  const r = rng(131);
  let body = '<rect width="960" height="600" fill="url(#cold)"/>';
  body += circle(258, 306, 120, '#ffcf8f', ' opacity="0.35"') + circle(258, 306, 56, '#ffb765');
  body += '<path d="M0 392 C200 352 420 408 620 376 S860 366 960 384 V600 H0 Z" fill="#c9d6df"/>';
  for (let i = 0; i < 22; i++) {
    const x = r() * 960;
    body += branches(r, x, 392 + r() * 30, -Math.PI / 2 + (r() - 0.5) * 0.15, 38 + r() * 36, 4 + r() * 3, 3, '#6f7684');
  }
  body += '<path d="M0 450 C240 420 420 476 660 440 S880 438 960 452 V600 H0 Z" fill="#eef3f6"/>';
  for (const x of [96, 660, 842]) body += branches(r, x, 500 + r() * 30, -Math.PI / 2, 104 + r() * 30, 17, 4, '#33302f');
  for (let i = 0; i < 260; i++) body += circle(r() * 960, r() * 600, 0.8 + r() * 2.2, '#ffffff', ` opacity="${f(0.35 + r() * 0.6)}"`);
  for (let i = 0; i < 9; i++) body += ellipse(410 + i * 34 + (i % 2) * 8, 556 - i * 12 + (i % 2) * 14, 8 - i * 0.5, 4 - i * 0.2, '#b4c3cf');
  return svg(960, 600, body, gradient('cold', [[0, '#8aa6c4'], [0.6, '#f1d9c6']]));
}
