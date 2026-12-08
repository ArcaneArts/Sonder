import test from "node:test";
import assert from "node:assert/strict";
import {
  appearances,
  entityFromHref,
  entityHref,
  entityPath,
  mentionQuery,
  mentions,
  parseEntity,
  serializeEntity,
  suggest,
} from "../src/bible.ts";
import { readChapter } from "../src/manuscript.ts";
import { readingOrder } from "../src/chapters.ts";

const file = `---
id: e-ann
type: Character
name: Ann Hale
aliases: Ann, Annie
summary: "The harbourmaster's daughter: quiet."
colour: green
---

Grew up on the north quay.
`;

test("an entry reads from front matter and writes back the same way", () => {
  const e = parseEntity(file, "Story bible/Ann Hale.md", "item-id");
  assert.equal(e.id, "e-ann");
  assert.equal(e.kind, "Character");
  assert.equal(e.name, "Ann Hale");
  assert.deepEqual(e.aliases, ["Ann", "Annie"]);
  assert.equal(e.summary, "The harbourmaster's daughter: quiet.");
  assert.equal(e.body, "Grew up on the north quay.\n");
  assert.deepEqual(e.extra, ["colour: green"]);
  assert.equal(serializeEntity(e), file);
  // A file made outside Sonder, with no front matter, still works.
  const bare = parseEntity("Just notes.", "Story bible/The Lamp.md", "item-7");
  assert.equal(bare.id, "item-7");
  assert.equal(bare.name, "The Lamp");
  assert.equal(bare.kind, "Other");
  assert.equal(bare.body, "Just notes.");
  const again = parseEntity(serializeEntity(bare), bare.path, "other");
  assert.equal(again.id, "item-7", "the id is written once Sonder saves it");
});

test("mention links carry the entry id", () => {
  assert.equal(entityHref("e-ann"), "sonder:entity/e-ann");
  assert.equal(entityFromHref("sonder:entity/e-ann"), "e-ann");
  assert.equal(entityFromHref("https://example.com"), undefined);
});

test("mentions count links and names once each", () => {
  const ann = { id: "e-ann", name: "Ann Hale", aliases: ["Ann"] };
  const chapter = readChapter(
    "[Ann](sonder:entity/e-ann) met Ann Hale at the quay. ANN waved. Anna didn't. [Ann Hale](sonder:entity/e-ann) left.\n",
  );
  // The linked "Ann", "Ann Hale" (also containing the alias "Ann"), and the linked "Ann Hale".
  // "ANN" has other capitals and "Anna" is another word.
  assert.equal(mentions(chapter.text, chapter.links, ann), 3);
  const other = readChapter("[Ann](sonder:entity/someone-else) slept.");
  assert.equal(
    mentions(other.text, other.links, ann),
    1,
    "the name still counts",
  );
  assert.equal(
    mentions(other.text, other.links, {
      id: "e-ann",
      name: "Bea",
      aliases: [],
    }),
    0,
    "a link to another entry doesn't",
  );
  // A chapter shown as source finds its links in the Markdown.
  const raw = readChapter(
    "Title\n=====\n\n[Bea](sonder:entity/e-bea) <b>x</b>",
  );
  assert.deepEqual(
    raw.links.map((l) => l.href),
    ["sonder:entity/e-bea"],
  );
});

test("appearances follow reading order", () => {
  const ann = { id: "e-ann", name: "Ann", aliases: [] };
  const rows = [
    { id: "c1", ...readChapter("Gulls.") },
    { id: "c2", ...readChapter("Ann rowed. Ann sang.") },
    { id: "c3", ...readChapter("Rain.") },
    { id: "c4", ...readChapter("[She](sonder:entity/e-ann) left.") },
  ];
  assert.deepEqual(appearances(rows, ann), {
    chapters: [
      { id: "c2", count: 2 },
      { id: "c4", count: 1 },
    ],
    total: 3,
    first: "c2",
    last: "c4",
  });
  assert.deepEqual(appearances(rows.slice(0, 1), ann), {
    chapters: [],
    total: 0,
    first: undefined,
    last: undefined,
  });
});

test("@ suggestions and queries", () => {
  const e = (name: string, aliases: string[] = []) =>
    parseEntity(
      serializeEntity({ ...parseEntity("", "x.md", name), name, aliases }),
      "x.md",
      name,
    );
  const list = [
    e("Ann Hale", ["Annie"]),
    e("Bea Moss"),
    e("Harbour", ["Port"]),
    e("Joanna"),
  ];
  assert.deepEqual(
    suggest(list, "an").map((x) => x.name),
    ["Ann Hale", "Joanna"],
  );
  assert.deepEqual(
    suggest(list, "moss").map((x) => x.name),
    ["Bea Moss"],
  );
  assert.deepEqual(
    suggest(list, "por").map((x) => x.name),
    ["Harbour"],
  );
  assert.deepEqual(suggest(list, "").length, 4);
  assert.equal(mentionQuery("Then @An"), "An");
  assert.equal(mentionQuery("@"), "");
  assert.equal(
    mentionQuery("mail me@home"),
    undefined,
    "an email isn't a mention",
  );
  assert.equal(mentionQuery("Then @Ann walked"), undefined);
});

test("new entries get a free file name and aren't chapters", () => {
  const taken = new Set(["story bible/ann.md"]);
  assert.equal(entityPath("Ann", taken), "Story bible/Ann 2.md");
  assert.equal(entityPath("A/B: C", new Set()), "Story bible/A-B- C.md");
  const items = [
    { id: "1", path: "Storm.md", folder: false },
    { id: "2", path: "Story bible", folder: true },
    { id: "3", path: "Story bible/Ann.md", folder: false },
  ];
  assert.deepEqual(
    readingOrder(items).map((i) => i.id),
    ["1"],
  );
});
