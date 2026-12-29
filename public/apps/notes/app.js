import { html, render, useState, useEffect, useCollection, useAutosave, SaveState, Button, EmptyState, Toolbar, Spacer, fmt, cls } from '@os/ui';

function Notes({ ctx }) {
  const [notes, col] = useCollection(ctx, 'notes');
  const [openId, setOpenId] = useState(ctx.args.id || null);
  const [draft, setDraft] = useState(null);
  const saver = useAutosave(ctx, () => {});
  useEffect(() => ctx.onArgs((a) => a.id && open(a.id)), [notes]);
  useEffect(() => { if (openId && notes && draft?.id !== openId) open(openId); }, [notes, openId]);

  function open(id) {
    saver.flush();
    const note = notes?.find((n) => n.id === id);
    setOpenId(id);
    setDraft(note ? { id, title: note.title, body: note.body } : null);
  }
  function edit(patch) {
    const next = { ...draft, ...patch };
    setDraft(next);
    saver.queue(next, Object.assign((v) => col.update(v.id, { title: v.title, body: v.body }), { key: next.id }));
  }
  async function create() {
    await saver.flush();
    const note = await col.create({ title: 'Untitled note', body: '' });
    setOpenId(note.id);
    setDraft({ id: note.id, title: note.title, body: '' });
  }

  return html`<div class="app">
    <${Toolbar}><${Button} icon="plus" variant="primary" onClick=${create}>New note<//><${Spacer} />${draft && html`<${SaveState} status=${saver.status} />`}<//>
    <div class="app-row">
      <nav class="sidebar list" style="padding:0">
        ${notes?.slice().sort((a, b) => b.updatedAt - a.updatedAt).map((n) => html`<button key=${n.id} class=${cls('list-item', n.id === openId && 'active')} onClick=${() => open(n.id)}>
          <span class="grow"><div class="ellipsis">${n.title || 'Untitled note'}</div><small class="muted">${fmt.ago(n.updatedAt)}</small></span></button>`)}
      </nav>
      <div class="app-main">
        ${!draft && html`<${EmptyState} icon="notebook-pen" title="No note open" hint="Create a note or pick one on the left." />`}
        ${draft && html`<div class="col pad" style="height:100%">
          <input class="input" aria-label="Title" value=${draft.title} onInput=${(e) => edit({ title: e.target.value })} />
          <textarea class="input grow" aria-label="Note text" style="resize:none" value=${draft.body} onInput=${(e) => edit({ body: e.target.value })}></textarea>
        </div>`}
      </div>
    </div>
  </div>`;
}

export default function mount(el, ctx) {
  render(html`<${Notes} ctx=${ctx} />`, el);
  return () => render(null, el);
}
