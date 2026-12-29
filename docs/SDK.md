# Understory SDK

Node server with no runtime dependencies + browser ES modules with no build step. Preact + htm.

## An app = one folder `public/apps/<id>/`
`manifest.json`
```json
{ "name": "Tasks", "description": "one line", "category": "Plan|Write|Make|Play|Connect|System", "order": 3,
  "icon": "icon.svg", "window": { "width": 900, "height": 600, "minWidth": 420, "minHeight": 320 },
  "single": true, "opens": [".md"], "openPriority": 10,
  "collections": [{ "name": "tasks", "label": "Task", "title": "title", "text": ["notes"] }] }
```
`collections` makes documents appear in Ctrl+K search (opened with `args {id, collection}`) and in the activity log. `opens` associates file extensions (opened with `args {path}`). Lower `openPriority` wins.

`icon.svg`: 48×48 viewBox (the design role supplies them; do not overwrite an existing one).

`app.js` (ES module; more files and `style.css` may sit next to it)
```js
import { html, render, useState, useCollection } from '@os/ui';
export default function mount(el, ctx) {
  render(html`<${App} ctx=${ctx} />`, el);
  return () => render(null, el);          // cleanup when the window closes
}
```
Load your own CSS once: `if (!document.getElementById('css-tasks')) document.head.append(Object.assign(document.createElement('link'), { id: 'css-tasks', rel: 'stylesheet', href: '/apps/tasks/style.css' }));` Prefix your class names with the app id.

## ctx
| | |
|---|---|
| `ctx.args`, `ctx.onArgs(fn)` | how the window was opened: `{path}`, `{id}`, ... `onArgs` fires when an open single window is asked again |
| `ctx.user` | `{id, username, displayName, color}` |
| `ctx.db(name)` | `list() get(id) create(data) update(id, patch) put(id, data) remove(id) subscribe(fn)`. Docs get `id, createdAt, updatedAt`. `create({id})` may choose the id |
| `ctx.fs` | `list(path) all() stat(path) exists(path) readText(path) readBlob(path) readBytes(path) url(path,{download}) write(path, data, {overwrite, snapshot}) mkdir(path,{exclusive}) move(from,to) copy(from,to) trash(path) listTrash() restore(id) purge(id) emptyTrash() star(path,bool) versions(path) readVersion(path,v) restoreVersion(path,v) usage() subscribe(fn)`. Info objects: `{id,name,path,type:'file'|'dir',size,mime,created,modified,starred,items}` |
| `ctx.paths` | `join dirname basename extname` |
| `ctx.prefs.get(k, fallback)/set(k, v)` | per user, per app, stored on the server |
| `ctx.settings.get/set/subscribe` | theme `dark|light|auto`, accent `moss|amber|berry|lake|clay|violet`, `clock24`, `sounds`, ... |
| `ctx.toast(msg, {title, action, onAction})` | |
| `await ctx.confirm(msg, {title, ok, danger})`, `ctx.alert(msg)`, `await ctx.prompt(label, {title, value, ok, type})` → string or null | never use `window.alert/confirm/prompt` |
| `await ctx.modal(({close}) => html…, {wide})` | custom dialog |
| `ctx.contextMenu(event, [{label, icon, onClick, danger, disabled, checked, hint, color}, 'separator'])` | |
| `await ctx.pickFile({extensions, folder})`, `ctx.saveFile({defaultName, extensions, folder})`, `ctx.pickFolder()` | → path or null |
| `ctx.openApp(id, args)`, `ctx.openPath(path)`, `ctx.openersFor(path)`, `ctx.apps()` | |
| `ctx.setTitle(t)`, `ctx.remember(args)` | `remember` = args that restore the window after reload |
| `ctx.shortcut('ctrl+s', fn)` | only while the window has focus (also `'delete'`, `'ctrl+shift+z'`, `'f2'`). Avoid Ctrl+W/T/N, Alt+arrows/L/A/D/W/M (shell/browser) |
| `ctx.notify(title, body, {args})` | notification (also toasts) |
| `ctx.reminders.set(id, {at: ms, title, body, args, repeat: 'daily'|'weekly'|'monthly'|'yearly'})`, `.remove(id)`, `.list()` | fired by the server even when the app is closed |
| `ctx.on(topic, fn)` | `'db:<collection>'`, `'fs'`, `'settings:changed'`, `'notify'`, or any server event type |
| `ctx.onClose(fn)` (return false to veto), `ctx.onDispose(fn)` | stop timers, audio, listeners in cleanup/onDispose |
| `ctx.window` | `{el, id, close, focus, maximize, isFocused}` |

