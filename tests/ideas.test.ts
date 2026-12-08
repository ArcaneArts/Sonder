import test from "node:test";
import assert from "node:assert/strict";
import {
  addIdea,
  appendDated,
  appendToChapter,
  holds,
  ideaSpan,
  ideaTitle,
  marginNote,
  newestFirst,
  noteFromIdea,
  parseInbox,
  parseTags,
  removeIdea,
  serializeInbox,
  when,
  type Idea,
} from "../src/ideas.ts";
import { readingOrder } from "../src/chapters.ts";

// Built from local time so the expected headings hold in any time zone.
const at = (h: number, m: number) => new Date(2026, 11, 8, h, m).toISOString();
const harbour: Idea = {
  id: "a1",
  at: at(8, 5),
  tags: ["harbour", "Ann"],
  text: "The lighthouse keeper never learned to swim.\n\nShe hides it from Ann.",
};
const storm: Idea = {
  id: "b2",
  at: at(21, 40),
  tags: [],
  text: "A storm in chapter 3.",
};

test("ideas are Markdown sections with the time in the heading and an id comment", () => {
  const file = addIdea(addIdea("", harbour), storm);
  assert.equal(
    file,
    [
      "# Ideas",
      "",
      "## 8 December 2026, 08:05",
      "<!-- sonder:idea a1 " + harbour.at + " -->",
      "Tags: harbour, Ann",
      "",
      "The lighthouse keeper never learned to swim.",
      "",
      "She hides it from Ann.",
      "",
      "## 8 December 2026, 21:40",
      "<!-- sonder:idea b2 " + storm.at + " -->",
      "",
      "A storm in chapter 3.",
      "",
    ].join("\n"),
  );
  assert.deepEqual(parseInbox(file).ideas, [harbour, storm]);
  assert.equal(serializeInbox(parseInbox(file)), file, "round trip");
});

test("saving the same idea again changes nothing, and removing it keeps the rest", () => {
  const once = addIdea("", harbour);
  assert.equal(addIdea(once, harbour), once);
  const both = addIdea(once, storm);
  assert.deepEqual(parseInbox(removeIdea(both, "a1")).ideas, [storm]);
  assert.equal(removeIdea(both, "missing"), both);
});

test("text written above the ideas, and a body line that looks like tags, survive", () => {
  const file =
    "# My ideas\n\nThings to try.\n\n" +
    addIdea("", { ...storm, text: "Tags: not really tags\n## Not a heading" })
      .split("\n")
      .slice(2)
      .join("\n");
  const inbox = parseInbox(file);
  assert.equal(inbox.head, "# My ideas\n\nThings to try.");
  assert.deepEqual(inbox.ideas[0].tags, []);
  assert.equal(inbox.ideas[0].text, "Tags: not really tags\n## Not a heading");
  assert.equal(serializeInbox(inbox), file);
});

test("tags split on commas, lose a leading #, and skip repeats", () => {
  assert.deepEqual(parseTags(" #plot, Ann,ann , ,##rain"), [
    "plot",
    "Ann",
    "rain",
  ]);
});

test("newest first, and a title from the first line", () => {
  assert.deepEqual(
    newestFirst([harbour, storm]).map((i) => i.id),
    ["b2", "a1"],
  );
  assert.equal(
    ideaTitle(harbour.text),
    "The lighthouse keeper never learned to swim",
  );
  assert.equal(
    ideaTitle(
      "What if the whole village had agreed to forget the night of the fire",
    ),
    "What if the whole village had agreed to forget",
  );
  assert.equal(ideaTitle("a/b: c"), "a-b- c");
});

test("filed text keeps the time the idea was written", () => {
  assert.equal(
    noteFromIdea(harbour),
    "*8 December 2026, 08:05 · harbour, Ann*\n\n" + harbour.text + "\n",
  );
  assert.equal(
    appendDated("Tall, grey eyes.\n\n", storm),
    "Tall, grey eyes.\n\n*8 December 2026, 21:40*\n\nA storm in chapter 3.\n",
  );
  assert.equal(
    marginNote(harbour),
    "From an idea written 8 December 2026, 08:05, tagged harbour, Ann.",
  );
  assert.equal(when("not a date"), "not a date");
});

test("adding to a chapter puts the idea last, finds it for the margin note, and knows it's there", () => {
  const body = appendToChapter("It rained.\n", storm);
  assert.equal(body, "It rained.\n\nA storm in chapter 3.");
  assert.deepEqual(ideaSpan(body, storm), { from: 11, to: 32 });
  assert.ok(holds(body, storm));
  assert.ok(!holds("It rained.", storm));
  assert.equal(appendToChapter("", storm), "A storm in chapter 3.");
});

test("notes are outside the book, like the story bible", () => {
  const items = [
    { path: "One.md", folder: false, id: "1" },
    { path: "Notes", folder: true, id: "n" },
    { path: "Notes/Lighthouse.md", folder: false, id: "2" },
    { path: "Story bible/Ann.md", folder: false, id: "3" },
  ];
  assert.deepEqual(
    readingOrder(items).map((i) => i.id),
    ["1"],
  );
});
