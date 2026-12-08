import { z } from "zod";
import { dayKey, weekKey } from "./activity.ts";

/*
 * Goals are evaluated on local calendar days. Each activity row already carries the day it
 * happened in the device's time zone at the moment of the edit, so a day runs from midnight to
 * midnight where the writer was. Weeks start on Monday, matching the rest of Stats.
 */
export const metrics = ["net", "typed"] as const;
export type Metric = (typeof metrics)[number];
export const metricLabel: Record<Metric, string> = {
  net: "net words",
  typed: "typed words",
};
// A goal applies from the day it was set until it is changed. Words of 0 turns the goal off.
export const goalEntry = z.object({
  since: z.string(),
  words: z.number().int().nonnegative(),
  metric: z.enum(metrics),
  rest: z.number().int().min(0).max(3),
});
export type GoalEntry = z.infer<typeof goalEntry>;
export const goalHistory = z.array(goalEntry);
export const targetSchema = z.object({
  words: z.number().int().positive(),
  deadline: z.string().optional(),
  since: z.string(),
  startWords: z.number().int().nonnegative(),
});
export type Target = z.infer<typeof targetSchema>;

type Row = { day: string; net: number; typedWords: number; kind?: string };

// Text Sonder finds already on disk the first time it opens a chapter is not that day's writing.
export function dailyValues(rows: Row[], metric: Metric, imports = false) {
  const values = new Map<string, number>();
  for (const r of rows) {
    if (r.kind === "import" && !imports) continue;
    // Restoring an earlier version or replacing across chapters isn't that day's writing.
    if (r.kind === "restore" || r.kind === "find-replace") continue;
    values.set(
      r.day,
      (values.get(r.day) ?? 0) + (metric === "net" ? r.net : r.typedWords),
    );
  }
  return values;
}

export function goalOn(history: GoalEntry[], day: string) {
  let found: GoalEntry | undefined;
  for (const g of history) if (g.since <= day) found = g;
  return found?.words ? found : undefined;
}

// Save a change, replacing any change already made the same day.
export function setGoal(history: GoalEntry[], entry: GoalEntry) {
  return [...history.filter((g) => g.since !== entry.since), entry].sort(
    (a, b) => a.since.localeCompare(b.since),
  );
}

export const parseDay = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
};
export function addDays(day: string, n: number) {
  const d = parseDay(day);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}
// Whole calendar days from `a` to `b`, unaffected by daylight-saving shifts.
export function daysBetween(a: string, b: string) {
  const [ay, am, ad] = a.split("-").map(Number),
    [by, bm, bd] = b.split("-").map(Number);
  return Math.round(
    (Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000,
  );
}

export type DayResult = {
  day: string;
  value: number;
  goal?: GoalEntry;
  state: "met" | "rest" | "missed" | "open" | "none";
};

/*
 * The streak counts days the goal was met in a row. Each Monday-to-Sunday week forgives up to
 * the goal's rest allowance of missed days; a miss beyond that resets the streak. Today never
 * breaks a streak while it is still in progress, and only counts once it is met.
 */
export function streaks(history: GoalEntry[], rows: Row[], today: string) {
  const first = history.find((g) => g.words)?.since;
  const results: DayResult[] = [];
  let current = 0,
    longest = 0;
  if (!first || first > today) return { current, longest, results };
  const byMetric = new Map<Metric, Map<string, number>>();
  const value = (metric: Metric, day: string) => {
    if (!byMetric.has(metric)) byMetric.set(metric, dailyValues(rows, metric));
    return byMetric.get(metric)!.get(day) ?? 0;
  };
  const rests = new Map<string, number>();
  for (let day = first; day <= today; day = addDays(day, 1)) {
    const goal = goalOn(history, day);
    if (!goal) {
      results.push({ day, value: 0, state: "none" });
      current = 0;
      continue;
    }
    const v = value(goal.metric, day);
    if (v >= goal.words) {
      current++;
      longest = Math.max(longest, current);
      results.push({ day, value: v, goal, state: "met" });
    } else if (day === today) {
      results.push({ day, value: v, goal, state: "open" });
    } else {
      const week = weekKey(parseDay(day)),
        used = rests.get(week) ?? 0;
      if (used < goal.rest) {
        rests.set(week, used + 1);
        results.push({ day, value: v, goal, state: "rest" });
      } else {
        current = 0;
        results.push({ day, value: v, goal, state: "missed" });
      }
    }
  }
  return { current, longest, results };
}

/*
 * Pace spreads the words still needed evenly over the days left, counting today and the
 * deadline day itself. Current words come from the chapters on disk, not from activity.
 */
export function pace(target: Target, current: number, today: string) {
  const remaining = Math.max(0, target.words - current);
  const fraction = Math.min(1, current / target.words);
  if (!target.deadline) return { remaining, fraction };
  const daysLeft = daysBetween(today, target.deadline) + 1;
  if (daysLeft <= 0) return { remaining, fraction, daysLeft, overdue: true };
  return {
    remaining,
    fraction,
    daysLeft,
    perDay: Math.ceil(remaining / daysLeft),
  };
}

// Words in the project at the end of each day, rebuilt backward from today's real count.
export function wordsByDay(
  rows: Row[],
  current: number,
  from: string,
  to: string,
) {
  const net = dailyValues(rows, "net", true);
  const points: [string, number][] = [];
  let words = current;
  for (let day = to; day >= from; day = addDays(day, -1)) {
    points.push([day, words]);
    words -= net.get(day) ?? 0;
  }
  return points.reverse();
}