## UI kit (`@os/ui`)
`html h render Fragment useState useEffect useRef useMemo useCallback useLayoutEffect useReducer cls`
`Button({icon, variant:'primary'|'ghost'|'danger', small, active})`, `IconButton({icon, title, active})`, `Icon({name, size})` (Lucide names; see `public/vendor/icons.js`), `Toolbar, Spacer, Sep, Sidebar, SideTitle, SideItem({icon,label,active,count,color})`, `EmptyState({icon,title,hint})`, `SearchBox({value,onInput})`, `Segmented({options,value,onChange})`, `Switch({checked,onChange,label})`, `useCollection(ctx, name) → [docs|null, col]` (live), `usePref(ctx, key, initial)`, `useAutosave(ctx, saveFn, delay) → {queue(value, fn?), flush, status, dirty}` + `SaveState`, `fmt.{time,date,shortDate,dateTime,iso,ago,bytes}` (`iso` = local YYYY-MM-DD), `markdown(text)` → sanitised HTML, `escapeHtml`, `downloadBlob(name, data, type)`, `iconSvg(name,size)`.

CSS: `.app > .toolbar + .app-row > (.sidebar + .app-main) + .statusbar`, `.btn .input .search .list .list-item .card .chip .badge table.grid .empty .row .col .grow .muted .small .ellipsis .pad`. Variables: `--bg --surface --surface-2 --surface-3 --border --text --text-2 --muted --accent --on-accent --danger --warning --success --info --radius --radius-s --font-ui --font-display --font-mono --shadow`.

## Server modules (only if the generic storage is not enough)
`server/modules/<id>.js`: `export default function ({ route, store, auth, vfs, db, events, system, hooks, sendBytes, HttpError, readBody }) { route('GET', '/api/<id>/thing/:x', async (c) => { c.user, c.params, c.query, await c.json() … return value; }); hooks.register.push((user) => …); }`. Cross-user features must check access on every request. `events.emit(userId, type, data)` reaches that user's pages (`ctx.on(type, fn)`). `system.notify(userId, {title, body, app, args})`. Data: `store.read(rel, fallback)/write(rel, value)`; keep per-user data under `u/<userId>/`, shared under `shared/`.

## Tests
`tests/apps/<id>.test.mjs` (see `tests/core.test.mjs` and the header of `tests/harness.mjs`): `await withOS(async (os) => { await os.register('ada'); const win = await os.open('<id>'); … await os.shot('<id>-main'); })`. Run `node tests/apps/<id>.test.mjs`. Then **look at** `tests/shots/<id>-main.png` with the image reader, in both themes (`await os.api('PATCH','/api/settings',{theme:'light'})` + reload), and fix what looks wrong.

## Roots (links between any items)
`import { Roots, docRef, fileRef } from '/core/roots.js'` then render `<${Roots} ctx=${ctx} item=${docRef('notes', note.id)} />` under an open item (`fileRef(info)` for files). Items come from `/api/search`, so your collection must be declared in the manifest. Server: `GET /api/links` returns the whole graph `{links, nodes}`.
Shared data shapes and settings keys are in docs/DATA.md; read it too.

## Phones
See docs/PHONE.md.
