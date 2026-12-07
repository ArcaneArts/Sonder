# Sonder

Sonder is an offline writing studio for macOS and iOS. Create a project, open a chapter, and start typing. Click or tap the chapter title to rename its Markdown file. Select a passage to highlight it, tag it or leave a note. The gutter marker leads back to the note. Search covers one project or the whole library. Stats shows drafting pace, revision churn and writing history.

Open **Compare edits** in the chapter toolbar to compare two saved versions or an earlier version with the current draft. Sonder records text-changing saves from your first edit onward, including Markdown formatting. Revision history travels with the project in `.sonder/revisions`.

**Outline** sits at the top of a project's file list. It shows chapters in reading order with a one-line synopsis, a status (Idea, Drafting, Revising or Done), an optional point-of-view character and a word count, plus overall progress such as "3 of 24 chapters done". Drag a chapter in the outline or the sidebar to change the reading order. On a touchscreen, touch and hold, then drag. From the keyboard, focus a row and press Alt with the up or down arrow. The row's actions also include Move up and Move down. Order is saved per folder.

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
