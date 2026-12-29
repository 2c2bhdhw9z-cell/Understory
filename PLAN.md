# Understory: plan

**A quiet place under the canopy where your work grows.** A browser OS whose look is a forest floor (moss, bark, mushroom cream, firefly light) and whose ideas come from how a forest works.

## What makes it different
1. **The Garden**: the desktop is a living forest floor. What you create grows there (notes as ferns, tasks as mushrooms, files as flowers…); clicking a plant opens the item. Day and night follow your clock, fireflies come out after dark.
2. **Roots**: link any item to any other (note ↔ task ↔ event ↔ file ↔ contact). **Mycelium** draws the whole network.
3. **Rings**: nothing is lost. Files keep versions; the Rings app is a timeline of everything you did.
4. **Forage** (Ctrl+K): one box finds and does everything.
5. **Clearings** (workspaces) and **Canopy view** (all windows at once).
6. **Private by design**: server-side per-user data, a lock that survives reload.

## Apps (folder ids)
Plan: `tasks` `calendar` `contacts` `habits` `ledger` `clock`
Write: `notes` `writer` `journal` `reader` `slides` `cards`
Make: `sheets` `sketch` `board` `code` `terminal` `studio` `calculator`
Play: `music` `gallery` `fireflies` `rootbound` (original puzzle games)
Connect: `mail` `chat`
System: `files` `settings` `mycelium` `rings` `monitor` `guide`

## Roles
The lead plans, integrates and reviews. Builders work in waves of five; a second tester verifies every feature before it is listed (`features/pending/` → `features/`).

## Layout
`server/` kernel (`lib/`) and per-feature `modules/` · `public/core/` shell, window manager, SDK · `public/styles/` look · `public/apps/<id>/` one folder per app · `tests/` browser tests · `docs/` brief, rules, SDK, board.
