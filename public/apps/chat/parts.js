// Pieces of the Chat window: the emoji picker, one message, and the box you write in.
import { html, useState, useEffect, useRef, useLayoutEffect, IconButton, Icon, fmt, cls } from '@os/ui';
import { isTouch } from '/core/device.js'; // on a touch screen, focus would push the keyboard up unasked

export const QUICK = ['👍', '❤️', '😂', '🎉', '😮', '😢'];
const EMOJI = [
  ['Smileys', '😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😋 😛 😜 🤪 🤗 🤭 🤫 🤔 🤨 😐 😶 😏 😒 🙄 😬 😌 😔 😴 🤒 🤢 🥵 🥶 🤯 🤠 🥳 😎 🤓 😕 🙁 😮 😲 😳 🥺 😧 😨 😥 😢 😭 😱 😖 😞 😓 😩 🥱 😤 😡'],
  ['Hands', '👍 👎 👌 ✌️ 🤞 🤟 🤘 👈 👉 👆 👇 ✋ 🖐️ 👋 🤙 💪 🙏 👏 🙌 👐 🤝 ✍️ 👀 🧠'],
  ['Hearts', '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 💕 💞 💓 💗 💖 💘 💝 💯'],
  ['Nature', '🌱 🌿 🍀 🍃 🍂 🍁 🍄 🌳 🌲 🌵 🌸 🌼 🌻 🌞 🌙 ⭐ ✨ 🔥 🌈 ☔ ❄️ 🐶 🐱 🐭 🐰 🦊 🐻 🐼 🐸 🐵 🐧 🦉 🦋 🐝 🐢 🐙'],
  ['Food', '🍎 🍊 🍋 🍌 🍉 🍇 🍓 🫐 🍒 🍑 🥝 🍅 🥑 🍞 🧀 🥚 🍔 🍟 🍕 🌮 🍣 🍩 🍪 🎂 🍰 🍫 ☕ 🍵 🍻 🥂'],
  ['Things', '🎉 🎊 🎈 🎁 🏆 ⚽ 🏀 🎮 🎲 🎵 🎸 📷 💻 📱 📚 ✏️ 📌 📎 🔒 🔑 💡 ⏰ 🚀 ✈️ 🚗 🚲 🏠 ✅ ❌ ❓ ❗'],
];

export function EmojiPicker({ at, onPick, onClose }) {
  const box = useRef();
  useEffect(() => {
    const outside = (e) => { if (!box.current.contains(e.target)) onClose(); };
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); onClose(); } };
    addEventListener('pointerdown', outside, true);
    addEventListener('keydown', esc, true);
    return () => { removeEventListener('pointerdown', outside, true); removeEventListener('keydown', esc, true); };
  }, []);
  return html`<div ref=${box} class="chat-picker" role="dialog" aria-label="Emoji" style=${`left:${at.x}px;top:${at.y}px`}>
    ${EMOJI.map(([title, list]) => html`<div key=${title}><div class="chat-picker-title">${title}</div>
      <div class="chat-picker-grid">${list.split(' ').map((e) => html`<button type="button" key=${e} aria-label=${e} onClick=${() => onPick(e)}>${e}</button>`)}</div></div>`)}
  </div>`;
}

export const Avatar = ({ p, size = 30, online }) => html`<span class="chat-avatar" style=${`background:${p?.color || 'var(--muted)'};width:${size}px;height:${size}px;font-size:${Math.round(size * 0.45)}px`} aria-hidden="true">${(p?.displayName || '?').slice(0, 1).toUpperCase()}${online !== undefined && html`<i class=${cls('chat-presence', online && 'on')}></i>`}</span>`;

/** Plain text with web links and @mentions. Everything stays text; only http(s) becomes a link. */
function rich(text, usernames) {
  return text.split(/(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]]|@[A-Za-z0-9._-]{1,23}[A-Za-z0-9_-])/g).map((part, i) => {
    if (i % 2 === 0) return part;
    if (part.startsWith('http')) return html`<a href=${part} target="_blank" rel="noopener noreferrer">${part}</a>`;
    return usernames.has(part.slice(1).toLowerCase()) ? html`<span class="chat-mention">${part}</span>` : part;
  });
}

