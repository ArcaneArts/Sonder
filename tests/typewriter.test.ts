import test from "node:test";
import assert from "node:assert/strict";
import {
  paragraphAt,
  paragraphs,
  typewriterShift,
  writes,
} from "../src/typewriter.ts";

const text = "First line\nstill first\n\nSecond\n \n\nThird";

test("blank lines separate paragraphs, including lines of spaces", () => {
  assert.deepEqual(
    paragraphs(text).map((p) => text.slice(p.from, p.to)),
    ["First line\nstill first", "Second", "Third"],
  );
  assert.deepEqual(paragraphs(""), [{ from: 0, to: 0 }]);
});

test("the caret belongs to the paragraph around it, or the next one inside a gap", () => {
  const at = (caret: number) => {
    const p = paragraphAt(text, caret);
    return text.slice(p.from, p.to);
  };
  assert.equal(at(0), "First line\nstill first");
  assert.equal(at(text.indexOf("still") + 3), "First line\nstill first");
  assert.equal(at(text.indexOf("Second")), "Second");
  assert.equal(at(text.indexOf("Second") + 7), "Third");
  assert.equal(at(text.length), "Third");
});

test("typewriter scrolling moves the caret line to the chosen height", () => {
  const view = { top: 0, height: 800 };
  // The line centre is 600; 45% of 800 is 360.
  assert.equal(typewriterShift({ top: 590, bottom: 610 }, view), 240);
  assert.equal(typewriterShift({ top: 100, bottom: 120 }, view), -250);
  // Within a few pixels the page stays still.
  assert.equal(typewriterShift({ top: 352, bottom: 370 }, view), 0);
  // A keyboard-shortened visible area on a phone, scrolled down by the system.
  assert.equal(
    typewriterShift({ top: 500, bottom: 520 }, { top: 120, height: 400 }, 0.4),
    230,
  );
});

test("only keys that change the text hide the chrome", () => {
  const key = (k: string, mods: Partial<KeyboardEvent> = {}) =>
    writes({ key: k, metaKey: false, ctrlKey: false, ...mods });
  assert.equal(key("a"), true);
  assert.equal(key(" "), true);
  assert.equal(key("Enter"), true);
  assert.equal(key("Backspace"), true);
  assert.equal(key("Escape"), false);
  assert.equal(key("ArrowDown"), false);
  assert.equal(key("Shift"), false);
  assert.equal(key("s", { metaKey: true }), false);
});
