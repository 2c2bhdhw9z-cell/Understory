/** Your data: download everything as a zip, or bring such a zip back. */
import { html, useState, useRef, Button, fmt, downloadBlob } from '@os/ui';
import { request } from '/core/api.js';
import { Group, plural } from './parts.js';

const send = async (file, query) => (await request('POST', `/api/account/import${query}`, { body: file, headers: { 'Content-Type': 'application/zip' } })).json();

/** "2 files, 1 folder and 5 items", or '' when there is nothing. */
function listing(parts) {
  const words = parts.filter(([n]) => n > 0).map(([n, one]) => plural(n, one));
  return words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0] || '';
}

export function YourData({ ctx }) {
  const [busy, setBusy] = useState('');
  const [chosen, setChosen] = useState(null); // { file, preview }
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [keepBoth, setKeepBoth] = useState(true);
  const [useLook, setUseLook] = useState(false);
  const picker = useRef();

  const download = async () => {
    setBusy('export');
    try {
      const blob = await (await request('GET', '/api/account/export')).blob();
      downloadBlob(`understory-${ctx.user.username}-${fmt.iso()}.zip`, blob);
      ctx.toast(`Export downloaded (${fmt.bytes(blob.size)}).`);
    } catch (e) { ctx.toast('Could not export: ' + e.message); }
    setBusy('');
  };
  const reset = () => { setChosen(null); setResult(null); setError(''); setKeepBoth(true); setUseLook(false); };
  const choose = async (e) => {
    const file = e.target.files[0];
    e.target.value = ''; // so that the same file can be chosen again
    if (!file) return;
    reset();
    setBusy('preview');
    try { setChosen({ file, preview: await send(file, '?preview=1') }); } catch (err) { setError(err.message); }
    setBusy('');
  };
  const run = async () => {
    setBusy('import');
    try {
      const done = await send(chosen.file, `?conflicts=${keepBoth ? 'copy' : 'skip'}&settings=${useLook ? 1 : 0}`);
      reset();
      setResult(done);
    } catch (err) { setError(err.message); }
    setBusy('');
  };

  const summary = (r) => ({
    added: listing([[r.files.added, 'file'], [r.folders, 'folder'], [r.items.added, 'item'], [r.reminders, 'reminder']]),
    differ: listing([[r.files.copied, 'file'], [r.items.copied, 'item']]),
    skipped: listing([[r.files.skipped, 'file'], [r.items.skipped, 'item']]),
    same: listing([[r.files.same, 'file'], [r.items.same, 'item']]),
  });
  const preview = chosen && summary(chosen.preview);
  const done = result && summary(result);
  const nothing = preview && !preview.added && !preview.differ && !useLook;
  const when = chosen?.preview.from.exportedAt ? fmt.dateTime(chosen.preview.from.exportedAt) : '';

  return html`
    <${Group} title="Export" hint="One zip with your files and folders, every app’s items as JSON, your mail and chat messages, your reminders and settings. The trash and earlier file versions are left out.">
      <div><${Button} variant="primary" icon="download" disabled=${!!busy} onClick=${download}>${busy === 'export' ? 'Preparing…' : 'Download export (.zip)'}<//></div>
    <//>
    <${Group} title="Import" hint="Bring an export back. Nothing you have now is replaced. Mail and chat messages are not brought back.">
      <input ref=${picker} type="file" accept=".zip,application/zip" hidden aria-label="Export file" onChange=${choose} />
      <div><${Button} icon="upload" disabled=${!!busy} onClick=${() => picker.current.click()}>${busy === 'preview' ? 'Reading…' : 'Choose export file…'}<//></div>
      ${error && html`<div class="settings-error" role="alert">${error}</div>`}
      ${preview && html`<div class="card col settings-import" role="region" aria-label="Import preview">
        <strong class="ellipsis">${chosen.file.name}</strong>
        <span class="muted small">Exported by @${chosen.preview.from.username}${when && `, ${when}`}</span>
        <ul>
          ${preview.added && html`<li><strong>New here:</strong> ${preview.added}</li>`}
          ${preview.same && html`<li><strong>Already here:</strong> ${preview.same}</li>`}
          ${preview.differ && html`<li><strong>Different from yours:</strong> ${preview.differ}</li>`}
          ${chosen.preview.invalid > 0 && html`<li class="muted">${plural(chosen.preview.invalid, 'entry', 'entries')} cannot be read and will be left out.</li>`}
          ${!preview.added && !preview.differ && html`<li>Everything in this export is already here.</li>`}
        </ul>
        ${preview.differ && html`<fieldset>
          <legend>For the ones that differ</legend>
          <label><input type="radio" name="conflicts" checked=${keepBoth} onChange=${() => setKeepBoth(true)} /> Keep both: add the imported ones as copies</label>
          <label><input type="radio" name="conflicts" checked=${!keepBoth} onChange=${() => setKeepBoth(false)} /> Keep mine: leave the imported ones out</label>
        </fieldset>`}
        ${chosen.preview.hasSettings && html`<label><input type="checkbox" checked=${useLook} onChange=${(e) => setUseLook(e.target.checked)} /> Also use its appearance settings (theme, accent, wallpaper…)</label>`}
        <div class="row"><div class="spacer"></div>
          <${Button} onClick=${reset} disabled=${!!busy}>Cancel<//>
          <${Button} variant="primary" onClick=${run} disabled=${!!busy || nothing}>${busy === 'import' ? 'Importing…' : 'Import'}<//>
        </div>
      </div>`}
      ${done && html`<div class="card col settings-import" role="status" aria-label="Import result">
        <strong>Import finished</strong>
        <ul>
          ${done.added && html`<li>Added ${done.added}.</li>`}
          ${done.differ && html`<li>Added copies of ${done.differ}, marked “(imported)”.</li>`}
          ${done.skipped && html`<li>Kept your version of ${done.skipped}.</li>`}
          ${done.same && html`<li>Already here: ${done.same}.</li>`}
          ${result.links > 0 && html`<li>Restored ${plural(result.links, 'link')} between items.</li>`}
          ${result.settingsRestored && html`<li>Appearance settings applied.</li>`}
          ${!done.added && !done.differ && !result.settingsRestored && html`<li>Nothing needed to be added.</li>`}
        </ul>
        <div class="row"><div class="spacer"></div><${Button} onClick=${reset}>Done<//></div>
      </div>`}
    <//>`;
}
