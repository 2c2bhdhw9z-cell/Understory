# Shared data shapes

Apps read each other's collections, so use exactly these names and fields. Add fields if needed; never rename. Dates are LOCAL `'YYYY-MM-DD'` strings (`fmt.iso()`), times `'HH:MM'`. Every doc also has `id, createdAt, updatedAt`.

| collection | fields | manifest title/text |
|---|---|---|
| `notes` | `title, body (markdown), pinned, trashed, trashedAt, history:[{at,title,body}]` | title / body |
| `tasks` | `title, notes, done, doneAt, due, time, priority 0-3, list, tags[], subtasks:[{id,title,done}], repeat null\|'daily'\|'weekly'\|'monthly'\|'yearly', order` | title / notes |
| `events` | `title, date, endDate, start, end, allDay, location, notes, color, repeat (as above), remind (minutes before, or null)` | title / notes, location |
| `contacts` | `name, email, phone, org, birthday ('YYYY-MM-DD' or '--MM-DD'), address, notes, tags[], favorite, color` | name / email, phone, org, notes |
| `habits` | `name, color, days:{'YYYY-MM-DD':true}, target (per week), archived` | name |
| `journal` | `date, body, mood 1-5, tags[]` | date / body |
| `transactions` | `date, amount (negative = expense), category, payee, note, account` | payee / category, note |
| `budgets` | `category, limit` | category |

Notes trash is a flag (`trashed`) so it can be restored; other apps delete with undo (re-create with the same `id`).
Filtering: ignore notes with `trashed: true` everywhere.

## Settings keys (`ctx.settings`)
`theme: 'dark'|'light'|'auto'`, `accent: 'moss'|'amber'|'berry'|'lake'|'clay'|'violet'`, `wallpaper: 'forest'|'rain'|'snow'|'plain'`, `garden: true|false` (living plants on the desktop, default true), `clock24: true|false` (default true), `sounds: true|false`.
