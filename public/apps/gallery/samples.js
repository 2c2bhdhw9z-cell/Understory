// Five original forest scenes, painted on a canvas with a seeded random so they look the same for everyone.
const W = 1280;
const H = 800;

function random(seed) {
  let s = seed;
  return (a = 0, b = 1) => {
    s = (s * 16807) % 2147483647;
    return a + ((s - 1) / 2147483646) * (b - a);
  };
}
const sky = (g, stops) => {
  const grad = g.createLinearGradient(0, 0, 0, H);
  stops.forEach(([at, c]) => grad.addColorStop(at, c));
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
};
const blob = (g, x, y, rx, ry, color) => {
  g.fillStyle = color;
  g.beginPath();
  g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  g.fill();
};
const hill = (g, r, base, amp, color) => {
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(0, H);
  g.lineTo(0, base);
  for (let x = 0; x <= W; x += 80) g.quadraticCurveTo(x + 40, base + r(-amp, amp), x + 80, base + r(-amp, amp) / 2);
  g.lineTo(W + 80, H);
  g.fill();
};
function pine(g, x, y, height, color) {
  g.fillStyle = color;
  g.fillRect(x - height * 0.025, y - height * 0.2, height * 0.05, height * 0.22);
  for (let i = 0; i < 5; i++) {
    const top = y - height + i * height * 0.15;
    const half = height * (0.09 + i * 0.045);
    g.beginPath();
    g.moveTo(x, top);
    g.lineTo(x + half, top + height * 0.25);
    g.quadraticCurveTo(x, top + height * 0.2, x - half, top + height * 0.25);
    g.fill();
  }
}
function trunk(g, r, x, base, width, color) {
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(x - width, base);
  g.quadraticCurveTo(x - width * 0.45, base - 200, x - width * 0.4, 0);
  g.lineTo(x + width * 0.4, 0);
  g.quadraticCurveTo(x + width * 0.45, base - 200, x + width, base);
  g.fill();
  g.strokeStyle = 'rgba(0,0,0,.18)';
  g.lineWidth = 3;
  for (let i = 0; i < width / 4; i++) {
    const bx = x + r(-width * 0.3, width * 0.3);
    const by = r(0, base - 80);
    g.beginPath();
    g.moveTo(bx, by);
    g.lineTo(bx + r(-4, 4), by + r(30, 110));
    g.stroke();
  }
}
function fern(g, r, x, y, length, angle, color) {
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineWidth = Math.max(2, length / 70);
  const bend = angle < -Math.PI / 2 ? -1 : 1;
  let px = x;
  let py = y;
  let a = angle;
  for (let i = 0; i < 22; i++) {
    const nx = px + Math.cos(a) * (length / 22);
    const ny = py + Math.sin(a) * (length / 22);
    g.beginPath();
    g.moveTo(px, py);
    g.lineTo(nx, ny);
    g.stroke();
    const leaf = (length / 6) * (1 - i / 24);
    for (const side of [-1, 1]) {
      const la = a + side * 1.1;
      g.beginPath();
      g.ellipse(nx + (Math.cos(la) * leaf) / 2, ny + (Math.sin(la) * leaf) / 2, leaf / 2, leaf / 7, la, 0, Math.PI * 2);
      g.fill();
    }
    px = nx;
    py = ny;
    a += bend * r(0.04, 0.085);
  }
}
function mushroom(g, r, x, y, s, cap) {
  g.fillStyle = '#efe3c8';
  g.beginPath();
  g.moveTo(x - s * 0.18, y);
  g.quadraticCurveTo(x - s * 0.08, y - s * 0.6, x - s * 0.12, y - s);
  g.lineTo(x + s * 0.12, y - s);
  g.quadraticCurveTo(x + s * 0.08, y - s * 0.6, x + s * 0.2, y);
  g.fill();
  g.fillStyle = cap;
  g.beginPath();
  g.moveTo(x - s * 0.7, y - s * 0.9);
  g.bezierCurveTo(x - s * 0.55, y - s * 1.75, x + s * 0.55, y - s * 1.75, x + s * 0.7, y - s * 0.9);
  g.quadraticCurveTo(x, y - s * 0.72, x - s * 0.7, y - s * 0.9);
  g.fill();
  for (let i = 0; i < 7; i++) blob(g, x + r(-0.4, 0.4) * s, y - s * r(1.05, 1.4), s * r(0.03, 0.08), s * r(0.025, 0.055), '#fff6e0');
}

