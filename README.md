# Sonder

Sonder is an offline writing studio for macOS and iOS. Create a project, open a chapter, and start typing. Click or tap the chapter title to rename its Markdown file. Select a passage to highlight it, tag it or leave a note. The gutter marker leads back to the note. Search covers one project or the whole library. Stats shows drafting pace, revision churn and writing history.

Open **Compare edits** in the chapter toolbar to compare two saved versions or an earlier version with the current draft. Sonder records text-changing saves from your first edit onward, including Markdown formatting. Revision history travels with the project in `.sonder/revisions`.

**Outline** sits at the top of a project's file list. It shows chapters in reading order with a one-line synopsis, a status (Idea, Drafting, Revising or Done), an optional point-of-view character and a word count, plus overall progress such as "3 of 24 chapters done". Drag a chapter in the outline or the sidebar to change the reading order. On a touchscreen, touch and hold, then drag. From the keyboard, focus a row and press Alt with the up or down arrow. The row's actions also include Move up and Move down. Order is saved per folder.

**Goals** keep a daily word goal and a streak. Choose whether the goal counts net words (added minus removed, including paste) or typed words (only what you type, so deleting doesn't take progress back). Text Sonder finds already in a chapter the first time it opens doesn't count toward the day. Days run midnight to midnight on the device's clock at the time of each edit. The streak counts days in a row that met the goal. Each Monday-to-Sunday week forgives up to the chosen number of rest days (0-3), and missing more resets the streak. Today never breaks a streak while it's still in progress. A goal change applies from that day on, so earlier days keep the goal they had. A project can also have a target length and deadline. Its pace spreads the words left over the days left, counting today and the deadline, using word counts read from the chapters on disk. Today's progress appears beside the session count under the manuscript. Stats shows the streak, the last 28 days against the goal, and each project's word count against its pace line. Meeting the goal shows one brief notice that you can dismiss. Daily goals are stored on the device; project targets are stored in the project.

**Sprints** are timed writing sessions of 15, 25 or 45 minutes, or any length up to 180. Start one from the timer button in the chapter toolbar. A small countdown sits in the top bar, away from the text, and opens controls to pause, resume, end early or discard. Only writing done in Sonder while the clock runs counts; time spent paused, imported text and edits made in other apps don't. The clock uses real time, so a sprint keeps running through a quit and relaunch, and one that runs out while Sonder is closed finishes on the next launch. The summary shows net words, characters typed, active writing time, words per minute (once there is at least a minute of active writing) and how the sprint compares with the average of your earlier ones. Each finished sprint is saved once as `.sonder/sprints/<id>.json` in every project it touched, and Stats lists recent sprints with a chart of net words per sprint. On iPhone and iPad, Sonder asks once for permission to send a local notification when a sprint ends while the app is in the background. An iPhone also gives a haptic tap when the summary opens.

**Focus mode** turns on from the focus button in the chapter toolbar or with ⌘⇧F (Ctrl+Shift+F elsewhere), and stays on until you turn it off, including after a relaunch. Typing hides the sidebar, breadcrumb, toolbar, session line and phone tab bar in place, so the text doesn't move. Moving the mouse, pressing Escape, tapping outside the text or closing the keyboard brings them back until the next keystroke. Other paragraphs dim so the one you're in stands out, and typewriter scrolling keeps the line you're writing about 45% of the way down the window (40% of the area above the keyboard on a phone). Both work in rich text and Markdown source, and both can be switched off in Settings. With reduced motion, the chrome and scrolling change without animation. On iOS the app reports where the software keyboard starts to the page, because the web view doesn't shrink its visible area for it.

**Export** compiles a project, or one folder of it, into a single manuscript in reading order. Open it from Export in the project sidebar or the Outline header. Choose which statuses to include, a chapter-heading style (such as "Chapter 1" plus the title, or "Chapter One") and the paper size. The author name is kept in Settings. A chapter that opens with a top-level heading uses that heading as its title; otherwise the file name is the title.

- **DOCX** follows standard manuscript format: a title page with the author and a rounded word count ("about 84,000 words": to the nearest hundred under 10,000, else the nearest thousand), 12 pt Times New Roman, double spacing, one-inch margins, a "Surname / TITLE / page" header numbered from the first chapter, each chapter starting a third of the way down a new page, and a centred # for scene breaks (`* * *`, `***`, `---` or a lone `#` in the Markdown).
- **PDF** uses the same layout with the built-in Times fonts. Those fonts cover Western European text; any other character prints as ? and the export says how many were replaced. DOCX and EPUB keep every character.
- **EPUB 3** has a contents page and one file per chapter.
- **Markdown** is one file with front matter and each chapter as a top-level heading.

Compiling runs in a worker. On the Mac the result goes through the save panel; on iOS through the share sheet, which includes Save to Files. Nothing is written into the project folder.

## Run

Use Node 24+, npm, Rust 1.95 and Xcode. Install dependencies with `npm ci`. Build-time dependencies require network access on the first installation. Packaged apps include their editor, icons, charts and SQLite engine.

| Target | Command |
| --- | --- |
| macOS development | `pnpm devtop` |
| macOS app bundle | `npm run desktop:build` |
| iOS | `npm run ios:sync`, open `ios/App/App.xcodeproj` and run the App scheme |
| Activity and annotation tests | `npm test` |
| macOS native editing, portability and stats tests | `npm run test:desktop` |

The native desktop test runs WKWebView with the production filesystem bridge. Editing checks run in a hidden window. The scroll-material check briefly shows an unfocused window so WebKit composites the blur layers. It writes to temporary libraries, restarts the process with a copied project, and compares the dashboard to a fixed two-project history. To exercise a file provider, set `SONDER_COPY_PARENT` to a local provider folder when running the test. It removes its temporary test folders on exit. Set `SONDER_SHOTS` to a folder to show the window unfocused and save a screenshot at each checkpoint in the journey.

## Projects and storage

New projects live in Documents/Sonder on macOS or in Sonder’s Documents folder in the iOS Files app. Use the project switcher’s **Open project folder** action for another location, including a downloaded folder in iCloud Drive. On iOS, the native picker grants access to that folder. Use **Import files** beside the chapter list to copy supporting material into the current folder. Select a folder to expand or collapse it. New chapters and folders go into the most recently opened folder. File actions include rename, move and recoverable deletion.

Chapters are UTF-8 Markdown. The rich editor supports headings, emphasis, lists, block quotes and links. Its source view preserves syntax the rich editor cannot round-trip. Autosave keeps a pending draft on the device and writes the chapter atomically. When the disk copy changes, Sonder preserves the external version and writes the writer’s edits to a sibling conflict file.

Reading order and outline details live in `.sonder/project.json`, keyed by the same stable IDs, so they survive renames, moves and copies. Files added outside Sonder appear at the end of their folder. Copy the entire project folder to move a manuscript between devices. The hidden `.sonder` directory contains stable file identifiers, notes, content fingerprints, recoverable deletions and portable writing activity. SQLite builds the local search index in a worker. There is no database or WAL file to sync. iCloud Drive handles transport independently of Sonder.

## Counting activity

Direct typing counts committed graphemes, including emoji and characters deleted later. Paste and imported text have separate event types. Word counts follow Unicode word boundaries. Gross words include typing and paste. Net words track changes in document length in words. A paragraph is a nonempty text block. Initial imports and edits detected outside Sonder contribute net changes without adding typing time.

A chapter session begins when its editor opens. Active time sums intervals of up to 60 seconds between edits. The first edit contributes zero elapsed time. CPM and WPM divide typed characters and typed words by active minutes. Churn measures the share of removed characters present at the start of that chapter session. Date buckets use local calendar time at the edit and weeks start on Monday. Stats can filter projects, chapters and dates and drill into individual days and sessions. The activity log stores counts, timestamps and identifiers. The separate notes file stores the selected quotation so a detached note remains readable.
