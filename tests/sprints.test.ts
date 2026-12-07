import test from "node:test";
import assert from "node:assert/strict";
import {
  average,
  finishedAt,
  pause,
  remaining,
  resume,
  start,
  summarize,
  wpm,
} from "../src/sprints.ts";

const min = 60000;
const row = (
  id: string,
  time: number,
  kind: string,
  net: number,
  typed = 0,
  typedWords = 0,
  active = 0,
) => ({ id, time, kind, net, typed, typedWords, active });

test("pausing stops the clock and resuming continues from where it stopped", () => {
  let s = start(15, 0);
  assert.equal(remaining(s, 5 * min), 10 * min);
  s = pause(s, 5 * min);
  assert.equal(remaining(s, 30 * min), 10 * min);
  s = resume(s, 30 * min);
  assert.equal(remaining(s, 34 * min), 6 * min);
  assert.equal(finishedAt(s, 34 * min), undefined);
  assert.equal(finishedAt(s, 99 * min), 40 * min);
});

test("a sprint that ends while the app is closed finishes at its planned moment", () => {
  const s = start(25, 1000);
  assert.equal(finishedAt(s, 1000 + 3 * 60 * min), 1000 + 25 * min);
  // Pausing after the end does not extend the worked time.
  const late = pause(s, 1000 + 60 * min);
  assert.equal(late.segments[0].to, 1000 + 25 * min);
});

test("only writing inside running time counts, once per event", () => {
  let s = start(15, 0);
  s = pause(s, 5 * min);
  s = resume(s, 20 * min);
  const rows = [
    row("before", -1, "typing", 50, 250, 50, 1000),
    row("a", 1 * min, "typing", 10, 52, 10, 20000),
    row("b", 2 * min, "paste", 30, 0, 0, 0),
    row("b", 2 * min, "paste", 30, 0, 0, 0), // reloaded from disk and still live
    row("paused", 10 * min, "typing", 99, 400, 99, 9000),
    row("import", 21 * min, "import", 500),
    row("c", 22 * min, "delete", -4, 0, 0, 10000),
    row("d", 25 * min, "typing", 5, 26, 5, 30000),
    row("after", 31 * min, "typing", 7, 30, 7, 1000),
  ];
  const r = summarize(s, rows, finishedAt(s, 99 * min)!);
  assert.equal(r.end, 30 * min);
  assert.equal(r.worked, 15 * min);
  assert.equal(r.net, 41);
  assert.equal(r.typed, 78);
  assert.equal(r.typedWords, 15);
  assert.equal(r.active, 60000);
  assert.equal(wpm(r), 15);
});

test("averages exclude the sprint being compared", () => {
  const base = { start: 0, end: 0, planned: 0, worked: 0, typed: 0 };
  const records = [
    { ...base, id: "a", net: 100, typedWords: 100, active: 5 * min },
    { ...base, id: "b", net: 300, typedWords: 300, active: 10 * min },
    { ...base, id: "c", net: 0, typedWords: 0, active: 0 },
  ];
  assert.deepEqual(average(records, "c"), { count: 2, net: 200, wpm: 25 });
  assert.equal(average([records[2]], "c"), undefined);
});