export function Message({ m, grouped, me, people, usernames, quoted, flash, onReact, onReply, onEdit, onDelete, onPicker, onMenu, onJump }) {
  const who = people.get(m.from) || { displayName: 'Deleted account' };
  const mine = m.from === me;
  return html`<div class=${cls('chat-msg', grouped && 'grouped', flash && 'flash')} data-mid=${m.id} onContextMenu=${m.deleted ? undefined : (e) => onMenu(e, m)}>
    <div class="chat-gutter">${grouped ? html`<span class="chat-hover-time">${fmt.time(m.createdAt)}</span>` : html`<${Avatar} p=${who} />`}</div>
    <div class="chat-content">
      ${!grouped && html`<div class="chat-head"><strong>${who.displayName}</strong><span class="muted small" title=${fmt.dateTime(m.createdAt)}>${fmt.time(m.createdAt)}</span></div>`}
      ${m.replyTo && html`<button type="button" class="chat-quote" onClick=${() => quoted && !quoted.deleted && onJump(quoted.id)}>
        <${Icon} name="quote" size=${12} />${!quoted || quoted.deleted ? html`<em>a message that is no longer here</em>`
          : html`<strong>${people.get(quoted.from)?.displayName || 'Deleted account'}</strong><span class="ellipsis">${quoted.text.slice(0, 140)}</span>`}</button>`}
      ${m.deleted
        ? html`<div class="chat-text muted"><em>Message deleted</em></div>`
        : html`<div class="chat-text">${rich(m.text, usernames)}${m.editedAt && html` <span class="muted small" title=${`Edited ${fmt.dateTime(m.editedAt)}`}>(edited)</span>`}</div>`}
      ${Object.keys(m.reactions || {}).length > 0 && html`<div class="chat-reactions">${Object.entries(m.reactions).map(([emoji, ids]) => html`
        <button type="button" key=${emoji} class=${cls(ids.includes(me) && 'mine')} aria-label=${`${emoji} ${ids.length}`} aria-pressed=${ids.includes(me)}
          title=${ids.map((u) => (u === me ? 'You' : people.get(u)?.displayName || 'Someone')).join(', ')} onClick=${() => onReact(m, emoji)}>${emoji} <span>${ids.length}</span></button>`)}</div>`}
    </div>
    ${!m.deleted && html`<div class="chat-tools">
      <button type="button" class="chat-quick" title="Thumbs up" aria-label="Thumbs up" onClick=${() => onReact(m, '👍')}>👍</button>
      <${IconButton} icon="smile" title="Add reaction" onClick=${(e) => onPicker(e, (emoji) => onReact(m, emoji))} />
      <${IconButton} icon="reply" title="Reply" onClick=${() => onReply(m)} />
      ${mine && html`<${IconButton} icon="pencil" title="Edit" onClick=${() => onEdit(m)} />
        <${IconButton} icon="trash-2" title="Delete" onClick=${() => onDelete(m)} />`}
    </div>`}
  </div>`;
}

