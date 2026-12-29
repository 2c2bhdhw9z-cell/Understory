// Small hand-drawn forest pieces, each standing on the point (0,0). Used for the grove and the chapter pictures.
const petals = (n, r, len, fill) => Array.from({ length: n }, (_, i) => `<ellipse rx="${r}" ry="${len}" cy="${-len}" fill="${fill}" transform="rotate(${(360 / n) * i})"/>`).join('');
const frond = (dx, dy, color) => {
  const leaves = [0.3, 0.45, 0.6, 0.75, 0.9].map((t) => {
    const x = 2 * (1 - t) * t * dx * 0.2 + t * t * dx;
    const y = 2 * (1 - t) * t * dy * 1.3 + t * t * dy;
    const s = 9 * (1.1 - t);
    return `<ellipse cx="${x - s * 0.7}" cy="${y}" rx="${s}" ry="${s * 0.42}" fill="${color}" transform="rotate(35 ${x} ${y})"/><ellipse cx="${x + s * 0.7}" cy="${y}" rx="${s}" ry="${s * 0.42}" fill="${color}" transform="rotate(-35 ${x} ${y})"/>`;
  }).join('');
  return `<path d="M0 0Q${dx * 0.2} ${dy * 1.3} ${dx} ${dy}" stroke="${color}" stroke-width="2.4" fill="none" stroke-linecap="round"/>${leaves}`;
};

