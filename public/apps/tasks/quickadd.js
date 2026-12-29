// The quick-add line: plain words in, chips show what was understood before you press Enter.
import { html, useState, useRef, useMemo, Icon, IconButton, cls } from '@os/ui';
import { parseQuickAdd } from './nlp.js';
import { dayLabel, longDay, repeatLabel, PRIORITY_LABELS } from './model.js';
import { timeText } from './parts.js';
import { readChecklist } from './transfer.js';

const parts = new Intl.DateTimeFormat().formatToParts(new Date(2026, 0, 31)).map((p) => p.type);
const DAY_FIRST = parts.indexOf('day') < parts.indexOf('month');
const ICONS = { due: 'calendar', time: 'clock', priority: 'flag', tag: 'hash', list: 'inbox', repeat: 'repeat' };

function chipLabel(chip, parsed, today) {
  if (chip.kind === 'due') {
    const name = dayLabel(chip.value, today);
    const long = longDay(chip.value);
    return /^(Today|Tomorrow|Yesterday|.*day)$/.test(name) ? `${name} · ${long}` : long + (chip.value.slice(0, 4) === today.slice(0, 4) ? '' : ` ${chip.value.slice(0, 4)}`);
  }
  if (chip.kind === 'time') return timeText(parsed.due, chip.value);
  if (chip.kind === 'priority') return `${PRIORITY_LABELS[chip.value]} priority`;
  if (chip.kind === 'repeat') return repeatLabel(chip.value);
  return chip.value;
}