export function Composer({ ctx, rid, label, editing, people, reply, replyName, onSend, onTyping, onCancelEdit, onCancelReply, onEditLast, onPicker }) {
  const draft = () => ctx.prefs.get('drafts', {})[rid] || '';
  const [text, setText] = useState(draft);
  const [caret, setCaret] = useState(0);
  const [choice, setChoice] = useState(0);
  const [dismissed, setDismissed] = useState(null);
  const area = useRef();
  const toldAt = useRef(0);
  const queue = useRef(Promise.resolve());

  // What you were writing is kept per conversation, on the server.
  const keep = (value) => {
    const all = { ...ctx.prefs.get('drafts', {}) };
    if (value) all[rid] = value;
    else delete all[rid];
    ctx.prefs.set('drafts', all);
  };
  // Take the keyboard when a conversation opens, but never from another box someone is typing in.
  // Layout effects run before paint, so a late focus() never pulls the keyboard from a field already clicked.
  useLayoutEffect(() => { if (!isTouch() && ctx.window.isFocused() && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)) area.current.focus(); }, []);
  useLayoutEffect(() => { if (reply) area.current.focus(); }, [reply?.id]);
  useLayoutEffect(() => {
    if (!editing) return undefined;
    setText(editing.text);
    area.current.focus();
    return () => setText(draft());
  }, [editing?.id]);
  useLayoutEffect(() => {
    const el = area.current;
    el.style.height = 'auto';
    el.style.height = `${Math.min(140, el.scrollHeight + 2)}px`;
  }, [text]);

  const input = (value) => {
    setText(value);
    if (editing) return;
    keep(value);
    if (value.trim() && Date.now() - toldAt.current > 2000) { toldAt.current = Date.now(); onTyping(); }
  };
  const submit = () => {
    const value = text;
    if (!value.trim()) return;
    const edit = editing?.id;
    // The box is free again at once, so nothing typed while this is on its way gets overwritten.
    if (edit) onCancelEdit();
    else { setText(''); keep(''); toldAt.current = 0; }
    queue.current = queue.current.then(() => onSend(value, edit)).then((ok) => {
      if (ok) return;
      setText((now) => now || value);
      if (!edit) keep(value);
    });
  };
  // Text and caret change at once: a caret moved a frame later would jump behind keys already typed.
  const replace = (next, at) => {
    const el = area.current;
    el.value = next;
    el.focus();
    el.setSelectionRange(at, at);
    setCaret(at);
    input(next);
  };
  const insert = (emoji) => {
    const el = area.current;
    replace(el.value.slice(0, el.selectionStart) + emoji + el.value.slice(el.selectionEnd), el.selectionStart + emoji.length);
  };
  // "@bo" just before the caret offers the people whose username starts that way.
  const typed = /(?:^|\s)@([A-Za-z0-9._-]*)$/.exec(text.slice(0, caret));
  const part = typed?.[1].toLowerCase();
  const offers = typed && dismissed !== caret - part.length
    ? people.filter((u) => u.username.toLowerCase().startsWith(part) && u.username.toLowerCase() !== part).slice(0, 5) : [];
  const mention = (user) => {
    const start = caret - part.length;
    setChoice(0);
    replace(`${text.slice(0, start)}${user.username} ${text.slice(caret)}`, start + user.username.length + 1);
  };
  const key = (e) => {
    if (offers.length) {
      const i = Math.min(choice, offers.length - 1);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setChoice((i + (e.key === 'ArrowDown' ? 1 : offers.length - 1)) % offers.length); return; }
      if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') { e.preventDefault(); mention(offers[i]); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setDismissed(caret - part.length); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
    else if (e.key === 'ArrowUp' && !text && !editing) { e.preventDefault(); onEditLast(); }
    else if (e.key === 'Escape') {
      // Escape leaves reply or edit mode, but never throws away something you changed.
      if (editing && text === editing.text) { e.preventDefault(); e.stopPropagation(); onCancelEdit(); }
      else if (reply) { e.preventDefault(); e.stopPropagation(); onCancelReply(); }
    }
  };

  return html`<div class="chat-composer">
    ${offers.length > 0 && html`<div class="chat-mentions" role="listbox" aria-label="Mention someone">${offers.map((u, i) => html`
      <button type="button" role="option" key=${u.id} aria-selected=${i === Math.min(choice, offers.length - 1)} class=${cls(i === Math.min(choice, offers.length - 1) && 'active')}
        onMouseDown=${(e) => e.preventDefault()} onClick=${() => mention(u)}><${Avatar} p=${u} size=${20} /> ${u.displayName} <span class="muted">@${u.username}</span></button>`)}</div>`}
    ${editing && html`<div class="chat-context"><${Icon} name="pencil" size=${13} /><span class="grow">Editing your message. Enter saves.</span>
      <button type="button" class="btn btn-small btn-ghost" onClick=${onCancelEdit}>Cancel edit</button></div>`}
    ${reply && !editing && html`<div class="chat-context"><${Icon} name="reply" size=${13} /><span class="grow ellipsis">Replying to <strong>${replyName}</strong>: ${reply.text.slice(0, 120)}</span>
      <${IconButton} icon="x" title="Cancel reply" size=${13} onClick=${onCancelReply} /></div>`}
    <div class="chat-input">
      <textarea ref=${area} class="input" rows="1" maxlength="4000" aria-label=${label} placeholder=${label} value=${text}
        onInput=${(e) => { setCaret(e.target.selectionStart); setChoice(0); input(e.target.value); }} onKeyDown=${key}
        onClick=${(e) => setCaret(e.target.selectionStart)} onKeyUp=${(e) => setCaret(e.target.selectionStart)}></textarea>
      <${IconButton} icon="smile" title="Emoji" onClick=${(e) => onPicker(e, insert)} />
      <${IconButton} icon="send" title=${editing ? 'Save edit' : 'Send'} disabled=${!text.trim()} onClick=${() => { submit(); area.current.focus(); }} />
    </div>
  </div>`;
}
