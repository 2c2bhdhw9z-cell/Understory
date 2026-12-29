import { html, useEffect, Button, Icon, IconButton, fmt } from '@os/ui';
import { Group, useLoad, chime } from './parts.js';

function until(t) {
  const s = (t - Date.now()) / 1000;
  if (s < 60) return 'in under a minute';
  if (s < 3600) return `in ${Math.round(s / 60)} min`;
  if (s < 86400) return `in ${Math.round(s / 3600)} h`;
  return `in ${Math.round(s / 86400)} ${Math.round(s / 86400) === 1 ? 'day' : 'days'}`;
}

export function Notifications({ ctx }) {
  const [reminders, reload, error] = useLoad(() => ctx.reminders.list(), 5000);
  useEffect(() => ctx.on('notifications', reload), []); // one just fired
  const upcoming = (reminders || []).slice().sort((a, b) => a.at - b.at);
  const appName = (id) => ctx.apps().find((a) => a.id === id)?.name;
  const toArgs = { args: { section: 'notifications' } };

  const test = async () => {
    try {
      await ctx.notify('Test notification', 'If you can read this, notifications work.', toArgs);
      if (ctx.settings.get('sounds', true)) chime();
    } catch (e) { ctx.toast(e.message); }
  };
  const soon = async () => {
    try {
      await ctx.reminders.set('settings-test', { at: Date.now() + 60_000, title: 'Test reminder', body: 'You asked for this a minute ago in Settings.', ...toArgs });
      ctx.toast('A reminder will arrive in one minute, even if this window is closed.');
    } catch (e) { ctx.toast(e.message); }
    reload();
  };
  const remove = async (r) => {
    try {
      await ctx.reminders.remove(r.id);
      ctx.toast(`Reminder “${r.title}” deleted.`, { action: 'Undo', onAction: async () => { await ctx.reminders.set(r.id, r); reload(); } });
    } catch (e) { ctx.toast(e.message); }
    reload();
  };

  return html`
    <${Group} title="Try it" hint="Notifications appear at the bottom right and stay under the bell in the top bar.">
      <div class="row wrap">
        <${Button} variant="primary" icon="bell" onClick=${test}>Send a test notification<//>
        <${Button} icon="alarm-clock" onClick=${soon}>Remind me in a minute<//>
      </div>
    <//>
    <${Group} title="Coming up">
      ${error && html`<div class="settings-error" role="alert">${error}</div>`}
      ${reminders && !upcoming.length && html`<p class="muted">No reminders coming up. Reminders set in your apps are listed here and arrive even when the app is closed.</p>`}
      <ul class="settings-list" aria-label="Upcoming reminders">
        ${upcoming.map((r) => html`<li class="settings-item" key=${r.id}>
          <${Icon} name="alarm-clock" size=${20} />
          <div class="grow">
            <div class="row wrap"><strong>${r.title}</strong>${r.repeat && html`<span class="chip"><${Icon} name="repeat" size=${11} />${r.repeat}</span>`}${appName(r.app) && html`<span class="chip">${appName(r.app)}</span>`}</div>
            ${r.body && html`<div class="small ellipsis">${r.body}</div>`}
            <div class="muted small">${fmt.date(r.at)}, ${fmt.time(r.at)} · ${until(r.at)}</div>
          </div>
          <${IconButton} icon="trash-2" title=${`Delete reminder ${r.title}`} onClick=${() => remove(r)} />
        </li>`)}
      </ul>
    <//>`;
}
