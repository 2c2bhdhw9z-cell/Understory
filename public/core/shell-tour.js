/** First-run welcome tour: a spotlight on five places. Shown once per account; replayable from the Understory menu. */
import { html, useState, useEffect, useLayoutEffect, useRef, cls } from '@os/ui';
import { bus } from './bus.js';
import { isPhone, isTouch } from './device.js';
import { shellPrefs } from './shell-prefs.js';
import { settings } from './state.js';

const rectOf = (selector) => () => document.querySelector(selector)?.getBoundingClientRect();

/** The strip of forest floor where the garden grows. */
function gardenBed() {
  const s = document.querySelector('.desktop-surface')?.getBoundingClientRect();
  if (!s) return null;
  const height = Math.min(230, s.height / 2);
  return new DOMRect(s.left + 16, s.bottom - height - 12, s.width - 32, height);
}

const DESKTOP_STEPS = [
  { title: 'Forage finds and does everything', at: rectOf('.topbar-search'), text: () => 'Press Ctrl+K (or click Search) to open apps and files, search what you wrote, work out “12*7+3” or “10 km”, or type “new task buy milk”.' },
  { title: 'The dock', at: rectOf('.dock'), text: () => 'Click an app to open it, and again to tuck it away. Drag icons to reorder them; right-click one to keep or remove it. The last button shows all apps.' },
  { title: 'Windows and clearings', at: rectOf('.clearings'), text: () => 'Drag a window to a side or corner to tile it, or right-click its title bar. The four clearings are separate workspaces: Alt+1 to Alt+4 switch, Alt+E shows them all.' },
  { title: 'Your garden', at: gardenBed, text: () => (settings.get('garden', true) !== false
    ? 'What you make grows down here: notes as ferns, tasks as mushrooms, files as flowers. ' + (isTouch() ? 'Tap' : 'Click') + ' a plant to open it.'
    : 'Your garden is switched off. Turn it on in Quick settings and what you make will grow down here.') },
  { title: 'Notifications', at: rectOf('.topbar-bell'), text: () => 'Reminders and messages arrive here. You can replay this tour any time from the Understory menu.' },
];

const garden = DESKTOP_STEPS[3];
const PHONE_STEPS = [
  { title: DESKTOP_STEPS[0].title, at: rectOf('.topbar-search'), text: () => 'Tap the magnifier to open apps and files, search what you wrote, work out “12*7+3” or “10 km”, or type “new task buy milk”.' },
  { title: 'The dock', at: rectOf('.dock'), text: () => 'Tap an app to open it. The ‹ at the top of an app brings you back here, and the last button shows all apps. Touch and hold things for more choices.' },
  { title: 'Open apps', at: rectOf('.topbar-canopy'), text: () => 'The layers button shows everything you have open. Tap one to go back to it, or close it there.' },
  garden,
  DESKTOP_STEPS[4],
];
export const STEPS = isPhone() ? PHONE_STEPS : DESKTOP_STEPS;

export const startTour = () => bus.emit('shell:tour');

/** Marks the tour as seen (PUT /api/prefs/shell) and closes it. The test harness uses this too. */
export function dismissTour() {
  bus.emit('shell:tour-close');
  return shellPrefs.save('tourSeen', true);
}

/** Puts the card next to what it describes, inside the screen. */
function place(card, box) {
  const gap = 16;
  const edge = 12;
  const w = card.offsetWidth;
  const h = card.offsetHeight;
  const below = box.top + box.height / 2 < innerHeight / 2;
  const x = box.left + box.width / 2 - w / 2;
  const y = below ? box.bottom + gap : box.top - h - gap;
  card.style.left = Math.max(edge, Math.min(x, innerWidth - w - edge)) + 'px';
  card.style.top = Math.max(edge, Math.min(y, innerHeight - h - edge)) + 'px';
}

export function Tour({ covered }) {
  const [step, setStep] = useState(null);
  const [box, setBox] = useState(null);
  const card = useRef();
  const focused = useRef(null);
  const started = useRef(false);
  started.current = step !== null;
  const open = step !== null && !covered;

  useLayoutEffect(() => {
    const offStart = bus.on('shell:tour', () => { focused.current = null; setStep(0); });
    const offClose = bus.on('shell:tour-close', () => setStep(null));
    // The tour steps aside as soon as the person opens an app: it never sits on top of what they asked for.
    const offApp = bus.on('apps:wanted', () => { if (started.current) dismissTour(); });
    return () => { offStart(); offClose(); offApp(); };
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    const measure = () => setBox(STEPS[step].at() || null);
    measure();
    addEventListener('resize', measure);
    return () => removeEventListener('resize', measure);
  }, [step, open]);

  useLayoutEffect(() => {
    if (!open || !card.current) return;
    if (box) place(card.current, box);
    // Focus the main button when a step appears, never again (typing elsewhere is not interrupted).
    if (focused.current !== step) {
      focused.current = step;
      card.current.querySelector('.tour-next').focus({ preventScroll: true });
    }
  }, [box, open, step]);

  const last = step === STEPS.length - 1;
  const next = () => (last ? dismissTour() : setStep(step + 1));
  const back = () => setStep(Math.max(0, step - 1));

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      const inCard = card.current?.contains(e.target);
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') dismissTour();
      else if (inCard && e.key === 'ArrowRight') next();
      else if (inCard && e.key === 'ArrowLeft') back();
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [open, step]);

  if (!open) return null;
  return html`<div class="tour">
    ${box && html`<div class="tour-hole" style=${`left:${box.left - 6}px;top:${box.top - 6}px;width:${box.width + 12}px;height:${box.height + 12}px`}></div>`}
    <div class="tour-card" ref=${card} role="dialog" aria-label="Welcome tour">
      <div class="tour-count muted small">Welcome to Understory · Step ${step + 1} of ${STEPS.length}</div>
      <h3>${STEPS[step].title}</h3>
      <p>${STEPS[step].text()}</p>
      <div class="tour-dots" aria-hidden="true">${STEPS.map((s, i) => html`<i key=${s.title} class=${cls(i === step && 'on')}></i>`)}</div>
      <div class="row">
        <button type="button" class="btn btn-ghost" onClick=${dismissTour}>Skip</button>
        <span class="spacer"></span>
        <button type="button" class="btn" disabled=${step === 0} onClick=${back}>Back</button>
        <button type="button" class="btn btn-primary tour-next" onClick=${next}>${last ? 'Done' : 'Next'}</button>
      </div>
    </div>
  </div>`;
}
