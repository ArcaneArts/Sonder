import test from "node:test";
import assert from "node:assert/strict";
import {
  addCounts,
  countChapter,
  isAdverb,
  quotesIn,
  sentencesIn,
  summarize,
  syllables,
} from "../src/prose.ts";
import { readChapter } from "../src/manuscript.ts";

const ann = { id: "ann", name: "Ann", aliases: [] };
const fixture = [
  "Ann walked slowly to the harbour. The harbour lights came on.",
  "“We should go,” Ann said quietly. “Now!”",
  "He shrugged. “Fine.”",
  "Mr. Hale took a deep breath at the harbour and took a deep breath again.",
].join("\n");

test("counts a passage by the stated rules (hand-counted)", () => {
  const s = summarize(
    countChapter({ id: "c", text: fixture, links: [], characters: [ann] }),
  );
  // 11 + 7 + 3 + 15 words; sentences of 6, 5, 6, 1, 2, 1 and 15 words.
  assert.equal(s.words, 36);
  assert.equal(s.sentences, 7);
  assert.equal(s.average, 5);
  assert.deepEqual(s.middle, [1, 6]);
  assert.equal(s.shortest, 1);
  assert.equal(s.longest, 15);
  assert.deepEqual(
    s.histogram.map((b) => b.count),
    [4, 2, 1, 0, 0, 0],
  );
  // “We should go”, “Now” and “Fine”: 5 of 36 words.
  assert.equal(s.dialogueWords, 5);
  assert.equal(s.dialogue, 14);
  assert.equal(s.adverbs, 2);
  assert.equal(s.adverbRate, 56);
  assert.deepEqual(s.topAdverbs, [
    ["quietly", 1],
    ["slowly", 1],
  ]);
  assert.deepEqual(s.vocabulary, [["harbour", 3]]);
  // "deep breath" and "took a deep" only appear inside "took a deep breath".
  assert.deepEqual(s.phrases, [["took a deep breath", 2]]);
  // Ann is named in the second paragraph; "He shrugged" can't be credited.
  assert.deepEqual(s.speakers, [{ id: "ann", name: "Ann", words: 4 }]);
  assert.equal(s.credited, 80);
  assert.equal(s.readability, undefined, "too little text to score");
});

test("sentences end at stops, not inside dialogue tags or after Mr. or initials", () => {
  const cut = (line: string) =>
    sentencesIn(line).map((s) => line.slice(s.from, s.to).trim());
  assert.deepEqual(cut("“Wait!” she said. Then she ran."), [
    "“Wait!” she said.",
    "Then she ran.",
  ]);
  assert.deepEqual(cut("J. R. Tolkien met Dr. Watson… Odd"), [
    "J. R. Tolkien met Dr. Watson…",
    "Odd",
  ]);
  assert.deepEqual(cut("No stop at the end"), ["No stop at the end"]);
});

test("dialogue is text in double quotes; an open quote closes at the paragraph end", () => {
  const spans = (line: string) =>
    quotesIn(line).map((q) => line.slice(q.from, q.to));
  assert.deepEqual(spans('He said "go" and “stay” then ‘not this’.'), [
    '"go"',
    "“stay”",
  ]);
  assert.deepEqual(spans("“This runs on"), ["“This runs on"]);
});

test("-ly words, less common non-adverbs", () => {
  assert.ok(isAdverb("Quickly"));
  assert.ok(!isAdverb("only"));
  assert.ok(!isAdverb("family"));
  assert.ok(!isAdverb("fly"));
});

test("syllables by spelling", () => {
  for (const [w, n] of [
    ["cat", 1],
    ["table", 2],
    ["makes", 1],
    ["jumped", 1],
    ["wanted", 2],
    ["time", 1],
    ["beautiful", 3],
    ["yellow", 2],
  ] as const)
    assert.equal(syllables(w), n, w);
});

test("readability from sentence length and syllables, rounded", () => {
  const text = Array(10).fill("The cat sat on the mat.").join(" ");
  const s = summarize(
    countChapter({ id: "c", text, links: [], characters: [] }),
  );
  // 6 words a sentence, 1 syllable a word: ease 116.1 (shown as 115), grade -1.45 (shown as 0).
  assert.deepEqual(s.readability, { grade: 0, ease: 115, band: "very easy" });
});

test("a linked mention credits dialogue, and counts add across chapters", () => {
  const chapter = readChapter(
    "[Annie](sonder:entity/ann) smiled. “Hello there.”\n\n“Who?” asked Bo.\n",
  );
  const a = countChapter({ id: "a", ...chapter, characters: [ann] });
  assert.deepEqual(a.speakers, { ann: { name: "Ann", words: 2 } });
  const b = countChapter({
    id: "b",
    text: "Ann nodded. “Yes.”",
    links: [],
    characters: [ann],
  });
  const both = summarize(addCounts(a, b));
  assert.equal(both.words, 7 + 3);
  assert.deepEqual(both.speakers, [{ id: "ann", name: "Ann", words: 3 }]);
  // “Hello there” and “Yes” are credited; “Who?” names no character from the bible.
  assert.equal(both.dialogueWords, 4);
  assert.equal(both.credited, 75);
});
