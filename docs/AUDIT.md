# Audit of FEATURES.md (os-quality-7, 2026-12-29)

90 of 657 lines, drawn with Python `random.seed(20261229)` + `random.sample` from FEATURES.md at 57e9177. Line numbers refer to that version.

| Result | Lines |
| --- | --- |
| Sampled | 90 |
| Passed first time | 49 |
| Partly tried (what was tried passed) | 5 |
| Not tried (ran out of time) | 36 |
| Failed | 0 |

No failures were found, so no product code and no feature line changed. The 36 lines not tried are unverified by this audit.

## Method
A fresh server and empty data folder per script run, fresh accounts made through the sign-up screen, a second browser context for chat, Playwright clicks and keys, no app source read and no tests reused. Shortcuts: clipboard text was set through the clipboard API, drops from the computer were synthetic DataTransfer events, line L164 was checked in a UTC+6 browser, and Calendar events for drag and search checks were made with Quick add. L162 and L163 (drag to create an event) were checked up to the pre-filled event editor, without pressing Save.

## Passed
- L10 Accounts and security: Lock screen
- L32 Desktop: Keyboard shortcut sheet
- L45 Search (Forage): Recent searches and items
- L77 Files: Version history
- L94 Notes: Paste a link over words
- L99 Notes: Mentions without a link
- L100 Notes: Tags
- L114 Notes: Focus mode
- L120 Tasks: Quick add in plain words
- L124 Tasks: Day summary ring
- L138 Tasks: Search
- L148 Tasks: Paste a list
- L150 Tasks: Web links in notes
- L162 Calendar: Drag across days
- L163 Calendar: Drag across time slots
- L164 Calendar: Sensible new events
- L169 Calendar: Drag to move or resize
- L172 Calendar: This one, later ones or all
- L179 Calendar: Search events
- L211 Calculator: Percent like a pocket calculator
- L215 Calculator: History
- L217 Calculator: Recall earlier sums
- L224 Calculator: Swap and copy units
- L227 Calculator: Graph functions
- L242 Cards: Edit and delete cards
- L243 Cards: Search in a deck
- L259 Chat: Unread counts
- L260 Chat: Edit and delete your own messages
- L268 Chat: Mention suggestions
- L272 Clock: Analog and digital clock
- L300 Code: Find and replace in a file
- L303 Code: Code folding
- L314 Code: File history
- L338 Demo world: One-click demo
- L352 Demo world: Reading
- L353 Demo world: Mail and chat
- L405 Habits: Add a habit
- L410 Habits: Year heatmap
- L412 Habits: Reorder
- L447 Ledger: Month navigation
- L466 Mail: Markdown letters with preview
- L479 Monitor: Live server figures
- L581 Settings: Test notification
- L588 Sheets: Type into cells
- L596 Sheets: Fill series
- L601 Sheets: Rows and columns
- L693 Terminal: First and last lines, counting
- L704 Terminal: Tab completion
- L716 Terminal: Scripts

## Partly tried
- L69 Files: Upload: uploading a whole folder was not done (pick, cancel, 64 MB limit and drag-drop passed)
- L75 Files: Preview pane: video preview not tried (picture, text, Markdown, CSV, audio passed)
- L142 Tasks: Select several: only Delete and Undo used; Complete, Date, Priority, Move, Tag only seen
- L246 Cards: Reset or delete a deck: Delete deck and Undo passed; effect of Reset progress not checked
- L415 Habits: Daily reminder: time is kept after setting; the reminder firing and skipping ticked days not checked

## Not tried
- L200 Board: Export
- L327 Contacts: Import vCard
- L426 Journal: Month heatmap
- L437 Journal: Year of leaves
- L445 Ledger: Categories
- L452 Ledger: Recurring entries
- L456 Ledger: Payee memory
- L501 Music: Keeps playing while minimised
- L507 Mycelium: Link two items
- L527 Reader: Highlights
- L530 Reader: Remembers your place
- L538 Rings: Peek at a day
- L541 Rings: Week, month, quarter
- L549 Rings: Timeline
- L561 Rootbound: Win and loss detection
- L563 Rootbound: Saved game
- L620 Sketch: Eyedropper
- L621 Sketch: Select, move, copy and paste
- L623 Sketch: Layers
- L626 Sketch: Undo and redo
- L631 Sketch: Save and download
- L637 Slides: Deck shelf
- L640 Slides: Seven layouts
- L645 Slides: Pictures from Files
- L653 Slides: Skip a slide
- L657 Slides: Text size and centring
- L663 Studio: 16 or 32 steps
- L669 Studio: Record what you play
- L673 Studio: Per-track volume, mute and solo
- L678 Studio: Save and open songs
- L703 Terminal: Command history
- L706 Terminal: Open things
- L720 Terminal: Text size
- L727 Writer: Bold, italic, underline, strikethrough
- L728 Writer: Headings
- L748 Writer: Export

## Second pass (os-quality-7b)

The same 36 "Not tried" lines, tried in a real browser with a fresh account.

| Batch | Lines | Passed | Failed | Running tally (of 36) |
| --- | --- | --- | --- | --- |
| 1: Sketch L620 L621 L623 L626 L631; Slides L637 L640 L645 L653 L657 | 10 | 10 | 0 | 10 tried, 10 passed |
| 2: Studio L663 L669 L673 L678; Terminal L703 L706 L720; Writer L727 L728 L748 | 10 | 10 | 0 | 20 tried, 20 passed |
| 3: Board L200; Contacts L327; Journal L426 L437; Ledger L445 L452 L456; Music L501 | 8 | 8 | 0 | 28 tried, 28 passed |
| 4 (partial): Mycelium L507; Reader L530; Rootbound L563 | 3 | 3 | 0 | 31 tried, 31 passed |

L527 L538 L541 L549 L561 are in the third pass below.

## Third pass (os-quality-9)

Real clicks and drags on fresh accounts, apps opened from All apps. All 8 lines passed, sub-steps included.

| Line | What was checked |
| --- | --- |
| L327 Contacts | From this computer; same file again imports 0 and reports 2 already here; From Files; Undo removes only that import; open .vcf in Files and confirm Import |
| L507 Mycelium | First and Second item from the default folders, Link them; then the Link two items button |
| L527 Reader | Drag, colour, change colour, remove, Undo |
| L538 Rings | Pointer on today shows date and item; older rings show date and "A quiet day" |
| L541 Rings | Week, Month, Quarter draw 7, 30 and 91 days |
| L549 Rings | Items by date, Notes, Tasks and All apps chips, search |
| L561 Rootbound | One win and two losses: winner, reason, score; See the board; Play again gives a new patch |
| L631 Sketch | Save with the default name, file in Files > Pictures, Ctrl+S overwrites it without asking, download arrow gives a PNG |

Totals for the 90 sampled lines: 85 passed, 5 partly tried (the "Partly tried" list above), 0 failed, 0 without a verdict.

Extra random lines (`random.seed(905)`, numbered in FEATURES.md at fdd05d5), all passed: L39 (Ctrl+K and Enter; Search button and click), L192 (sticky note, text, double-click on a shape, an arrow and empty space), L528 (note listed under Marks).