export const ART = {
  fern: (c = '#6fae5c') => frond(-30, -34, c) + frond(30, -36, c) + frond(-10, -52, '#86c46e') + frond(14, -48, c),
  mushroom: (c = '#d9764a') => `<path d="M-6 0C-5-12-4-18-5-24H5C4-18 6-10 7 0Z" fill="#efe3cc"/><path d="M-22-23C-20-44 20-44 22-23 8-19-8-19-22-23Z" fill="${c}"/><g fill="#fff3df"><circle cx="-9" cy="-30" r="3"/><circle cx="5" cy="-35" r="2.6"/><circle cx="12" cy="-27" r="2"/></g>`,
  flower: (c = '#f0c35a') => `<path d="M0 0Q4-20 0-34" stroke="#5f9a52" stroke-width="2.6" fill="none"/><ellipse cx="8" cy="-14" rx="9" ry="3.6" fill="#6fae5c" transform="rotate(-28 8 -14)"/><g transform="translate(0 -38)">${petals(6, 4.6, 8, c)}<circle r="4.5" fill="#7a4a22"/></g>`,
  bush: (c = '#c9526f') => `<g fill="#3f7a46"><circle cx="-16" cy="-12" r="15"/><circle cx="14" cy="-13" r="17"/><circle cx="0" cy="-25" r="17"/></g><g fill="${c}"><circle cx="-14" cy="-17" r="3.6"/><circle cx="4" cy="-31" r="3.6"/><circle cx="16" cy="-14" r="3.6"/><circle cx="-2" cy="-12" r="3.6"/><circle cx="22" cy="-24" r="3"/></g>`,
  pebble: () => `<ellipse cx="-8" cy="-7" rx="17" ry="9" fill="#8d9a92"/><ellipse cx="12" cy="-5" rx="11" ry="7" fill="#a9b4ab"/><ellipse cx="-11" cy="-10" rx="7" ry="2.6" fill="#b9c4bb" opacity=".6"/>`,
  sapling: () => `<path d="M0 0V-46" stroke="#8a6440" stroke-width="3.4"/><g fill="#8cc474"><ellipse cx="-11" cy="-33" rx="12" ry="5.6" transform="rotate(28 -11 -33)"/><ellipse cx="11" cy="-43" rx="12" ry="5.6" transform="rotate(-28 11 -43)"/><ellipse cx="0" cy="-54" rx="6" ry="11"/></g>`,
  oak: () => `<path d="M-9 0C-5-30-6-55-10-78H10C6-55 6-30 10 0Z" fill="#6e4f33"/><path d="M0-55L-26-80M0-62L24-88" stroke="#6e4f33" stroke-width="6" stroke-linecap="round"/><g fill="#3f7a46"><circle cx="-30" cy="-92" r="25"/><circle cx="28" cy="-96" r="27"/><circle cx="0" cy="-114" r="30"/><circle cx="-6" cy="-86" r="24"/></g><g fill="#5c9a58" opacity=".8"><circle cx="-12" cy="-120" r="13"/><circle cx="30" cy="-106" r="11"/></g>`,
  pine: () => `<rect x="-4" y="-14" width="8" height="14" fill="#6e4f33"/><g fill="#2f6347"><path d="M-30-12L0-58 30-12Z"/><path d="M-24-36L0-78 24-36Z"/><path d="M-17-60L0-96 17-60Z"/></g>`,
  stump: () => `<path d="M-24 0L-20-26H20L24 0Z" fill="#7a5636"/><ellipse cy="-26" rx="20" ry="8" fill="#d9b98a"/><g fill="none" stroke="#9a7450" stroke-width="1.3"><ellipse cy="-26" rx="14" ry="5.4"/><ellipse cy="-26" rx="8" ry="3"/><ellipse cy="-26" rx="3" ry="1.2"/></g>`,
  moon: () => `<circle cy="-20" r="21" fill="#f5efd6"/><g fill="#ddd5b4"><circle cx="-7" cy="-27" r="5"/><circle cx="8" cy="-14" r="3.6"/><circle cx="3" cy="-31" r="2.4"/></g>`,
  owl: () => `<ellipse cy="-18" rx="14" ry="18" fill="#9a7450"/><path d="M-13-30L-12-41-4-34H4L12-41 13-30Z" fill="#9a7450"/><ellipse cy="-12" rx="9" ry="11" fill="#d9b98a"/><g fill="#fff6dc"><circle cx="-6" cy="-27" r="6"/><circle cx="6" cy="-27" r="6"/></g><g fill="#23180f"><circle cx="-6" cy="-27" r="2.6"/><circle cx="6" cy="-27" r="2.6"/></g><path d="M-3-22L0-17 3-22Z" fill="#edae49"/><path d="M-9 0L-6-3M9 0L6-3" stroke="#edae49" stroke-width="2.4"/>`,
  fireflies: () => [[-28, -30], [6, -48], [30, -22], [-8, -12], [22, -58]].map(([x, y], i) => `<g class="guide-fly" style="animation-delay:${i * 0.5}s"><circle cx="${x}" cy="${y}" r="9" fill="#f4d75a" opacity=".22"/><circle cx="${x}" cy="${y}" r="2.8" fill="#fff3a6"/></g>`).join(''),
  butterfly: () => `<g transform="translate(0 -26)"><g fill="#e07a9d"><ellipse cx="-9" cy="-5" rx="9" ry="7" transform="rotate(20 -9 -5)"/><ellipse cx="9" cy="-5" rx="9" ry="7" transform="rotate(-20 9 -5)"/></g><g fill="#ab9ae8"><circle cx="-7" cy="6" r="5.4"/><circle cx="7" cy="6" r="5.4"/></g><path d="M0-10V10M0-10L-5-17M0-10L5-17" stroke="#2b2118" stroke-width="2" fill="none"/></g>`,
  snail: () => `<path d="M-20 0Q-22-9-12-9L14-7Q18-20 24-20V0Z" fill="#c9b58e"/><circle cx="-2" cy="-16" r="14" fill="#b5653a"/><path d="M-2-16m0 0a4 4 0 1 1 4 4a8 8 0 1 1 6-9" fill="none" stroke="#f1d3a8" stroke-width="2"/><path d="M20-19L18-28M25-19L28-27" stroke="#c9b58e" stroke-width="2" stroke-linecap="round"/>`,
  lantern: () => `<circle cy="-24" r="26" fill="#f4d75a" opacity=".16"/><path d="M0 0V-10" stroke="#59452f" stroke-width="3"/><rect x="-10" y="-34" width="20" height="24" rx="5" fill="#ffe9a0" stroke="#59452f" stroke-width="2.6"/><path d="M-13-34L0-46 13-34Z" fill="#59452f"/>`,
  stream: () => `<path d="M-70 0C-40-12-10 2 20-8S60-12 80-4" stroke="#6cbfdc" stroke-width="11" fill="none" stroke-linecap="round" opacity=".85"/><path d="M-50-4C-35-9-20-3-8-5M24-10C34-12 44-10 54-9" stroke="#d6f2fa" stroke-width="2" fill="none" stroke-linecap="round"/>`,
  acorn: () => `<ellipse cy="-10" rx="9" ry="11" fill="#c08a4a"/><path d="M-11-16C-9-25 9-25 11-16 4-13-4-13-11-16Z" fill="#7a5636"/><path d="M0-22Q1-27 5-28" stroke="#7a5636" stroke-width="2" fill="none"/>`,
  roots: () => `<g stroke="#d9c6a0" stroke-width="2" fill="none" stroke-linecap="round"><path d="M-80 4C-50 24-20 6 0 18S50 30 90 6"/><path d="M-40 13Q-34 28-52 34M0 18Q4 32-8 38M44 22Q52 34 70 36"/></g><g fill="#f5e7c2"><circle cx="-80" cy="4" r="4"/><circle cx="0" cy="18" r="4"/><circle cx="90" cy="6" r="4"/></g>`,
  web: () => `<g stroke="#e6efe6" stroke-width="1" fill="none" opacity=".85"><path d="M0-30L0-62M0-30L28-46M0-30L28-14M0-30L0 2M0-30L-28-14M0-30L-28-46"/><path d="M0-52L19-41 19-19 0-8-19-19-19-41ZM0-43L11-36 11-24 0-17-11-24-11-36Z"/></g><circle cy="-30" r="3.4" fill="#2b2118"/>`,
  star: () => `<path d="M0-26L4-16 15-15 7-8 9 3 0-3-9 3-7-8-15-15-4-16Z" fill="#fff0a8"/>`,
  compost: () => `<path d="M-26 0C-22-20 22-20 26 0Z" fill="#5b4330"/><g fill="#b5763c"><ellipse cx="-10" cy="-10" rx="7" ry="3.2" transform="rotate(24 -10 -10)"/><ellipse cx="7" cy="-13" rx="7" ry="3.2" transform="rotate(-30 7 -13)"/><ellipse cx="12" cy="-5" rx="6" ry="2.8"/></g><path d="M0-15Q-2-24 4-28" stroke="#8cc474" stroke-width="2" fill="none"/><ellipse cx="7" cy="-28" rx="5" ry="2.6" fill="#8cc474" transform="rotate(-24 7 -28)"/>`,
  bird: () => `<g transform="translate(0 -18)"><ellipse rx="14" ry="10" fill="#6cbfdc"/><circle cx="11" cy="-8" r="7.5" fill="#6cbfdc"/><path d="M17-9L26-6 17-4Z" fill="#edae49"/><circle cx="13" cy="-10" r="1.7" fill="#08202a"/><path d="M-12-2L-27-10-24 4Z" fill="#4a9ab8"/><path d="M-6-2Q2 8 10-1" fill="#d6f2fa"/></g>`,
};

export const art = (name, color) => (ART[name] || ART.pebble)(color);
