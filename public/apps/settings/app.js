import { html, render, useState, useEffect, useLayoutEffect, SideItem } from '@os/ui';
import { Appearance } from './appearance.js';
import { Account } from './account.js';
import { Storage } from './storage.js';
import { YourData } from './data.js';
import { Notifications } from './notifications.js';
import { About } from './about.js';

const SECTIONS = [
  { id: 'appearance', label: 'Appearance', icon: 'sun', View: Appearance },
  { id: 'account', label: 'Account', icon: 'user', View: Account },
  { id: 'storage', label: 'Storage', icon: 'hard-drive', View: Storage },
  { id: 'data', label: 'Your data', icon: 'archive', View: YourData },
  { id: 'notifications', label: 'Notifications', icon: 'bell', View: Notifications },
  { id: 'about', label: 'About', icon: 'info', View: About },
];
const known = (id) => SECTIONS.some((s) => s.id === id);

function Settings({ ctx }) {
  const [section, setSection] = useState(known(ctx.args?.section) ? ctx.args.section : 'appearance');
  const current = SECTIONS.find((s) => s.id === section);
  // A layout effect: args sent right after mounting must not fall between the first render and the listener.
  useLayoutEffect(() => ctx.onArgs((a) => known(a?.section) && setSection(a.section)), []);
  useEffect(() => {
    ctx.setTitle(current.label);
    ctx.remember({ section });
  }, [section]);

  return html`<div class="app settings">
    <div class="settings-body">
      <nav class="sidebar settings-nav" aria-label="Settings sections">
        ${SECTIONS.map((s) => html`<${SideItem} key=${s.id} icon=${s.icon} label=${s.label} title=${s.label} active=${s.id === section}
          aria-current=${s.id === section ? 'page' : undefined} onClick=${() => setSection(s.id)} />`)}
      </nav>
      <main class="app-main settings-main" key=${section}>
        <div class="settings-page">
          <h2>${current.label}</h2>
          <${current.View} ctx=${ctx} />
        </div>
      </main>
    </div>
  </div>`;
}

export default function mount(el, ctx) {
  if (!document.getElementById('css-settings')) {
    document.head.append(Object.assign(document.createElement('link'), { id: 'css-settings', rel: 'stylesheet', href: '/apps/settings/style.css' }));
  }
  render(html`<${Settings} ctx=${ctx} />`, el);
  return () => render(null, el);
}
