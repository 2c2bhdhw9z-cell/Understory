// The right-hand panel (outline, backlinks, links) and the version history dialog.
import { html, useState, useEffect, useMemo, Icon, IconButton, Button, Segmented, fmt, cls } from '@os/ui';
import { Roots } from '/core/roots.js';
import { renderPreview } from './render.js';
import { counts, plain, diffLines, foldDiff } from './md.js';

export function SidePanel({ ctx, outline, backlinks, mentions, item, noun, onJump, onOpen, onLink, onClose }) {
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
    ${mentions.length > 0 && html`<h4>Mentions without a link (${mentions.length})</h4>
    <div class="notes-backlinks">
      ${mentions.map((m) => html`<div class="notes-mention" key=${m.id}>
        <button type="button" onClick=${() => onOpen(m.id)}><strong class="ellipsis">${m.title || 'Untitled note'}</strong><span>${plain(m.line)}</span></button>
        <${Button} small icon="link" title="Turn the words into a [[link]]" aria-label=${`Link the mention in ${m.title || 'Untitled note'}`} onClick=${() => onLink(m.id)}>Link<//></div>`)}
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
export function History({ close, load, snapshot, titles, gap, current }) {
  const [mode, setMode] = useState('page');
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
  const diff = useMemo(() => (version && mode === 'changes' ? diffLines(version.body, current.body) : null), [version, mode]);
  const added = diff?.filter((r) => r.type === 'add').length || 0;
  const removed = diff?.filter((r) => r.type === 'del').length || 0;
  const lines = (n) => `${n} ${n === 1 ? 'line' : 'lines'}`;

  const changes = () => {
    if (!diff) return html`<p class="muted pad">This note is too long to compare.</p>`;
    return html`<p class="notes-diffsum">${version.title !== current.title ? `The title was “${version.title || 'Untitled note'}”. ` : ''}${added || removed
      ? `Since this version: ${lines(added)} added, ${lines(removed)} removed.` : 'The text is the same as now.'}</p>
      ${(added || removed) > 0 && html`<div class="notes-diff">${foldDiff(diff).map((r) => (r.type === 'skip' ? html`<div class="notes-diff-skip">⋯ ${lines(r.count)} unchanged</div>`
        : html`<div class=${'notes-diff-' + r.type}><b aria-hidden="true">${r.type === 'add' ? '+' : r.type === 'del' ? '−' : ''}</b><span>${r.text || ' '}</span></div>`))}</div>`}`;
  };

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
        ${version && html`<div class="notes-version-title"><span class="grow ellipsis">${version.title || 'Untitled note'} <span class="muted small">${counts(version.body).words} words</span></span>
            <${Segmented} options=${[{ value: 'page', label: 'Page' }, { value: 'changes', label: 'Changes' }]} value=${mode} onChange=${setMode} /></div>
          ${mode === 'page' ? html`<div class="notes-preview" key="page" dangerouslySetInnerHTML=${{ __html: rendered }}></div>` : html`<div class="notes-changes" key="changes">${changes()}</div>`}`}
      </div>
    </div>`}
    <div class="actions">
      <span class="muted small grow" role="status">${note}</span>
      ${snapshot && items && html`<${Button} icon="save" onClick=${saveNow}>Save a version now<//>`}
      <${Button} onClick=${() => close(null)}>Close<//>
      ${items && items.length > 0 && html`<${Button} variant="primary" icon="rotate-ccw" disabled=${!version} onClick=${() => close(version)}>Restore this version<//>`}
    </div>`;
}
