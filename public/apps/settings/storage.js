import { html, useEffect, Button, fmt } from '@os/ui';
import { Group, Row, useLoad, plural } from './parts.js';

const KINDS = [['Text', 'Documents and text'], ['Images', 'Images'], ['Audio', 'Audio'], ['Video', 'Video'], ['Other', 'Other files']];
const RADIUS = 46;
const AROUND = 2 * Math.PI * RADIUS;

function Donut({ parts, total, files }) {
  let turned = 0;
  return html`<svg class="settings-donut" viewBox="0 0 120 120" role="img" aria-label=${`Files by kind, ${fmt.bytes(total)} in total`}>
    <circle cx="60" cy="60" r=${RADIUS} fill="none" stroke-width="16" style="stroke:var(--surface-3)" />
    ${parts.filter((p) => p.bytes > 0).map((p) => {
      const length = (p.bytes / (total || 1)) * AROUND;
      const ring = html`<circle key=${p.kind} class=${`settings-kind-${p.kind}`} cx="60" cy="60" r=${RADIUS} fill="none" stroke-width="16"
        stroke-dasharray=${`${length} ${AROUND - length}`} stroke-dashoffset=${-turned} transform="rotate(-90 60 60)"><title>${p.label}: ${fmt.bytes(p.bytes)}</title></circle>`;
      turned += length;
      return ring;
    })}
    <text x="60" y="60" text-anchor="middle" class="settings-donut-total">${fmt.bytes(total)}</text>
    <text x="60" y="75" text-anchor="middle" class="settings-donut-files">${plural(files, 'file')}</text>
  </svg>`;
}

export function Storage({ ctx }) {
  const [data, reload, error] = useLoad(async () => {
    const [usage, more] = await Promise.all([ctx.fs.usage(), ctx.api.get('/api/account/storage')]);
    return { usage, ...more };
  }, 5000);
  useEffect(() => {
    const offFs = ctx.fs.subscribe(reload);
    const offDb = ctx.on('db', reload);
    return () => { offFs(); offDb(); };
  }, []);
  if (error && !data) return html`<div class="settings-error" role="alert">${error}</div>`;
  if (!data) return html`<p class="muted">Measuring…</p>`;

  const { usage, trash, versions, collections } = data;
  const parts = KINDS.map(([kind, label]) => ({ kind, label, bytes: usage.byKind[kind] || 0 }));
  const share = (bytes) => (usage.bytes ? (bytes / usage.bytes) * 100 : 0);
  const percent = (bytes) => (bytes && share(bytes) < 1 ? '<1%' : `${Math.round(share(bytes))}%`);
  const icons = new Map(ctx.apps().map((a) => [a.id, `/apps/${a.id}/${a.icon || 'icon.svg'}`]));

  const emptyTrash = async () => {
    const message = `${plural(trash.items, 'item')} in the trash (${fmt.bytes(trash.bytes)}) will be deleted for good.`;
    if (!(await ctx.confirm(message, { title: 'Empty the trash?', ok: 'Empty trash', danger: true }))) return;
    try {
      await ctx.fs.emptyTrash();
      ctx.toast('Trash emptied.');
    } catch (e) { ctx.toast(e.message); }
    reload();
  };

  return html`
    <${Group} title="Files by kind">
      ${!usage.files ? html`<p class="muted">No files yet. Files you create or upload are counted here by kind.</p>` : html`
        <div class="settings-usage">
          <${Donut} parts=${parts} total=${usage.bytes} files=${usage.files} />
          <ul class="settings-legend" aria-label="Usage by kind">
            ${parts.filter((p) => p.bytes > 0).map((p) => html`<li key=${p.kind}>
              <span class=${`settings-key settings-kind-${p.kind}`}></span><span class="grow">${p.label}</span>
              <span>${fmt.bytes(p.bytes)}</span><span class="muted settings-percent">${percent(p.bytes)}</span></li>`)}
          </ul>
        </div>
        <p class="muted small">In ${plural(usage.folders, 'folder')}. The trash is counted separately.</p>`}
    <//>
    <${Group} class="boxed">
      <${Row} title="Trash" hint=${trash.items ? `${plural(trash.items, 'item')}, ${fmt.bytes(trash.bytes)}` : 'Empty'}>
        <${Button} icon="trash-2" disabled=${!trash.items} onClick=${emptyTrash}>Empty trash<//>
      <//>
      <${Row} title="Earlier versions of files" hint="Kept so that a change can be undone">
        <span>${fmt.bytes(versions.bytes)}</span>
      <//>
    <//>
    <${Group} title="Items in your apps">
      ${!collections.length ? html`<p class="muted">Your apps have not saved anything yet.</p>` : html`
        <table class="grid" aria-label="Items in your apps">
          <thead><tr><th>App</th><th>Kind</th><th class="settings-number">Items</th><th class="settings-number">Size</th></tr></thead>
          <tbody>${collections.map((c) => html`<tr key=${c.name}>
            <td><span class="row">${icons.has(c.app) && html`<img src=${icons.get(c.app)} alt="" width="20" height="20" />`}${c.appName || 'Other'}</span></td>
            <td>${c.label}</td>
            <td class="settings-number">${c.count}${c.trashed > 0 && html`<span class="muted"> (+${c.trashed} in trash)</span>`}</td>
            <td class="settings-number">${fmt.bytes(c.bytes)}</td>
          </tr>`)}</tbody>
        </table>`}
    <//>`;
}
