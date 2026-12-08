import {
  mkdtemp,
  mkdir,
  readFile,
  writeFile,
  readdir,
  cp,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { WritingSession } from "../src/activity.ts";
import { parseInbox } from "../src/ideas.ts";
import { strFromU8, unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
const sandbox = await mkdtemp(join(tmpdir(), "sonder-journey-"));
let copy;
function run(library, phase, width = 1200, extra = {}) {
  execFileSync("src-tauri/target/debug/examples/desktop_journey", [], {
    // Each step fails by itself within seconds; this only stops a window that never reports back.
    timeout: Number(process.env.SONDER_PHASE_TIMEOUT) || 90000,
    stdio: "inherit",
    env: {
      ...process.env,
      SONDER_TEST_LIBRARY: library,
      SONDER_TEST_PHASE: phase,
      SONDER_TEST_WIDTH: String(width),
      ...extra,
    },
  });
}
try {
  execFileSync(
    "cargo",
    [
      "build",
      "--features",
      "tauri/custom-protocol",
      "--manifest-path",
      "src-tauri/Cargo.toml",
      "--example",
      "desktop_journey",
    ],
    { stdio: "inherit" },
  );
  const library = join(sandbox, "Library");
  await mkdir(library);
  run(library, "write");
  const [name] = await readdir(library),
    project = join(library, name);
  assert.equal(
    await readFile(join(project, "Drafts/Tides.md"), "utf8"),
    "**The shore remembers.**",
  );
  // Exercise portability by restarting the native process in a fresh library containing only the copied project.
  copy = await mkdtemp(
    join(process.env.SONDER_COPY_PARENT || sandbox, "Sonder portability-"),
  );
  await cp(project, join(copy, name), { recursive: true });
  run(copy, "reopen", 820);
  assert.equal(
    await readFile(join(copy, name, "Shore.md"), "utf8"),
    "Edited in another app",
  );
  const conflict = (await readdir(join(copy, name))).find((f) =>
    f.endsWith(".conflict.md"),
  );
  assert.ok(conflict);
  assert.match(
    await readFile(join(copy, name, conflict), "utf8"),
    /A local revision/,
  );
  const fixture = join(sandbox, "history");
  await mkdir(fixture);
  const sun = new Date(2026, 11, 6, 12).getTime(),
    mon = new Date(2026, 11, 7, 12).getTime();
  for (const [name, initial, final, ops] of [
    [
      "A",
      "",
      "Sea 🌊\nSalt wind",
      [
        ["Sea", "typing", sun],
        ["Sea 🌊", "typing", sun + 10000],
        ["Sea 🌊\nSalt wind", "paste", sun + 80000],
      ],
    ],
    [
      "B",
      "Sea",
      "Sky",
      [
        ["Sky", "replace", mon],
        ["Sea", "undo", mon + 5000],
        ["Sky", "redo", mon + 10000],
      ],
    ],
  ]) {
    const doc = crypto.randomUUID(),
      projectId = crypto.randomUUID(),
      session = new WritingSession(initial);
    let before = initial;
    const rows = [];
    for (const [after, kind, time] of ops) {
      rows.push(
        session.record(
          doc,
          before,
          after,
          kind,
          time,
          0,
          name === "B" ? { from: 0, to: 3 } : undefined,
        ),
      );
      before = after;
    }
    const p = join(fixture, name);
    await mkdir(join(p, ".sonder/activity"), { recursive: true });
    await writeFile(join(p, "Chapter.md"), final);
    await writeFile(
      join(p, ".sonder/project.json"),
      JSON.stringify({
        version: 1,
        id: projectId,
        name,
        files: { "Chapter.md": doc },
      }),
    );
    await writeFile(
      join(p, ".sonder/activity/events.json"),
      JSON.stringify(rows),
    );
    // Provide the receipt a normal completed save leaves, so reopening does not import the fixture a second time.
    const { snapshot } = await import("../src/activity.ts");
    await mkdir(join(p, ".sonder/state"));
    await writeFile(
      join(p, ".sonder/state", doc + ".json"),
      JSON.stringify(await snapshot(final, final, crypto.randomUUID())),
    );
  }
  run(fixture, "fixture");
  run(fixture, "set-preferences", 1920);
  run(fixture, "restore-preferences", 390);
  run(fixture, "diff", 390);
  const long = join(fixture, "Long draft");
  await mkdir(long);
  await writeFile(
    join(long, "Long.md"),
    Array.from(
      { length: 500 },
      (_, n) => "Paragraph " + n + " follows the tide.",
    ).join("\n\n"),
  );
  run(fixture, "scroll");
  const books = join(sandbox, "books"),
    book = join(books, "Book");
  await mkdir(join(book, "Part One"), { recursive: true });
  await writeFile(join(book, "Part One/Beta.md"), "Beta words here");
  await writeFile(join(book, "Part One/Alpha.md"), "Alpha one");
  await writeFile(join(book, "Gamma.md"), "Gamma");
  run(books, "outline");
  const meta = JSON.parse(
    await readFile(join(book, ".sonder/project.json"), "utf8"),
  );
  const id = (path) => meta.files[path];
  assert.deepEqual(meta.order[""], [id("Gamma.md"), id("Part One")]);
  assert.deepEqual(meta.order[id("Part One")], [
    id("Part One/Beta.md"),
    id("Part One/Alpha.md"),
  ]);
  assert.deepEqual(meta.outline[id("Gamma.md")], { status: "Done" });
  assert.deepEqual(meta.outline[id("Part One/Beta.md")], {
    synopsis: "The lighthouse goes dark",
    pov: "Mara",
  });
  await writeFile(join(book, "Part One/Aardvark.md"), "Added elsewhere");
  run(books, "outline-reopen", 390);
  run(books, "outline-tablet", 820);
  const goalLibrary = join(sandbox, "goals");
  await mkdir(join(goalLibrary, "Novel"), { recursive: true });
  await writeFile(join(goalLibrary, "Novel/Opening.md"), "One two three four");
  run(goalLibrary, "goals");
  assert.equal(
    await readFile(join(goalLibrary, "Novel/Opening.md"), "utf8"),
    "One two three four five six seven eight nine",
  );
  const novel = JSON.parse(
    await readFile(join(goalLibrary, "Novel/.sonder/project.json"), "utf8"),
  );
  assert.equal(novel.target.words, 20);
  assert.equal(novel.target.startWords, 4);
  run(goalLibrary, "goals-reopen", 390);
  const sprintLibrary = join(sandbox, "sprints");
  await mkdir(join(sprintLibrary, "Novel"), { recursive: true });
  await writeFile(join(sprintLibrary, "Novel/Opening.md"), "One two three");
  run(sprintLibrary, "sprint");
  run(sprintLibrary, "sprint-reopen", 390);
  run(sprintLibrary, "sprint-resume", 820);
  const sprintDir = join(sprintLibrary, "Novel/.sonder/sprints");
  const sprints = await Promise.all(
    (await readdir(sprintDir)).map(async (f) =>
      JSON.parse(await readFile(join(sprintDir, f), "utf8")),
    ),
  );
  assert.deepEqual(
    sprints.sort((a, b) => a.start - b.start).map((s) => s.net),
    [5, 2, 3],
  );
  assert.equal(
    await readFile(join(sprintLibrary, "Novel/Opening.md"), "utf8"),
    "One two three four five six seven eight nine ten eleven twelve thirteen fourteen",
  );
  const focusLibrary = join(sandbox, "focus");
  await mkdir(join(focusLibrary, "Novel"), { recursive: true });
  const paragraphs = Array.from(
    { length: 40 },
    (_, i) => "Paragraph " + i + " runs on for a while so the page can scroll.",
  );
  await writeFile(join(focusLibrary, "Novel/Long.md"), paragraphs.join("\n\n"));
  run(focusLibrary, "focus");
  run(focusLibrary, "focus-reopen", 390);
  const focused = (
    await readFile(join(focusLibrary, "Novel/Long.md"), "utf8")
  ).split("\n\n");
  assert.equal(focused.length, 40);
  assert.equal(focused[15], paragraphs[15] + " more again");
  assert.equal(focused[20], paragraphs[20].replace("Paragraph", "ParagYraph"));
  assert.equal(focused[10], paragraphs[10] + " phone");
  const exportLibrary = join(sandbox, "export");
  const exports = join(sandbox, "exports");
  await mkdir(join(exportLibrary, "Novel/.sonder"), { recursive: true });
  await mkdir(join(exportLibrary, "Novel/Part One"), { recursive: true });
  await mkdir(join(exportLibrary, "Novel/Part Two"), { recursive: true });
  await mkdir(exports);
  const uid = (n) => "00000000-0000-4000-8000-00000000000" + n;
  await writeFile(
    join(exportLibrary, "Novel/.sonder/project.json"),
    JSON.stringify({
      version: 1,
      id: uid(0),
      name: "Novel",
      files: {
        "Part One": uid(1),
        "Part One/Arrival.md": uid(2),
        "Part One/Storm.md": uid(3),
        "Part Two": uid(4),
        "Part Two/Harbour.md": uid(5),
      },
      // Storm comes before Arrival even though the file names sort the other way.
      order: { "": [uid(1), uid(4)], [uid(1)]: [uid(3), uid(2)] },
      outline: {
        [uid(2)]: { status: "Done" },
        [uid(3)]: { status: "Drafting" },
        [uid(5)]: { status: "Idea" },
      },
    }),
  );
  await writeFile(
    join(exportLibrary, "Novel/Part One/Storm.md"),
    'The wind *rose* over the **harbour**.\n\n“Inside,” he said. "Now."\n\n* * *\n\n- lamp\n- rope',
  );
  await writeFile(
    join(exportLibrary, "Novel/Part One/Arrival.md"),
    "# The Long Arrival\n\nShe came late & wet.",
  );
  await writeFile(join(exportLibrary, "Novel/Part Two/Harbour.md"), "Boats.");
  run(exportLibrary, "export", 1200, { SONDER_TEST_EXPORTS: exports });
  run(exportLibrary, "export-reopen", 390, { SONDER_TEST_EXPORTS: exports });
  assert.deepEqual((await readdir(exports)).sort(), [
    "Low Water.docx",
    "Low Water.epub",
    "Low Water.md",
    "Low Water.pdf",
    "Novel.md",
  ]);
  const docx = unzipSync(await readFile(join(exports, "Low Water.docx")));
  for (const [part, data] of Object.entries(docx))
    execFileSync("xmllint", ["--noout", "-"], { input: strFromU8(data) });
  const documentXml = strFromU8(docx["word/document.xml"]);
  const styled = (style) =>
    [
      ...documentXml.matchAll(
        new RegExp(`<w:pStyle w:val="${style}"/>.*?</w:pPr>(.*?)</w:p>`, "g"),
      ),
    ].map((m) =>
      [...m[1].matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((t) => t[1]).join(""),
    );
  assert.deepEqual(styled("ChapterLabel"), ["Chapter One", "Chapter Two"]);
  assert.deepEqual(styled("ChapterTitle"), ["Storm", "The Long Arrival"]);
  assert.match(
    documentXml,
    /<w:i\/><\/w:rPr><w:t xml:space="preserve">rose<\/w:t>/,
  );
  assert.match(strFromU8(docx["word/header1.xml"]), /Quinn \/ LOW WATER \/ /);
  // macOS's own Word reader opens it and finds the text in order.
  const plainText = execFileSync(
    "textutil",
    ["-convert", "txt", "-stdout", join(exports, "Low Water.docx")],
    {
      encoding: "utf8",
    },
  );
  assert.match(
    plainText,
    /^Mara Quinn\t\d+ words\nLow Water\nby Mara Quinn\nChapter One\nStorm\nThe wind rose over the harbour\.\n“Inside,” he said\. "Now\."\n#\n•\tlamp\n•\trope\nChapter Two\nThe Long Arrival\nShe came late & wet\.\nEND/,
  );
  const epub = unzipSync(await readFile(join(exports, "Low Water.epub")));
  assert.equal(strFromU8(epub.mimetype), "application/epub+zip");
  assert.deepEqual(
    [
      ...strFromU8(epub["OEBPS/nav.xhtml"]).matchAll(
        /<a href="[^"]+">([^<]+)<\/a>/g,
      ),
    ].map((m) => m[1]),
    ["Chapter One: Storm", "Chapter Two: The Long Arrival"],
  );
  assert.match(
    strFromU8(epub["OEBPS/chapter-002.xhtml"]),
    /She came late &amp; wet\./,
  );
  const pdf = await PDFDocument.load(
    await readFile(join(exports, "Low Water.pdf")),
  );
  assert.equal(pdf.getPageCount(), 3);
  assert.equal(pdf.getAuthor(), "Mara Quinn");
  const pdfText = execFileSync(
    "swift",
    ["tests/pdf-text.swift", join(exports, "Low Water.pdf")],
    { encoding: "utf8" },
  );
  assert.match(
    pdfText,
    /Chapter One\s+Storm[\s\S]*Chapter Two\s+The Long Arrival[\s\S]*END/,
  );
  const md = await readFile(join(exports, "Low Water.md"), "utf8");
  assert.deepEqual(
    [...md.matchAll(/^# (.+)$/gm)].map((m) => m[1]),
    ["Chapter One: Storm", "Chapter Two: The Long Arrival"],
  );
  assert.equal(
    await readFile(join(exports, "Novel.md"), "utf8"),
    '---\ntitle: "Novel"\nauthor: "Mara Quinn"\n---\n\n# Chapter One: Harbour\n\nBoats.\n',
  );
  const snapLibrary = join(sandbox, "snapshots");
  const snapProject = join(snapLibrary, "Novel");
  await mkdir(join(snapProject, ".sonder/notes"), { recursive: true });
  const shoreId = "00000000-0000-4000-8000-0000000000a1";
  await writeFile(
    join(snapProject, ".sonder/project.json"),
    JSON.stringify({
      version: 1,
      id: "00000000-0000-4000-8000-0000000000a0",
      name: "Novel",
      files: { "Shore.md": shoreId },
    }),
  );
  const earlier = "The harbour lights came on.\n\nGulls.";
  await writeFile(join(snapProject, "Shore.md"), earlier);
  await writeFile(
    join(snapProject, ".sonder/notes", shoreId + ".json"),
    JSON.stringify([
      {
        id: "note-a",
        from: 4,
        to: 18,
        quote: "harbour lights",
        before: "The ",
        after: " came on.\nGulls.",
        text: "Keep the lights",
        tag: "motif",
        detached: false,
      },
    ]),
  );
  const readNotes = async () =>
    JSON.parse(
      await readFile(
        join(snapProject, ".sonder/notes", shoreId + ".json"),
        "utf8",
      ),
    );
  const snapshotManifests = async () => {
    const dir = join(snapProject, ".sonder/snapshots");
    return Promise.all(
      (await readdir(dir)).map(async (f) => ({
        folder: f,
        ...JSON.parse(await readFile(join(dir, f, "snapshot.json"), "utf8")),
      })),
    );
  };
  run(snapLibrary, "snapshot");
  assert.equal(await readFile(join(snapProject, "Shore.md"), "utf8"), earlier);
  let notesNow = await readNotes();
  assert.equal(notesNow.length, 2);
  assert.equal(notesNow.find((n) => n.id === "note-a").detached, false);
  const cut = notesNow.find((n) => n.text === "Cut this?");
  assert.equal(
    cut.detached,
    true,
    "a note on text the old version lacks is detached",
  );
  assert.equal(cut.quote, "late addition", "and keeps its excerpt");
  let manifests = await snapshotManifests();
  assert.deepEqual(
    manifests.map((m) => m.name).sort(),
    [
      "Before restoring “Before the big rewrite”",
      "Before the big rewrite",
      "Draft one",
    ],
    "taking the same snapshot twice keeps one",
  );
  const named = manifests.find((m) => m.name === "Before the big rewrite");
  assert.equal(
    await readFile(
      join(snapProject, ".sonder/snapshots", named.folder, "Shore.md"),
      "utf8",
    ),
    earlier,
  );
  const backup = manifests.find((m) => m.automatic);
  assert.equal(
    await readFile(
      join(snapProject, ".sonder/snapshots", backup.folder, "Shore.md"),
      "utf8",
    ),
    earlier + " A late addition.",
  );
  assert.equal(manifests.find((m) => m.name === "Draft one").scope, "project");
  run(snapLibrary, "snapshot-reopen", 390);
  assert.equal(
    await readFile(join(snapProject, "Shore.md"), "utf8"),
    earlier + " A late addition.",
  );
  notesNow = await readNotes();
  assert.ok(
    notesNow.every((n) => !n.detached),
    "undoing the restore re-attaches the note",
  );
  manifests = await snapshotManifests();
  assert.equal(manifests.length, 4);
  assert.ok(
    manifests.some(
      (m) =>
        m.automatic && m.name.startsWith("Before restoring the copy saved "),
    ),
  );
  const activityDir = join(snapProject, ".sonder/activity");
  const events = (
    await Promise.all(
      (await readdir(activityDir)).map(async (f) =>
        JSON.parse(await readFile(join(activityDir, f), "utf8")),
      ),
    )
  ).flat();
  const restores = events.filter((e) => e.kind === "restore");
  assert.deepEqual(restores.map((e) => e.net).sort(), [-3, 3]);
  assert.ok(restores.every((e) => e.typed === 0 && e.typedWords === 0));
  // Find and replace across a project, then undo the batch after a relaunch.
  const replaceLibrary = join(sandbox, "replace");
  const replaceProject = join(replaceLibrary, "Novel");
  await mkdir(join(replaceProject, ".sonder/notes"), { recursive: true });
  const stormId = "00000000-0000-4000-8000-0000000000b1";
  const arrivalId = "00000000-0000-4000-8000-0000000000b2";
  await writeFile(
    join(replaceProject, ".sonder/project.json"),
    JSON.stringify({
      version: 1,
      id: "00000000-0000-4000-8000-0000000000b0",
      name: "Novel",
      files: { "Storm.md": stormId, "Arrival.md": arrivalId },
      order: { "": [stormId, arrivalId] },
    }),
  );
  const storm =
    "The **harbour** lights came on by the harbourside.\n\n- rope\n- harbour wall\n";
  const arrival = "Ann met anna at the Harbour.\n";
  await writeFile(join(replaceProject, "Storm.md"), storm);
  await writeFile(join(replaceProject, "Arrival.md"), arrival);
  const stormNotes = join(replaceProject, ".sonder/notes", stormId + ".json");
  await writeFile(
    stormNotes,
    JSON.stringify([
      {
        id: "note-r",
        from: 4,
        to: 18,
        quote: "harbour lights",
        before: "The ",
        after: " came on by the harbo",
        text: "Keep the lights",
        tag: "",
        detached: false,
      },
    ]),
  );
  const replaceManifests = async () => {
    const dir = join(replaceProject, ".sonder/snapshots");
    return Promise.all(
      (await readdir(dir)).map(async (f) => ({
        folder: f,
        ...JSON.parse(await readFile(join(dir, f, "snapshot.json"), "utf8")),
      })),
    );
  };
  const replaceEvents = async () =>
    (
      await Promise.all(
        (await readdir(join(replaceProject, ".sonder/activity"))).map(
          async (f) =>
            JSON.parse(
              await readFile(
                join(replaceProject, ".sonder/activity", f),
                "utf8",
              ),
            ),
        ),
      )
    ).flat();
  run(replaceLibrary, "replace");
  assert.equal(
    await readFile(join(replaceProject, "Storm.md"), "utf8"),
    "The **port** lights came on by the harbourside.\n\n- rope\n- port wall\n",
    "formatting and the rest of the file are kept",
  );
  assert.equal(
    await readFile(join(replaceProject, "Arrival.md"), "utf8"),
    arrival,
    "the match left out is unchanged",
  );
  let [lights] = JSON.parse(await readFile(stormNotes, "utf8"));
  assert.equal(lights.quote, "port lights");
  assert.equal(lights.detached, false);
  let replaceSnaps = await replaceManifests();
  assert.equal(replaceSnaps.length, 1);
  assert.deepEqual(replaceSnaps[0].replace, {
    find: "harbour",
    with: "port",
    count: 2,
  });
  assert.equal(replaceSnaps[0].scope, "chapter");
  assert.equal(
    await readFile(
      join(
        replaceProject,
        ".sonder/snapshots",
        replaceSnaps[0].folder,
        "Storm.md",
      ),
      "utf8",
    ),
    storm,
  );
  assert.deepEqual(
    [...new Set((await replaceEvents()).map((e) => e.kind))].sort(),
    ["find-replace", "import"],
    "opening a chapter that ends in a list records no typing",
  );
  let replaceKinds = (await replaceEvents()).filter(
    (e) => e.kind === "find-replace",
  );
  assert.equal(replaceKinds.length, 1);
  assert.equal(replaceKinds[0].net, 0);
  assert.equal(replaceKinds[0].typed + replaceKinds[0].typedWords, 0);
  run(replaceLibrary, "replace-reopen", 390);
  assert.equal(
    await readFile(join(replaceProject, "Storm.md"), "utf8"),
    storm,
    "undo puts the whole batch back",
  );
  [lights] = JSON.parse(await readFile(stormNotes, "utf8"));
  assert.equal(lights.quote, "harbour lights", "the note follows the undo");
  assert.equal(lights.detached, false);
  replaceSnaps = await replaceManifests();
  assert.equal(replaceSnaps.length, 2);
  assert.ok(replaceSnaps.find((m) => m.replace).replace.undone > 0);
  assert.ok(
    replaceSnaps.some(
      (m) =>
        m.automatic && m.name === "Before undoing the replacement of “harbour”",
    ),
  );
  replaceKinds = await replaceEvents();
  assert.equal(replaceKinds.filter((e) => e.kind === "find-replace").length, 1);
  assert.equal(replaceKinds.filter((e) => e.kind === "restore").length, 1);
  // Story bible: mentions, the entry page, a new entry, renaming with a preview, and POV.
  const bibleLibrary = join(sandbox, "bible");
  const bibleProject = join(bibleLibrary, "Novel");
  const bibleDir = join(bibleProject, "Story bible");
  await mkdir(join(bibleProject, ".sonder"), { recursive: true });
  await mkdir(bibleDir);
  const bibleStorm = "00000000-0000-4000-8000-0000000000c1";
  const bibleArrival = "00000000-0000-4000-8000-0000000000c2";
  await writeFile(
    join(bibleProject, ".sonder/project.json"),
    JSON.stringify({
      version: 1,
      id: "00000000-0000-4000-8000-0000000000c0",
      name: "Novel",
      files: { "Storm.md": bibleStorm, "Arrival.md": bibleArrival },
      order: { "": [bibleStorm, bibleArrival] },
    }),
  );
  await writeFile(
    join(bibleProject, "Storm.md"),
    "Ann Hale climbed to Gull Point.\n",
  );
  const bibleArrivalText = "Ann met anna at the Harbour below Gull Point.\n";
  await writeFile(join(bibleProject, "Arrival.md"), bibleArrivalText);
  const ann = (name) =>
    "---\nid: ent-ann\ntype: Character\nname: " +
    name +
    "\naliases: Ann\nsummary: The harbourmaster's daughter.\ncolour: grey\n---\n\nKeeps the lamp log.\n";
  const gullText =
    "---\nid: ent-gull\ntype: Place\nname: Gull Point\nsummary: Where the lighthouse stands.\n---\n";
  await writeFile(join(bibleDir, "Ann Hale.md"), ann("Ann Hale"));
  await writeFile(join(bibleDir, "Gull Point.md"), gullText);
  const bibleSnaps = async () => {
    const dir = join(bibleProject, ".sonder/snapshots");
    return Promise.all(
      (await readdir(dir)).map(async (f) =>
        JSON.parse(await readFile(join(dir, f, "snapshot.json"), "utf8")),
      ),
    );
  };
  run(bibleLibrary, "bible");
  const stormAfter =
    "Ann Marlow climbed to Gull Point. Later [Gull Point](sonder:entity/ent-gull) and @Nobody.";
  assert.equal(
    await readFile(join(bibleProject, "Storm.md"), "utf8"),
    stormAfter,
    "the mention is a Markdown link, the rename reached the chapter, unknown @text is plain",
  );
  assert.equal(
    await readFile(join(bibleProject, "Arrival.md"), "utf8"),
    bibleArrivalText,
  );
  assert.deepEqual((await readdir(bibleDir)).sort(), [
    "Ann Marlow.md",
    "Gull Point.md",
    "Mara Quill.md",
  ]);
  assert.equal(
    await readFile(join(bibleDir, "Ann Marlow.md"), "utf8"),
    ann("Ann Marlow"),
    "the id, other names, summary, unknown keys and notes are kept",
  );
  assert.match(
    await readFile(join(bibleDir, "Mara Quill.md"), "utf8"),
    /^---\nid: [0-9a-f-]{36}\ntype: Character\nname: Mara Quill\nsummary: Ann's rival\.\n---\n\nRuns the ferry\.\n$/,
  );
  const bibleMeta = JSON.parse(
    await readFile(join(bibleProject, ".sonder/project.json"), "utf8"),
  );
  assert.deepEqual(bibleMeta.outline[bibleStorm], {
    pov: "Ann Marlow",
    povId: "ent-ann",
  });
  let snaps = await bibleSnaps();
  assert.deepEqual(
    snaps.map((m) => m.replace),
    [{ find: "Ann Hale", with: "Ann Marlow", count: 1 }],
  );
  run(bibleLibrary, "bible-reopen", 390);
  assert.equal(
    await readFile(join(bibleProject, "Storm.md"), "utf8"),
    stormAfter,
    "undoing a rename puts the chapters back",
  );
  assert.equal(
    await readFile(join(bibleProject, "Arrival.md"), "utf8"),
    bibleArrivalText,
  );
  assert.equal(
    await readFile(join(bibleDir, "Gull Point.md"), "utf8"),
    gullText,
  );
  assert.deepEqual((await readdir(bibleDir)).sort(), [
    "Ann Marlow.md",
    "Gull Point.md",
    "Mara Quill.md",
  ]);
  snaps = await bibleSnaps();
  const gullRename = snaps.find((m) => m.replace?.find === "Gull Point");
  assert.equal(gullRename.replace.count, 3);
  assert.ok(gullRename.replace.undone > 0);
  assert.equal(snaps.length, 3);
  // Prose statistics: counted in a worker, filtered by project and chapter, never written into chapters.
  const proseLibrary = join(sandbox, "prose");
  const proseProject = join(proseLibrary, "Novel");
  await mkdir(join(proseProject, ".sonder"), { recursive: true });
  await mkdir(join(proseProject, "Story bible"));
  const proseStorm = [
    "Ann walked slowly to the harbour. The harbour lights came on.",
    "“We should go,” Ann said quietly. “Now!”",
    "He shrugged. “Fine.”",
    "Mr. Hale took a deep breath at the harbour and took a deep breath again.",
  ].join("\n\n");
  const proseArrival = Array(10).fill("The cat sat on the mat.").join(" ");
  await writeFile(join(proseProject, "Storm.md"), proseStorm);
  await writeFile(join(proseProject, "Arrival.md"), proseArrival);
  await writeFile(
    join(proseProject, "Story bible", "Ann.md"),
    "---\nid: ent-ann\ntype: Character\nname: Ann\n---\n",
  );
  const proseIds = [
    "00000000-0000-4000-8000-0000000000d1",
    "00000000-0000-4000-8000-0000000000d2",
  ];
  await writeFile(
    join(proseProject, ".sonder/project.json"),
    JSON.stringify({
      version: 1,
      id: "00000000-0000-4000-8000-0000000000d0",
      name: "Novel",
      files: { "Storm.md": proseIds[0], "Arrival.md": proseIds[1] },
      order: { "": proseIds },
    }),
  );
  run(proseLibrary, "prose");
  run(proseLibrary, "prose-reopen", 390);
  assert.equal(
    await readFile(join(proseProject, "Storm.md"), "utf8"),
    proseStorm,
  );
  assert.equal(
    await readFile(join(proseProject, "Arrival.md"), "utf8"),
    proseArrival,
    "prose statistics never change the manuscript",
  );
  // Idea inbox: captured into Ideas.md at the top of the library, then filed four ways.
  const ideasLibrary = join(sandbox, "ideas");
  const ideasProject = join(ideasLibrary, "Novel");
  await mkdir(join(ideasProject, ".sonder"), { recursive: true });
  await mkdir(join(ideasProject, "Story bible"));
  await writeFile(join(ideasProject, "Storm.md"), "It rained all night.");
  await writeFile(join(ideasProject, "Arrival.md"), "The ferry came in.");
  await writeFile(
    join(ideasProject, "Story bible", "Ann.md"),
    "---\nid: ent-ann\ntype: Character\nname: Ann\n---\n\nTall, grey eyes.\n",
  );
  const ideaIds = [
    "00000000-0000-4000-8000-0000000000e1",
    "00000000-0000-4000-8000-0000000000e2",
  ];
  await writeFile(
    join(ideasProject, ".sonder/project.json"),
    JSON.stringify({
      version: 1,
      id: "00000000-0000-4000-8000-0000000000e0",
      name: "Novel",
      files: { "Storm.md": ideaIds[0], "Arrival.md": ideaIds[1] },
      order: { "": ideaIds },
    }),
  );
  const started = Date.now();
  run(ideasLibrary, "ideas");
  const inboxAfter = await readFile(join(ideasLibrary, "Ideas.md"), "utf8");
  const kept = parseInbox(inboxAfter).ideas;
  assert.equal(kept.length, 1, "filed ideas leave Ideas.md");
  assert.deepEqual(
    { text: kept[0].text, tags: kept[0].tags },
    { text: "Rain on the slate roofs.", tags: ["weather"] },
  );
  assert.ok(inboxAfter.startsWith("# Ideas\n\n## "));
  assert.ok(inboxAfter.includes("<!-- sonder:idea " + kept[0].id + " "));
  const recent = (iso) => {
    const t = Date.parse(iso);
    return t >= started - 1000 && t <= Date.now();
  };
  assert.ok(recent(kept[0].at), "idea keeps the time it was written");
  // A new chapter, marked Idea in the outline with the time the idea was written.
  const lighthouse = "The lighthouse keeper never learned to swim.md";
  assert.equal(
    await readFile(join(ideasProject, lighthouse), "utf8"),
    "The lighthouse keeper never learned to swim.\n",
  );
  const ideasMeta = JSON.parse(
    await readFile(join(ideasProject, ".sonder/project.json"), "utf8"),
  );
  const lighthouseMeta = ideasMeta.outline[ideasMeta.files[lighthouse]];
  assert.equal(lighthouseMeta.status, "Idea");
  assert.ok(recent(lighthouseMeta.captured));
  assert.ok(
    Date.parse(lighthouseMeta.captured) < Date.parse(kept[0].at),
    "the chapter keeps its idea's earlier time, not the filing time",
  );
  // A note beside the book, headed with the time.
  const gulls = await readFile(join(ideasProject, "Notes/Gulls.md"), "utf8");
  assert.match(
    gulls,
    /^\*\d{1,2} [A-Z][a-z]+ \d{4}, \d\d:\d\d\*\n\nGulls follow the ferry out\.\n$/,
  );
  // The story bible entry gains a dated paragraph and keeps its front matter.
  const annEntry = await readFile(
    join(ideasProject, "Story bible/Ann.md"),
    "utf8",
  );
  assert.ok(
    annEntry.startsWith(
      "---\nid: ent-ann\ntype: Character\nname: Ann\n---\n\nTall, grey eyes.\n\n*",
    ),
  );
  assert.ok(
    annEntry.endsWith(" · Ann*\n\nAnn keeps a ledger of storms.\n"),
    annEntry,
  );
  // The chapter gains the idea at its end and a margin note with the time.
  assert.equal(
    await readFile(join(ideasProject, "Storm.md"), "utf8"),
    "It rained all night.\n\nA bell rings under the water.",
  );
  const ideaStormNotes = JSON.parse(
    await readFile(
      join(ideasProject, ".sonder/notes", ideaIds[0] + ".json"),
      "utf8",
    ),
  );
  const ideaNote = ideaStormNotes.find((n) => n.tag === "idea");
  assert.equal(ideaNote.quote, "A bell rings under the water.");
  assert.match(ideaNote.text, /^From an idea written .+, tagged harbour\.$/);
  assert.ok(ideaNote.id.startsWith("idea-"));
  assert.equal(ideaStormNotes.length, 1);
  assert.equal(
    await readFile(join(ideasProject, "Arrival.md"), "utf8"),
    "The ferry came in.",
  );
  run(ideasLibrary, "ideas-reopen", 390);
  // Delete then Undo puts the same idea back: same id, same time.
  assert.deepEqual(
    parseInbox(await readFile(join(ideasLibrary, "Ideas.md"), "utf8")).ideas,
    kept,
  );
  const materialLibrary = join(sandbox, "material");
  await mkdir(materialLibrary);
  run(materialLibrary, "material", 390);
} finally {
  if (copy) await rm(copy, { recursive: true, force: true });
  await rm(sandbox, { recursive: true, force: true });
}
