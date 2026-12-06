import test from "node:test";
import assert from "node:assert/strict";
import {
  WritingSession,
  characters,
  totals,
  uniqueEvents,
  type Activity,
  outsideEdit,
  snapshot,
} from "../src/activity.ts";
import { anchor, recover, remap } from "../src/anchors.ts";

test("two weeks of edits survive serialization, replay, idle time and revision", () => {
  const sunday = new Date(2026, 11, 6, 12).getTime(),
    monday = new Date(2026, 11, 7, 12).getTime();
  const a = new WritingSession("");
  const b = new WritingSession("Sea");
  const events = [
    a.record("a", "", "Sea", "typing", sunday),
    a.record("a", "Sea", "Sea 🌊", "typing", sunday + 10000),
    a.record("a", "Sea 🌊", "Sea 🌊\nSalt wind", "paste", sunday + 80000),
    b.record("b", "Sea", "Sky", "replace", monday, 0, { from: 0, to: 3 }),
    b.record("b", "Sky", "Sea", "undo", monday + 5000, 0, { from: 0, to: 3 }),
    b.record("b", "Sea", "Sky", "redo", monday + 10000, 0, { from: 0, to: 3 }),
  ].filter((a): a is Activity => !!a);
  const replay = uniqueEvents([
    ...events,
    ...JSON.parse(JSON.stringify(events)),
  ]);
  const sum = totals(replay);
  assert.equal(replay.length, 6);
  assert.equal(sum.typed, 8);
  assert.equal(sum.active, 20000);
  assert.equal(sum.added, 24);
  assert.equal(sum.removed, 9);
  assert.equal(sum.revised, 3);
  assert.equal(sum.words, 4);
  assert.equal(sum.net, 3);
  assert.equal(sum.typedWords, 2);
  assert.equal(sum.paragraphs, 2);
  assert.equal(sum.cpm, 24);
  assert.equal(sum.wpm, 6);
  assert.equal(sum.churn, 1 / 3);
  assert.equal(events[0].week, "2026-11-30");
  assert.equal(events[3].week, "2026-12-07");
  assert.equal(totals(events.filter((e) => e.doc === "a")).typed, 5);
  assert.equal(totals([events[0]]).cpm, 0);
});
test("count a committed grapheme and same-text replacement", () => {
  const s = new WritingSession("");
  const value = "👩🏽‍💻";
  assert.equal(characters(value), 1);
  assert.equal(s.record("a", "", value, "typing")?.typed, 1);
  assert.equal(
    s.record("a", value, value, "replace", Date.now(), 0, {
      from: 0,
      to: value.length,
    })?.typed,
    1,
  );
  assert.equal(s.record("a", value, "", "delete")?.removed, 1);
});
test("notes track repeated text, edits within the passage and deletion", () => {
  const text = "Rain. Blue rain. Rain.";
  const n = anchor(text, 6, 15, "check", "sky");
  const [shift] = remap([n], text, "In " + text);
  assert.equal(shift.from, 9);
  const edited = "Rain. Bluish rain. Rain.";
  const [inside] = remap([n], text, edited);
  assert.equal(inside.quote, "Bluish rain");
  assert.equal(inside.from, 6);
  const [orphan] = remap([n], text, "Rain. . Rain.");
  assert.equal(orphan.detached, true);
  assert.equal(orphan.quote, "Blue rain");
  const duplicate = anchor("East rain. West rain.", 16, 20, "", "");
  assert.equal(recover(duplicate, "Old East rain. West rain.").from, 20);
  assert.equal(
    recover({ ...duplicate, before: "", after: "" }, "rain. rain.").detached,
    true,
  );
});
test("import and external changes record net words without attributing typing", async () => {
  const first = await snapshot("Blue sea", "Blue sea", "first"),
    next = await snapshot("Blue quiet sea", "Blue quiet sea", "next");
  const imported = outsideEdit("a", undefined, first),
    external = outsideEdit("a", first, next);
  assert.equal(imported?.kind, "import");
  assert.equal(imported?.net, 2);
  assert.equal(external?.net, 1);
  assert.equal(external?.typed, 0);
  assert.equal(outsideEdit("a", next, next), null);
});