const scenes = {
  'Morning mist'(g, r) {
    sky(g, [[0, '#cfe3dc'], [0.55, '#f4e7c5'], [1, '#e8d9a8']]);
    blob(g, 930, 250, 74, 74, '#fff6d8');
    for (const [base, color, size] of [[430, '#a9c4b4', 120], [520, '#7fa391', 180], [620, '#557d6a', 250], [730, '#2f5443', 330]]) {
      hill(g, r, base, 30, color);
      for (let i = 0; i < 22; i++) pine(g, r(0, W), base + r(0, 40), size * r(0.6, 1.1), color);
      const mist = g.createLinearGradient(0, base - 40, 0, base + 90);
      mist.addColorStop(0, 'rgba(244,240,220,0)');
      mist.addColorStop(1, 'rgba(244,240,220,.55)');
      g.fillStyle = mist;
      g.fillRect(0, base - 40, W, 130);
    }
    hill(g, r, 770, 14, '#1f3d30');
  },
  'Fern gully'(g, r) {
    sky(g, [[0, '#0f2a22'], [0.5, '#2e5e44'], [1, '#12281c']]);
    for (let i = 0; i < 70; i++) blob(g, r(0, W), r(0, 420), r(20, 90), r(20, 70), `rgba(${r(90, 180)},${r(170, 215)},110,${r(0.04, 0.13)})`);
    for (const x of [130, 340, 920, 1150]) trunk(g, r, x + r(-30, 30), 640, r(30, 60), '#1c2b20');
    hill(g, r, 640, 40, '#1d4a30');
    for (let i = 0; i < 70; i++) fern(g, r, r(0, W), r(660, 840), r(90, 250), r(-2.5, -0.65), `hsl(${r(96, 140)},${r(35, 55)}%,${r(24, 48)}%)`);
    g.fillStyle = 'rgba(255,240,180,.07)';
    for (const x of [380, 560, 700]) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x + 90, 0);
      g.lineTo(x - 120, H);
      g.lineTo(x - 300, H);
      g.fill();
    }
  },
  'Moonlit clearing'(g, r) {
    sky(g, [[0, '#0b1633'], [0.6, '#27406a'], [1, '#3a5a72']]);
    for (let i = 0; i < 220; i++) blob(g, r(0, W), r(0, 480), r(0.5, 1.9), r(0.5, 1.9), `rgba(255,255,240,${r(0.3, 0.95)})`);
    blob(g, 330, 180, 130, 130, 'rgba(220,235,255,.12)');
    blob(g, 330, 180, 68, 68, '#f3f1dc');
    blob(g, 356, 164, 62, 62, '#22385f');
    hill(g, r, 560, 34, '#1a3344');
    for (let i = 0; i < 46; i++) pine(g, i < 23 ? r(0, 430) : r(850, W), r(580, 700), r(170, 390), '#0c1d25');
    hill(g, r, 700, 20, '#10261f');
    for (let i = 0; i < 46; i++) {
      const x = r(200, 1080);
      const y = r(430, 740);
      blob(g, x, y, 9, 9, 'rgba(247,226,120,.16)');
      blob(g, x, y, 2.6, 2.6, '#ffe889');
    }
  },
  'Autumn canopy'(g, r) {
    sky(g, [[0, '#f6d9a0'], [0.7, '#f3b878'], [1, '#b86b3c']]);
    for (const x of [170, 420, 700, 1010, 1190]) trunk(g, r, x, 740, r(22, 46), '#5a3524');
    const leaves = ['#c2452d', '#e2733a', '#f2a93b', '#a8412a', '#d9902f'];
    for (let i = 0; i < 1500; i++) {
      const x = r(0, W);
      const y = r(-30, 330) * r(0.35, 1);
      g.fillStyle = leaves[Math.floor(r(0, leaves.length))];
      g.beginPath();
      g.ellipse(x, y, r(9, 24), r(5, 12), r(0, Math.PI), 0, Math.PI * 2);
      g.fill();
    }
    hill(g, r, 690, 28, '#8a4a2a');
    hill(g, r, 750, 18, '#6c3721');
    for (let i = 0; i < 420; i++) {
      g.fillStyle = leaves[Math.floor(r(0, leaves.length))];
      g.beginPath();
      g.ellipse(r(0, W), r(360, 800), r(4, 12), r(2, 7), r(0, Math.PI), 0, Math.PI * 2);
      g.fill();
    }
  },
  'Mushroom ring'(g, r) {
    sky(g, [[0, '#1d3b33'], [0.55, '#4c7a55'], [1, '#2c4a2a']]);
    for (let i = 0; i < 40; i++) blob(g, r(0, W), r(0, 380), r(30, 110), r(30, 90), `rgba(200,230,150,${r(0.04, 0.1)})`);
    hill(g, r, 470, 26, '#3c6a3a');
    blob(g, 640, 640, 470, 130, '#5f9148');
    for (let i = 0; i < 800; i++) {
      const x = r(0, W);
      const y = r(490, 800);
      g.strokeStyle = `hsl(${r(80, 120)},45%,${r(22, 48)}%)`;
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + r(-7, 7), y - r(8, 22));
      g.stroke();
    }
    const ring = Array.from({ length: 13 }, (_, i) => {
      const a = (i / 13) * Math.PI * 2;
      return { x: 640 + Math.cos(a) * 360, y: 640 + Math.sin(a) * 110 };
    }).sort((a, b) => a.y - b.y);
    ring.forEach((m, i) => mushroom(g, r, m.x, m.y, 28 + (m.y - 530) * 0.2 + (i % 3) * 5, i % 4 === 0 ? '#d9744c' : '#b8332f'));
  },
};

export const SAMPLE_NAMES = Object.keys(scenes);
export function paintSample(name) {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  scenes[name](c.getContext('2d'), random(1000 + SAMPLE_NAMES.indexOf(name) * 7919));
  return new Promise((resolve) => c.toBlob(resolve, 'image/png'));
}
