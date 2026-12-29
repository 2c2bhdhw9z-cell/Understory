# Phone layout: rules for apps

`html.phone` = touch screen, phone sized (one app fills the screen). `html.touch` = any touch screen. Both come from `public/core/device.js` (`isPhone()`, `isTouch()`).

- Scope every change to `html.phone` / `html.touch` CSS, or `isPhone()` / `isTouch()` in code. With a mouse, nothing may change.
- Touch and hold already fires `contextmenu`; double-tap already fires `dblclick`. Surfaces that need long presses themselves (drawing, game boards) set `data-no-longpress`.
- A finger needs: targets about 36px or more; nothing that appears only on hover; no action that needs a keyboard; a single tap to open list items where selecting alone is useless.
- Portrait 390x740 and a small 360x640 must work; landscape 780x360 must stay usable.
- Two or three panes: show one at a time (list, then detail with a back button) instead of squeezing them.
- Dragging inside a canvas or board needs `touch-action: none` on that surface only, so lists still scroll.
- Do not open the on-screen keyboard unasked (no autofocus when an app opens), except in Terminal-like apps where typing is the point.
- Check with `node tests/phone-audit.mjs <app>` and look at `tests/shots/phone-<app>.png`. Phone tests live in `tests/phone/`.
