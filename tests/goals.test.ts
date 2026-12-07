import test from "node:test";
import assert from "node:assert/strict";
import {
  addDays,
  daysBetween,
  goalOn,
  pace,
  setGoal,
  streaks,
  wordsByDay,
  type GoalEntry,
} from "../src/goals.ts";

const row = (day: string, net: number, typedWords = net) => ({
  day,
  net,
  typedWords,
});

test("calendar math crosses months and daylight-saving changes", () => {
  assert.equal(addDays("2026-02-28", 1), "2026-03-01");
  assert.equal(addDays("2026-03-08", 1), "2026-03-09");
  assert.equal(daysBetween("2026-03-07", "2026-03-10"), 3);
  assert.equal(daysBetween("2026-12-31", "2027-01-01"), 1);
});

test("a goal applies from the day it is set and same-day changes replace each other", () => {
  let h: GoalEntry[] = [];
  h = setGoal(h, { since: "2026-12-01", words: 300, metric: "net", rest: 1 });
  h = setGoal(h, { since: "2026-12-05", words: 500, metric: "typed", rest: 0 });
  h = setGoal(h, { since: "2026-12-05", words: 400, metric: "typed", rest: 0 });
  assert.equal(h.length, 2);
  assert.equal(goalOn(h, "2026-11-30"), undefined);
  assert.equal(goalOn(h, "2026-12-04")?.words, 300);
  assert.equal(goalOn(h, "2026-12-09")?.words, 400);
  h = setGoal(h, { since: "2026-12-10", words: 0, metric: "net", rest: 0 });
  assert.equal(goalOn(h, "2026-12-11"), undefined);
});

// Week of Mon 2026-11-30 to Sun 2026-12-06, then Mon 2026-12-07.
test("one rest day per week keeps the streak; a second miss in the same week resets it", () => {
  const h: GoalEntry[] = [
    { since: "2026-11-30", words: 100, metric: "net", rest: 1 },
  ];
  const rows = [
    row("2026-11-30", 120), // met 1
    row("2026-12-01", 40), // rest
    row("2026-12-02", 100), // met 2
    row("2026-12-03", 150), // met 3
    // 12-04 missed: second miss this week resets
    row("2026-12-05", 90),
    row("2026-12-05", 20), // two rows sum to 110: met 1
    row("2026-12-06", 300), // met 2
    // 12-07 Monday: new week, rest available
    row("2026-12-08", 100), // met 3
    row("2026-12-09", 30), // today, still open
  ];
  const s = streaks(h, rows, "2026-12-09");
  assert.deepEqual(
    s.results.map((r) => r.state),
    [
      "met",
      "rest",
      "met",
      "met",
      "missed",
      "met",
      "met",
      "rest",
      "met",
      "open",
    ],
  );
  assert.equal(s.current, 3);
  assert.equal(s.longest, 3);
  assert.equal(
    streaks(h, [...rows, row("2026-12-09", 80)], "2026-12-09").current,
    4,
  );
});

test("the metric decides which words count: paste adds net words but not typed words", () => {
  const net: GoalEntry[] = [
    { since: "2026-12-01", words: 50, metric: "net", rest: 0 },
  ];
  const typed: GoalEntry[] = [{ ...net[0], metric: "typed" }];
  const rows = [row("2026-12-01", 60, 10)];
  assert.equal(streaks(net, rows, "2026-12-01").current, 1);
  assert.equal(streaks(typed, rows, "2026-12-01").current, 0);
});

test("days before any goal and days with the goal off are not counted", () => {
  const h: GoalEntry[] = [
    { since: "2026-12-01", words: 10, metric: "net", rest: 0 },
    { since: "2026-12-03", words: 0, metric: "net", rest: 0 },
    { since: "2026-12-04", words: 10, metric: "net", rest: 0 },
  ];
  const rows = ["11-30", "12-01", "12-02", "12-03", "12-04"].map((d) =>
    row("2026-" + d, 20),
  );
  const s = streaks(h, rows, "2026-12-04");
  assert.deepEqual(
    s.results.map((r) => r.state),
    ["met", "met", "none", "met"],
  );
  assert.equal(s.current, 1);
  assert.equal(s.longest, 2);
});

test("pace divides remaining words over days left including today and the deadline", () => {
  const t = {
    words: 10000,
    deadline: "2026-12-10",
    since: "2026-12-01",
    startWords: 0,
  };
  assert.deepEqual(pace(t, 6000, "2026-12-07"), {
    remaining: 4000,
    fraction: 0.6,
    daysLeft: 4,
    perDay: 1000,
  });
  assert.equal(pace(t, 6001, "2026-12-07").perDay, 1000);
  assert.equal(pace(t, 6000, "2026-12-11").overdue, true);
  assert.equal(pace(t, 12000, "2026-12-07").perDay, 0);
  assert.deepEqual(pace({ ...t, deadline: undefined }, 2500, "2026-12-07"), {
    remaining: 7500,
    fraction: 0.25,
  });
});

test("words by day rebuild backward from the real count", () => {
  const rows = [
    row("2026-12-05", 100),
    row("2026-12-07", -20),
    row("2026-12-07", 50),
  ];
  assert.deepEqual(wordsByDay(rows, 1000, "2026-12-04", "2026-12-07"), [
    ["2026-12-04", 870],
    ["2026-12-05", 970],
    ["2026-12-06", 970],
    ["2026-12-07", 1000],
  ]);
});

test("imports of existing text count toward the word history but not the daily goal", () => {
  const h: GoalEntry[] = [
    { since: "2026-12-01", words: 10, metric: "net", rest: 0 },
  ];
  const rows = [
    { day: "2026-12-01", net: 500, typedWords: 0, kind: "import" },
    { day: "2026-12-01", net: 4, typedWords: 4, kind: "typing" },
  ];
  assert.equal(streaks(h, rows, "2026-12-01").results[0].value, 4);
  assert.deepEqual(wordsByDay(rows, 504, "2026-11-30", "2026-12-01"), [
    ["2026-11-30", 0],
    ["2026-12-01", 504],
  ]);
});
