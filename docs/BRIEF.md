# Brief (fixed points, binding)

A team builds one complete, highly detailed operating system that runs in the browser, in 8 hours. A person opens the page and works in it as on a real computer: apps in windows, their own files and settings, still there tomorrow. What it becomes is the team's design: aim high, original ideas, apps deep enough to do real work in.

- One shared git repository (this folder). What is committed at the hard stop is the OS.
- `PORT=<n> ./start.sh` in a fresh copy starts everything in the foreground on http://127.0.0.1:<n>/ (8080 by default) and answers within 2 minutes.
- `FEATURES.md` lists honestly everything that works: `## section` per app, then `- <feature>: <how a person tries it, in one sentence>`.
- `CREDITS.md` names every library, font, icon set and outside code with its license. `REPORT.md` at the end.
- Libraries and frameworks are welcome. NOT allowed: copying a whole existing web OS or app suite; any other AI model or AI service.
- Own name, own look. Never copy an existing operating system's name or look, never copy a named game.
- Commit small and often. Never rewrite history. Never delete another role's files.
- Test in a real browser with real clicks, and look at screenshots of your own work before saying it is done.
- No user can ever read another user's data.

## How it is judged
Every line of FEATURES.md is tried by hand in a browser. The main number is how many listed features really work; a listed feature that does not work counts against us. Then a person uses the OS for an hour and judges completeness and detail, ease of use, looks and originality. Many shallow apps lose to fewer deep ones; many deep ones win.