/** The "@Bil" or "#ho" being typed just before the caret. */
function tokenAt(text, caret) {
  const m = /(^|\s)([@#])([\p{L}\p{N}_-]*)$/u.exec(text.slice(0, caret));
  return m && { sign: m[2], typed: m[3], start: caret - m[3].length - 1, end: caret };
}

/**
 * `defaults` come from the view you are in (Today adds a date, a list adds itself).
 * onAdd receives the fields of the new task.
 */
export function QuickAdd({ lists, tags, defaults, today, inputRef, narrow, compact, onAdd, onMany, onHelp }) {
  const [text, setText] = useState('');
  const [ignore, setIgnore] = useState([]);
  const [dropped, setDropped] = useState([]); // view defaults switched off
  const [caret, setCaret] = useState(0);
  const [pick, setPick] = useState(0);
  const [closed, setClosed] = useState(null); // suggestion token dismissed with Esc
  const [nudge, setNudge] = useState(false);
  const own = useRef();
  const ref = inputRef || own;
  const names = useMemo(() => lists.map((l) => l.name), [lists]);
  const parsed = useMemo(() => (text.trim() ? parseQuickAdd(text, { lists: names, ignore, dayFirst: DAY_FIRST }) : null), [text, ignore, names]);

  const token = tokenAt(text, caret);
  const options = useMemo(() => {
    if (!token) return [];
    const typed = token.typed.toLowerCase();
    const pool = token.sign === '@' ? names : tags;
    if (pool.some((n) => n.toLowerCase() === typed)) return [];
    return pool.filter((n) => n.toLowerCase().startsWith(typed)).slice(0, 6);
  }, [token?.sign, token?.typed, names, tags]);
  const suggesting = options.length > 0 && closed !== token?.start;
  const chosen = Math.min(pick, options.length - 1);

  // What the view adds, unless the words say otherwise.
  const fromView = parsed ? [
    defaults.due && !parsed.due && !dropped.includes('due') && { kind: 'due', value: defaults.due },
    defaults.list && !parsed.list && !dropped.includes('list') && { kind: 'list', value: defaults.list },
    defaults.tag && !parsed.tags.includes(defaults.tag) && !dropped.includes('tag') && { kind: 'tag', value: defaults.tag },
  ].filter(Boolean) : [];

  const set = (value, at = value.length) => { setText(value); setCaret(at); setNudge(false); setPick(0); };

  const accept = (name) => {
    const word = token.sign === '@' && /\s/.test(name) ? `@"${name}"` : token.sign + name;
    const next = text.slice(0, token.start) + word + ' ' + text.slice(token.end).replace(/^\s+/, '');
    const at = token.start + word.length + 1;
    // Write the field now: the next keystroke must land after the accepted word.
    ref.current.value = next;
    ref.current.setSelectionRange(at, at);
    set(next, at);
  };

  const submit = () => {
    if (!parsed) return;
    if (!parsed.title) return setNudge(true);
    const view = Object.fromEntries(fromView.map((c) => [c.kind, c.value]));
    const due = parsed.due || view.due || '';
    onAdd({
      title: parsed.title,
      due,
      time: due ? parsed.time : '',
      priority: parsed.priority,
      list: parsed.list || view.list || '',
      tags: view.tag ? [...parsed.tags, view.tag] : parsed.tags,
      repeat: parsed.repeat,
      every: parsed.every,
      weekdays: parsed.weekdays,
      ...(parsed.monthDay ? { monthDay: parsed.monthDay } : {}),
    });
    set('');
    setIgnore([]);
    setDropped([]);
  };

  const onKeyDown = (e) => {
    if (e.isComposing) return;
    if (suggesting && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      setPick((chosen + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
    } else if (suggesting && (e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) {
      e.preventDefault();
      accept(options[chosen]);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      submit();
    } else if (e.key === 'Escape' && suggesting) {
      e.preventDefault();
      e.stopPropagation();
      setClosed(token.start);
    }
    // Otherwise the window's Esc takes the keyboard back to the list; the words stay.
  };

  // Pasting a list adds each line as its own task; whatever was typed stays in the box.
  const onPaste = (e) => {
    const lines = readChecklist(e.clipboardData?.getData('text/plain') || '');
    if (lines.length < 2) return;
    e.preventDefault();
    onMany(lines);
  };

  const chips = parsed ? [...parsed.chips.map((c) => ({ ...c, own: true })), ...fromView] : [];
  const remove = (chip) => {
    if (chip.own) setIgnore((list) => [...list, ...chip.raw]);
    else setDropped((list) => [...list, chip.kind]);
    ref.current.focus();
  };

  return html`<div class="tasks-quick">
    <div class="tasks-quickrow">
      <${Icon} name="plus" size=${17} />
      <input ref=${ref} type="text" class="tasks-quickinput" aria-label="Add a task" autocomplete="off" maxlength="400"
        placeholder=${narrow ? 'Add a task…' : compact ? 'Add a task, e.g. “Call Sam friday 5pm #work”' : 'Add a task, e.g. “Pay rent tomorrow 9:00 !high #home @Bills every month”'}
        value=${text} onInput=${(e) => { set(e.target.value, e.target.selectionStart); setClosed(null); }}
        onKeyUp=${(e) => setCaret(e.target.selectionStart)} onClick=${(e) => setCaret(e.target.selectionStart)} onKeyDown=${onKeyDown} onPaste=${onPaste} />
      ${text.trim() && html`<button type="button" class="btn btn-small btn-primary" onClick=${() => { submit(); ref.current.focus(); }}>Add</button>`}
      <${IconButton} icon="help-circle" title="What you can type here" size=${15} onClick=${onHelp} />
    </div>
    ${suggesting && html`<div class="tasks-suggest" role="listbox" aria-label="Suggestions">
      ${options.map((o, i) => html`<button type="button" role="option" aria-selected=${i === chosen} class=${cls(i === chosen && 'active')} key=${o}
        onMouseDown=${(e) => e.preventDefault()} onClick=${() => accept(o)}><${Icon} name=${token.sign === '@' ? 'inbox' : 'hash'} size=${13} />${o}</button>`)}
    </div>`}
    ${parsed && html`<div class="tasks-chips" aria-label="Understood">
      <span class="tasks-chiptitle ellipsis">${parsed.title ? `“${parsed.title}”` : ''}</span>
      ${chips.map((c, i) => html`<span class=${cls('chip', 'tasks-chip', 'k-' + c.kind, !c.own && 'auto', c.kind === 'priority' && 'p' + c.value)} key=${c.kind + i}
        title=${c.own ? '' : 'Added because of the view you are in'}>
        <${Icon} name=${ICONS[c.kind]} size=${11} />${chipLabel(c, { ...parsed, due: parsed.due || defaults.due }, today)}
        ${(!c.own || c.raw.length > 0) && html`<button type="button" title=${c.own ? `Keep “${c.raw.join(' ')}” as text` : 'Remove'} aria-label=${`Remove ${c.kind} chip`} onClick=${() => remove(c)}>×</button>`}
      </span>`)}
      ${nudge && html`<span class="tasks-nudge" role="alert">Add what needs doing</span>`}
    </div>`}
  </div>`;
}
