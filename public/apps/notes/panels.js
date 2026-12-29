// The right-hand panel (outline, backlinks, links) and the version history dialog.
import { html, useState, useEffect, useMemo, Icon, IconButton, Button, fmt, cls } from '@os/ui';
import { Roots } from '/core/roots.js';
import { renderPreview } from './render.js';
import { counts, plain } from './md.js';

export function SidePanel({ ctx, outline, backlinks, item, noun, onJump, onOpen, onClose }) {
  const top = Math.min(...outline.map((h) => h.level), 6);
  return html`<aside class="notes-aside" aria-label="Outline and links">
    <div class="notes-asidehead"><h4>Outline</h4>${onClose && html`<${IconButton} icon="x" size=${13} title="Close panel" onClick=${onClose} />`}</div>
    <div class="notes-outline">
      ${outline.map((h) => html`<button type="button" key=${h.line} style=${`padding-left:${8 + (h.level - top) * 12}px`} title="Jump to this heading" onClick=${() => onJump(h.line)}>${h.text}</button>`)}
      ${!outline.length && html`<p class="notes-hint">Lines that start with # become headings and show up here.</p>`}
    </div>
    ${backlinks && html`<h4>Backlinks${backlinks.length ? ` (${backlinks.length})` : ''}</h4>
    <div class="notes-backlinks">
      ${backlinks.map((b) => html`<button type="button" key=${b.id} onClick=${() => onOpen(b.id)}>
        <strong class="ellipsis">${b.title || 'Untitled note'}</strong><span>${plain(b.line)}</span></button>`)}
      ${!backlinks.length && html`<p class="notes-hint">No note links here yet. Write [[this note’s title]] in another note.</p>`}
    </div>`}
    <h4>Linked items</h4>
    <div class="notes-roots">${item && html`<${Roots} ctx=${ctx} item=${item} />`}
      <p class="notes-hint">Connect tasks, files and events to this ${noun}.</p></div>
  </aside>`;
}

/**
 * items: newest first, [{key, at, detail, get: async () => ({title, body})}].
 * close(version) restores it.
 */
export function History({ close, load, snapshot, titles, gap }) {
  const [items, setItems] = useState(null);
  const [picked, setPicked] = useState(null);
  const [version, setVersion] = useState(null);
  const [note, setNote] = useState('');
  useEffect(() => { load().then((l) => { setItems(l); setPicked(l[0]?.key ?? null); }); }, []);
  useEffect(() => {
    let alive = true;
    const item = items?.find((i) => i.key === picked);
    if (!item) setVersion(null);
    else item.get().then((v) => alive && setVersion(v));
    return () => { alive = false; };
  }, [picked, items]);
  const rendered = useMemo(() => (version ? renderPreview(version.body, { titles, readOnly: true }) : ''), [version]);

  const saveNow = async () => {
    const newest = items[0]?.key;
    const list = await snapshot();
    setItems(list);
    setPicked(list[0]?.key ?? null);
    setNote(!list.length ? 'Write something first.' : list[0].key !== newest ? 'Version saved.' : 'Nothing has changed since the latest version.');
  };

  return html`<h3>Version history</h3>
    ${items && !items.length && html`<p class="muted">No earlier versions yet. While you edit, a version is kept at most every ${gap}.</p>`}
    ${items && items.length > 0 && html`<div class="notes-history">
      <div class="notes-versions" role="listbox" aria-label="Versions">
        ${items.map((i) => html`<button type="button" role="option" aria-selected=${i.key === picked} key=${i.key} class=${cls(i.key === picked && 'active')} onClick=${() => setPicked(i.key)}>
          <strong>${fmt.dateTime(i.at)}</strong><span>${fmt.ago(i.at)} · ${i.detail}</span></button>`)}
      </div>
      <div class="notes-version">
        ${version && html`<div class="notes-version-title">${version.title || 'Untitled note'} <span class="muted small">${counts(version.body).words} words</span></div>
          <div class="notes-preview" dangerouslySetInnerHTML=${{ __html: rendered }}></div>`}
      </div>
    </div>`}
    <div class="actions">
      <span class="muted small grow" role="status">${note}</span>
      ${snapshot && items && html`<${Button} icon="save" onClick=${saveNow}>Save a version now<//>`}
      <${Button} onClick=${() => close(null)}>Close<//>
      ${items && items.length > 0 && html`<${Button} variant="primary" icon="rotate-ccw" disabled=${!version} onClick=${() => close(version)}>Restore this version<//>`}
    </div>`;
}
