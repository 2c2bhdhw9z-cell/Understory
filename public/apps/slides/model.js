// The deck file format (.deck is JSON) and the fixed lists the editor offers.

export const THEMES = [
  { id: 'moss', name: 'Moss', bg: '#14231a', bg2: '#2a4532', fg: '#eef4e6', muted: '#b7c9b1', accent: '#9fd07f' },
  { id: 'birch', name: 'Birch', bg: '#f2ecdd', bg2: '#fdfaf1', fg: '#262820', muted: '#5f5c4c', accent: '#657a2a' },
  { id: 'fern', name: 'Fern', bg: '#d7ecd5', bg2: '#f0f9ec', fg: '#12301f', muted: '#3f5f4a', accent: '#23723f' },
  { id: 'lake', name: 'Lake', bg: '#0c2430', bg2: '#17475a', fg: '#e8f7fb', muted: '#a5c9d3', accent: '#72d0e4' },
  { id: 'autumn', name: 'Autumn', bg: '#321a0f', bg2: '#62321a', fg: '#fcf0de', muted: '#dbbb9f', accent: '#f4a84e' },
  { id: 'mushroom', name: 'Mushroom', bg: '#eadccb', bg2: '#f8efe3', fg: '#38241a', muted: '#705a4c', accent: '#a94a28' },
  { id: 'dusk', name: 'Dusk', bg: '#19162e', bg2: '#35305c', fg: '#f2eeff', muted: '#b7afd4', accent: '#c6a9f5' },
  { id: 'firefly', name: 'Firefly', bg: '#080b09', bg2: '#162019', fg: '#f8f7e8', muted: '#a6ab98', accent: '#f4d75a' },
];

export const LAYOUTS = [
  { id: 'title', name: 'Title', icon: 'type' },
  { id: 'bullets', name: 'Bullets', icon: 'list' },
  { id: 'columns', name: 'Two columns', icon: 'columns-2' },
  { id: 'image', name: 'Image', icon: 'image' },
  { id: 'quote', name: 'Quote', icon: 'quote' },
  { id: 'number', name: 'Big number', icon: 'hash' },
  { id: 'section', name: 'Section', icon: 'bookmark' },
];

export const TRANSITIONS = [
  { id: 'fade', name: 'Fade' }, { id: 'slide', name: 'Slide' }, { id: 'rise', name: 'Rise' }, { id: 'zoom', name: 'Zoom' }, { id: 'none', name: 'None' },
];

export const themeOf = (id) => THEMES.find((t) => t.id === id) || THEMES[0];
export const uid = () => Math.random().toString(36).slice(2, 10);

const TEXT_FIELDS = ['title', 'subtitle', 'body', 'body2', 'head1', 'head2', 'image', 'caption', 'quote', 'author', 'number', 'kicker', 'notes', 'transition'];

export function blankSlide(layout = 'bullets', values = {}) {
  const s = { id: uid(), layout, fit: 'cover', reveal: false, skip: false };
  for (const f of TEXT_FIELDS) s[f] = '';
  return { ...s, ...values };
}

/** Reads a .deck file. Throws when it is not one; fills in whatever is missing. */
export function parseDeck(text) {
  if (!text.trim()) return { theme: 'moss', transition: 'fade', slides: [blankSlide('title')] };
  const d = JSON.parse(text);
  if (!d || !Array.isArray(d.slides)) throw new Error('This file is not a slide deck.');
  const seen = new Set();
  const slides = d.slides.filter((s) => s && typeof s === 'object').map((s) => {
    const out = blankSlide(LAYOUTS.some((l) => l.id === s.layout) ? s.layout : 'bullets');
    for (const f of TEXT_FIELDS) if (s[f] !== undefined) out[f] = String(s[f]);
    out.fit = s.fit === 'contain' ? 'contain' : 'cover';
    out.reveal = !!s.reveal;
    out.skip = !!s.skip;
    if (s.id && !seen.has(String(s.id))) out.id = String(s.id);
    seen.add(out.id);
    return out;
  });
  return { theme: themeOf(d.theme).id, transition: TRANSITIONS.some((t) => t.id === d.transition) ? d.transition : 'fade', slides: slides.length ? slides : [blankSlide('title')] };
}

export const serialize = (deck) => JSON.stringify({ kind: 'understory-deck', version: 1, ...deck }, null, 1);

export const TEMPLATES = [
  { id: 'blank', name: 'Blank', hint: 'One empty title slide', theme: 'moss', slides: () => [blankSlide('title')] },
  {
    id: 'talk', name: 'Talk', hint: 'Opening, sections, quote, number, close', theme: 'lake', slides: () => [
      blankSlide('title', { title: 'My talk', subtitle: 'Your name · today', notes: 'Say hello and why this matters to you.' }),
      blankSlide('bullets', { title: 'What we will cover', body: 'The problem\nWhat we tried\nWhat comes next', reveal: true }),
      blankSlide('section', { kicker: 'Part one', title: 'The problem' }),
      blankSlide('quote', { quote: 'Put a line here that you want people to remember.', author: 'Who said it' }),
      blankSlide('number', { number: '3', title: 'things to take home', subtitle: 'Change this to your number' }),
      blankSlide('title', { title: 'Thank you', subtitle: 'Questions?' }),
    ],
  },
  {
    id: 'update', name: 'Project update', hint: 'Status, progress and next steps', theme: 'birch', slides: () => [
      blankSlide('title', { title: 'Project update', subtitle: 'Project name · week of …' }),
      blankSlide('columns', { title: 'Where we are', head1: 'Done', body: 'First milestone', head2: 'Next', body2: 'Second milestone' }),
      blankSlide('number', { number: '40%', title: 'of the way there', subtitle: 'Replace with your own measure' }),
      blankSlide('bullets', { title: 'Risks and asks', body: 'What might slow us down\nWhat we need from you' }),
    ],
  },
];
