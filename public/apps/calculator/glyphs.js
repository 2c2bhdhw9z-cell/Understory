// A few key faces the bundled fonts have no glyph for, drawn as small pictures.
import { html } from '@os/ui';

const svg = (body) => html`<svg class="icon" width="22" height="18" viewBox="0 0 24 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const BACKSPACE = svg(html`<path d="M8 3h13v14H8l-6-7z"/><path d="m11.500 7 6 6m0-6-6 6"/>`);
export const SQRT = svg(html`<path d="M3 11h2.500L9 17l4.500-14H22"/>`);
export const CBRT = svg(html`<path d="M3 12h2.500L9 17l4.500-13H22"/><path d="M3.500 2.500h3L4.800 5c2.500 0 2.500 3.500-1.300 3" stroke-width="1.3"/>`);
