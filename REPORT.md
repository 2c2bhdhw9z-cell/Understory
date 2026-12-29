# Understory: report

Built on 29 December 2026 in one 8-hour run (01:25 to 09:25 UTC) by a lead agent with up to five subagents at a time.

## What we built

A browser operating system with 31 apps and 657 listed features ([FEATURES.md](FEATURES.md)): about 51,000 lines of our own code and 13,000 lines of browser tests.

Ideas of its own:

- **Garden**: the desktop is a forest floor that follows your clock. What you make grows there as plants you can click.
- **Clearings and Canopy**: four workspaces and an overview of every window.
- **Forage** (Ctrl+K): search, calculate, convert and run commands from one box.
- **Roots and Mycelium**: link any item to any other, and see the web of links.
- **Rings**: your activity drawn as the growth rings of a trunk.
- **Fireflies** and **Rootbound**: two games with their own rules.

Apps: Files, Notes, Tasks, Calendar, Contacts, Habits, Ledger, Clock, Cards, Writer, Journal, Slides, Reader, Sheets, Code, Sketch, Board, Studio, Calculator, Terminal, Gallery, Music, Mail, Chat, Mycelium, Rings, Monitor, Field Guide, Settings, Fireflies, Rootbound.

## Run it

`PORT=8080 ./start.sh` (Node.js 18 or newer, nothing to install). **Explore with the demo account** opens a filled-in example world, shared by everyone who uses that button.

## How it was tested

- Browser tests with real clicks and typing: `npm test`. All 39 files passed on the final run at 08:59 UTC.
- A second agent, not the builder, tried feature lines before they were listed. Later passes followed FEATURES.md word for word and rewrote unclear lines. A few lines have minor sub-options that were seen but not clicked.
- Random audit of the finished list: 90 lines sampled and tried as written; 85 passed, 5 were only partly tried (those parts passed), none failed ([docs/AUDIT.md](docs/AUDIT.md)).
- Two security passes: access to other users' data, stored script injection, the lock screen, the demo account.
- Fresh clone, Node 18 and 20, killing the server during writes, and a load of 1,000 files, 2,000 tasks and 500 notes.

## Not tried

- Firefox, Safari and real phones. All testing used headless Chromium; the phone layout (added after the 8-hour run, on the `mobile` branch) was tried in its phone emulation only.
- Sound (Studio, Music, games, alarms) was checked as audio data and never heard.
- A real print dialog, and dragging files in from a real computer desktop (both simulated).
- MP3, OGG, FLAC and AAC playback; how emoji look.
- The 9:00 birthday reminder actually firing.

## What does not work yet

- No AI features: no local model was available, and the rules forbid other AI services.
- Code: TypeScript does not run, and previews cannot `fetch()` local files.
- Writer: one continuous page without pagination.
- Sheets: inserting a column does not move charts; references to other sheets must be typed.
- Terminal: no here-documents, subshells, shell functions or background jobs.
- Sketch and Gallery: undo history and unsaved Gallery edits are lost on reload, very large images are scaled down, animated GIFs show as stills.
- Narrower than about 1180 px, toasts can briefly cover controls.
- After a reload, chimes can stay muted until you click somewhere.
- The data export leaves out the trash and old file versions.
- Chat rooms are visible to every account on the server (direct messages are not).
- One server process storing JSON files, listening on 127.0.0.1 without TLS.

## Fairness note

Before the build, the lead had read the test sheet and video transcript about two earlier teams' systems, including their feature lists and how they were judged. Builders were given this repository's brief and documents, not that material. The quality bar in [docs/RULES.md](docs/RULES.md) and some test instructions do draw on the mistakes described there.
