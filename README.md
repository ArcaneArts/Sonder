# Sonder

Sonder is an offline writing studio for macOS and iOS. Create a project, open a chapter, and start typing. Click or tap the chapter title to rename its Markdown file. Select a passage to highlight it, tag it or leave a note. The gutter marker leads back to the note. Search covers one project or the whole library. Stats shows drafting pace, revision churn and writing history.

Open **Compare edits** in the chapter toolbar to compare two saved versions or an earlier version with the current draft. Sonder records text-changing saves from your first edit onward, including Markdown formatting. Revision history travels with the project in `.sonder/revisions`.

## Run

Use Node 24+, npm, Rust 1.95 and Xcode. Install dependencies with `npm ci`. Build-time dependencies require network access on the first installation. Packaged apps include their editor, icons, charts and SQLite engine.

| Target | Command |
| --- | --- |
| macOS development | `pnpm devtop` |
| macOS app bundle | `npm run desktop:build` |
| iOS | `npm run ios:sync`, open `ios/App/App.xcodeproj` and run the App scheme |
| Activity and annotation tests | `npm test` |
| macOS native editing, portability and stats tests | `npm run test:desktop` |

The native desktop test runs WKWebView with the production filesystem bridge. Editing checks run in a hidden window. The scroll-material check briefly shows an unfocused window so WebKit composites the blur layers. It writes to temporary libraries, restarts the process with a copied project, and compares the dashboard to a fixed two-project history. To exercise a file provider, set `SONDER_COPY_PARENT` to a local provider folder when running the test. It removes its temporary test folders on exit.

## Projects and storage

New projects live in Documents/Sonder on macOS or in Sonder’s Documents folder in the iOS Files app. Use the project switcher’s **Open project folder** action for another location, including a downloaded folder in iCloud Drive. On iOS, the native picker grants access to that folder. Use **Import files** beside the chapter list to copy supporting material into the current folder. Select a folder to enter it and use the parent button to go back. File actions include rename, move and recoverable deletion.

Chapters are UTF-8 Markdown. The rich editor supports headings, emphasis, lists, block quotes and links. Its source view preserves syntax the rich editor cannot round-trip. Autosave keeps a pending draft on the device and writes the chapter atomically. When the disk copy changes, Sonder preserves the external version and writes the writer’s edits to a sibling conflict file.

Copy the entire project folder to move a manuscript between devices. The hidden `.sonder` directory contains stable file identifiers, notes, content fingerprints, recoverable deletions and portable writing activity. SQLite builds the local search index in a worker. There is no database or WAL file to sync. iCloud Drive handles transport independently of Sonder.

## Counting activity

Direct typing counts committed graphemes, including emoji and characters deleted later. Paste and imported text have separate event types. Word counts follow Unicode word boundaries. Gross words include typing and paste. Net words track changes in document length in words. A paragraph is a nonempty text block. Initial imports and edits detected outside Sonder contribute net changes without adding typing time.

A chapter session begins when its editor opens. Active time sums intervals of up to 60 seconds between edits. The first edit contributes zero elapsed time. CPM and WPM divide typed characters and typed words by active minutes. Churn measures the share of removed characters present at the start of that chapter session. Date buckets use local calendar time at the edit and weeks start on Monday. Stats can filter projects, chapters and dates and drill into individual days and sessions. The activity log stores counts, timestamps and identifiers. The separate notes file stores the selected quotation so a detached note remains readable.
