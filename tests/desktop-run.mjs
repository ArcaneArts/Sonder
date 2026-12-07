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
const sandbox = await mkdtemp(join(tmpdir(), "sonder-journey-"));
let copy;
function run(library, phase, width = 1200) {
  execFileSync("src-tauri/target/debug/examples/desktop_journey", [], {
    timeout: 90000,
    stdio: "inherit",
    env: {
      ...process.env,
      SONDER_TEST_LIBRARY: library,
      SONDER_TEST_PHASE: phase,
      SONDER_TEST_WIDTH: String(width),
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
  const materialLibrary = join(sandbox, "material");
  await mkdir(materialLibrary);
  run(materialLibrary, "material", 390);
} finally {
  if (copy) await rm(copy, { recursive: true, force: true });
  await rm(sandbox, { recursive: true, force: true });
}
