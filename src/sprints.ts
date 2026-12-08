import { z } from "zod";

/*
 * A sprint is a planned length of running time split into segments by pauses. Times are wall-clock
 * milliseconds, so a sprint that ends while the app is closed finishes at the right moment on the
 * next launch. Only activity inside running segments counts toward the sprint.
 */
const segment = z.object({ from: z.number(), to: z.number().optional() });
export const sprintState = z.object({
  id: z.string(),
  planned: z.number().positive(),
  segments: z.array(segment).min(1),
  root: z.string().optional(),
});
export type SprintState = z.infer<typeof sprintState>;
export const sprintRecord = z.object({
  id: z.string(),
  start: z.number(),
  end: z.number(),
  planned: z.number(),
  worked: z.number(),
  net: z.number(),
  typed: z.number(),
  typedWords: z.number(),
  active: z.number(),
});
export type SprintRecord = z.infer<typeof sprintRecord>;
export const presets = [15, 25, 45];

type Row = {
  id?: string;
  time: number;
  kind: string;
  net: number;
  typed: number;
  typedWords: number;
  active: number;
};

export function start(
  minutes: number,
  now: number,
  root?: string,
): SprintState {
  return {
    id: crypto.randomUUID(),
    planned: Math.round(minutes * 60000),
    segments: [{ from: now }],
    root,
  };
}
const closedTime = (s: SprintState) =>
  s.segments.reduce((n, g) => n + (g.to === undefined ? 0 : g.to - g.from), 0);
export const running = (s: SprintState) =>
  s.segments[s.segments.length - 1].to === undefined;
export function remaining(s: SprintState, now: number) {
  const last = s.segments[s.segments.length - 1];
  const open = last.to === undefined ? Math.max(0, now - last.from) : 0;
  return Math.max(0, s.planned - closedTime(s) - open);
}
// The moment the planned time ran out, or undefined while time remains.
export function finishedAt(s: SprintState, now: number) {
  if (remaining(s, now) > 0) return undefined;
  const last = s.segments[s.segments.length - 1];
  return last.to === undefined
    ? last.from + (s.planned - closedTime(s))
    : last.to;
}
export function pause(s: SprintState, now: number): SprintState {
  if (!running(s)) return s;
  const end = Math.min(now, finishedAt(s, now) ?? now);
  return {
    ...s,
    segments: s.segments.map((g, i) =>
      i === s.segments.length - 1 ? { ...g, to: end } : g,
    ),
  };
}
export function resume(s: SprintState, now: number): SprintState {
  return running(s) ? s : { ...s, segments: [...s.segments, { from: now }] };
}

// Writing inside running time: imports and edits made outside Sonder are not sprint work.
export function summarize(
  s: SprintState,
  rows: Row[],
  end: number,
): SprintRecord {
  const windows = s.segments.map((g) => [g.from, Math.min(g.to ?? end, end)]);
  const n = { net: 0, typed: 0, typedWords: 0, active: 0 };
  const seen = new Set<string>();
  for (const r of rows) {
    if (r.kind === "import" || r.kind === "external" || r.kind === "restore")
      continue;
    if (r.id && seen.has(r.id)) continue;
    if (!windows.some(([a, b]) => r.time >= a && r.time <= b)) continue;
    if (r.id) seen.add(r.id);
    n.net += r.net;
    n.typed += r.typed;
    n.typedWords += r.typedWords;
    n.active += r.active;
  }
  return {
    id: s.id,
    start: s.segments[0].from,
    end,
    planned: s.planned,
    worked: windows.reduce((t, [a, b]) => t + Math.max(0, b - a), 0),
    ...n,
  };
}
export const wpm = (r: Pick<SprintRecord, "typedWords" | "active">) =>
  r.active ? (r.typedWords * 60000) / r.active : 0;

// Averages over earlier sprints, for comparing the one just finished.
export function average(records: SprintRecord[], except?: string) {
  const list = records.filter((r) => r.id !== except);
  if (!list.length) return undefined;
  const sum = (f: (r: SprintRecord) => number) =>
    list.reduce((n, r) => n + f(r), 0) / list.length;
  return { count: list.length, net: sum((r) => r.net), wpm: sum(wpm) };
}
