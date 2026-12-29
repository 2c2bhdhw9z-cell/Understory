# Team rules and quality bar

**Hard stop: 2026-12-29T09:25:30Z.** Check `date -u`; never guess the time. Whatever is committed then is what counts, so commit every time something works.

## Working in the shared folder
- Repository: `/projects/sandbox/Understory`. Everyone edits the same working tree at the same time.
- Only edit the files your task owns. If another part must change, say so in your report instead of editing it. Small additive fixes to `public/core/*` are allowed only if your task says so.
- Commit with `scripts/commit.sh "message" path...` (only your paths; it also pushes). Never `git add -A`, `git commit -a`, `git stash`, `git checkout --`, `git reset`, `git clean` or anything that touches other people's work.
- A test failing inside someone else's file may mean they are mid-edit. Do not fix or revert it.
- Servers do not survive between shell commands: each test starts its own (the harness does this). `/tmp` is wiped between commands.

- Several people edit at once: change existing files with targeted replacements (re-read right before editing); never overwrite a whole existing file from memory.

## Quality bar (every one of these has sunk real products)
1. All user data lives on the server, per user. Never `localStorage`/`sessionStorage`/`IndexedDB` for user data.
2. Everything survives a reload. Autosave keeps saving after the first save, and flushes when the window closes or the page reloads (`useAutosave`).
3. Never steal focus or overwrite a field while someone types: live updates, timers and saves must not re-create inputs or reset drafts. Test with slow typing (`os.type`, then wait 5 s and type more).
4. Escape closes menus and dialogs; it never throws away typed text.
5. Every visible control works. No placeholders, no "coming soon", no fake or invented data, honest empty states.
6. Sensible defaults (a new event in the evening is not suggested for this morning; use local time, not UTC, for dates).
7. Direct manipulation works as people expect: clicking a cell then typing enters text; Enter confirms; Delete deletes (with undo or confirm); right-click gives a menu.
8. Text stays readable in both themes and every accent: use the CSS variables, never hard-coded colours for chrome. On accent backgrounds use `var(--on-accent)`.
9. Usable in a 520 px wide window as well as maximized.
10. No console errors.

## Features list
- Builders write `features/pending/<app>.md`; a second tester moves verified lines into `features/<app>.md`. `node scripts/build-features.mjs` assembles `FEATURES.md`.
- Format: `## App Name`, then `- <feature>: <how a person tries it, in one sentence>`. One line per distinct feature, only what you have actually tried by clicking. Write it so a stranger can follow it exactly (name the buttons).

## Report back
Finish with at most 120 words: what works, what you committed, what is missing or broken, and anything another role must fix. No code in the report.
