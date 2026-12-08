import test from "node:test";
import assert from "node:assert/strict";
import {
  excerpt,
  findMatches,
  replaceChapter,
  replaceInMarkdown,
  scanChapter,
  shiftNotes,
  carryNotes,
} from "../src/replace.ts";
import { anchor } from "../src/anchors.ts";
import { batchEvent } from "../src/snapshots.ts";
import { notWritten } from "../src/activity.ts";
import { dailyValues } from "../src/goals.ts";

const text = "Ann met anna and ANN. Ann's hat sat on the Annex.";
const spans = (term: string, caseSensitive: boolean, wholeWord: boolean) =>
  findMatches(text, term, { caseSensitive, wholeWord }).map((m) =>
    text.slice(m.from, m.to),
  );

test("matches follow the case and whole-word options", () => {
  assert.deepEqual(spans("ann", false, false), [
    "Ann",
    "ann",
    "ANN",
    "Ann",
    "Ann",
  ]);
  // "anna" and "Annex" continue the word; the apostrophe in "Ann's" ends it.
  assert.deepEqual(spans("ann", false, true), ["Ann", "ANN", "Ann"]);
  assert.deepEqual(spans("Ann", true, false), ["Ann", "Ann", "Ann"]);
  assert.deepEqual(spans("Ann", true, true), ["Ann", "Ann"]);
  assert.deepEqual(spans("", false, false), []);
  // Regular-expression characters are literal.
  assert.deepEqual(
    findMatches("Wait... what? (yes)", "(yes)", {
      caseSensitive: false,
      wholeWord: false,
    }).length,
    1,
  );
  // Letters outside ASCII count as word characters.
  assert.equal(
    findMatches("Zoë and Zoëlle", "Zoë", {
      caseSensitive: true,
      wholeWord: true,
    }).length,
    1,
  );
});

test("an excerpt stays in its paragraph and marks where it was cut", () => {
  const plain = "First paragraph.\nThe harbour lights came on over the water.";
  const m = findMatches(plain, "harbour", {
    caseSensitive: false,
    wholeWord: true,
  })[0];
  assert.deepEqual(excerpt(plain, m, 3), {
    before: "…he ",
    match: "harbour",
    after: " li…",
  });
  assert.deepEqual(excerpt(plain, m), {
    before: "The ",
    match: "harbour",
    after: " lights came on over the water.",
  });
});

const source =
  "# Storm\n\nThe **harbour** lights came on.\n\n> A *harbour* town by the harbour.\n\n- rope\n- harbour wall\n";

test("replacing keeps formatting and leaves the rest of the Markdown untouched", () => {
  const all = { caseSensitive: false, wholeWord: true };
  const { matches } = scanChapter("c1", source, "harbour", all);
  assert.equal(matches.length, 4);
  const r = replaceChapter(source, [], "harbour", "port", all, [0, 1, 2, 3]);
  assert.equal(
    r.body,
    "# Storm\n\nThe **port** lights came on.\n\n> A *port* town by the port.\n\n- rope\n- port wall\n",
  );
  assert.equal(r.count, 4);
  // Excluded matches stay as they were.
  const some = replaceChapter(source, [], "harbour", "port", all, [0, 3]);
  assert.equal(
    some.body,
    "# Storm\n\nThe **port** lights came on.\n\n> A *harbour* town by the harbour.\n\n- rope\n- port wall\n",
  );
  assert.equal(some.count, 2);
  // An empty replacement deletes the match.
  assert.equal(
    replaceInMarkdown("Gulls, harbour, rope.\n", [
      { from: 7, to: 16, insert: "" },
    ]),
    "Gulls, rope.\n",
  );
});

test("a chapter the editor can't round-trip is replaced in its source", () => {
  const raw = "Title\n=====\n\nThe harbour <span>harbour</span>.\n";
  const { plain, matches } = scanChapter("c1", raw, "harbour", {
    caseSensitive: false,
    wholeWord: true,
  });
  assert.equal(plain, raw);
  assert.equal(matches.length, 2);
  const r = replaceChapter(
    raw,
    [],
    "harbour",
    "port",
    { caseSensitive: false, wholeWord: true },
    [0],
  );
  assert.equal(r.body, "Title\n=====\n\nThe port <span>harbour</span>.\n");
});

test("notes move with the replaced text", () => {
  const plain = "The harbour lights came on. Gulls over the harbour. Rope.";
  const around = anchor(plain, 4, 18, "Keep", ""); // "harbour lights"
  const exact = anchor(plain, 43, 50, "Name?", ""); // "harbour"
  const later = anchor(plain, 52, 56, "Rope", ""); // "Rope"
  const edits = [
    { from: 4, to: 11, insert: "port" },
    { from: 43, to: 50, insert: "port" },
  ];
  const after = "The port lights came on. Gulls over the port. Rope.";
  const [a, b, c] = shiftNotes([around, exact, later], after, edits);
  assert.equal(after.slice(a.from, a.to), "port lights");
  assert.equal(a.quote, "port lights");
  assert.equal(after.slice(b.from, b.to), "port");
  assert.equal(c.quote, "Rope");
  assert.equal(c.from, 46);
  assert.ok(!a.detached && !b.detached && !c.detached);
  // Deleting the whole passage detaches the note, which keeps its excerpt.
  const [gone] = shiftNotes(
    [exact],
    "The harbour lights came on. Gulls over the . Rope.",
    [{ from: 43, to: 50, insert: "" }],
  );
  assert.equal(gone.detached, true);
  assert.equal(gone.quote, "harbour");
});

test("a find and replace is recorded as its own kind of activity", async () => {
  const before = "The harbour lights.",
    after = "The port lights.";
  const a = await batchEvent("find-replace", "c1", "s1", before, after, 1);
  const b = await batchEvent("find-replace", "c1", "s1", before, after, 2);
  assert.equal(a.kind, "find-replace");
  assert.equal(a.id, b.id, "a retried batch records once");
  assert.notEqual(
    a.id,
    (await batchEvent("restore", "c1", "s1", before, after)).id,
  );
  assert.equal(a.net, 0);
  assert.equal(a.removed, 3);
  assert.equal(a.typed + a.typedWords, 0);
  assert.ok(notWritten("find-replace"));
  assert.equal(
    dailyValues(
      [
        { day: "d", net: 50, typedWords: 50, kind: "typing" },
        { day: "d", net: -20, typedWords: 0, kind: "find-replace" },
      ],
      "net",
    ).get("d"),
    50,
  );
});

test("restoring carries notes through the change and back", () => {
  const original = "The harbour lights came on. Gulls. A late addition.";
  const replaced = "The port lights came on. Gulls. A late addition.";
  const restored = "The harbour lights came on. Gulls.";
  const lights = anchor(replaced, 4, 15, "Keep", ""); // "port lights"
  const late = anchor(replaced, 34, 47, "Cut?", ""); // "late addition"
  // Undoing a replacement brings the old word back under the note.
  const [a, b] = carryNotes([lights, late], replaced, original);
  assert.equal(a.quote, "harbour lights");
  assert.equal(original.slice(a.from, a.to), "harbour lights");
  assert.equal(b.quote, "late addition");
  // A restore that drops a passage detaches its note, which keeps the excerpt.
  const [c, d] = carryNotes([a, b], original, restored);
  assert.equal(c.quote, "harbour lights");
  assert.equal(d.detached, true);
  assert.equal(d.quote, "late addition");
  // When the passage comes back, the detached note is attached again.
  const [, e] = carryNotes([c, d], restored, original);
  assert.equal(e.detached, false);
  assert.equal(original.slice(e.from, e.to), "late addition");
});
