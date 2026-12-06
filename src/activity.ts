import { z } from "zod";
export const activitySchema = z.object({
  id: z.string(),
  session: z.string(),
  doc: z.string(),
  time: z.number(),
  day: z.string(),
  week: z.string(),
  kind: z.enum([
    "typing",
    "paste",
    "delete",
    "replace",
    "undo",
    "redo",
    "external",
    "import",
  ]),
  typed: z.number(),
  added: z.number(),
  removed: z.number(),
  revised: z.number(),
  words: z.number(),
  typedWords: z.number(),
  net: z.number(),
  paragraphs: z.number(),
  active: z.number(),
});
export type Activity = z.infer<typeof activitySchema>;
export type Kind = Activity["kind"];
const segment = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const tokens = new Intl.Segmenter(undefined, { granularity: "word" });
export const characters = (s: string) => Array.from(segment.segment(s)).length;
export const words = (s: string) =>
  Array.from(tokens.segment(s)).filter((x) => x.isWordLike).length;
export const paragraphs = (s: string) =>
  s.split(/\n+/).filter((x) => x.trim()).length;
export const dayKey = (d: Date) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
export function weekKey(d: Date) {
  const date = new Date(d);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return dayKey(date);
}
export function difference(a: string, b: string, preferred?: number) {
  let start = 0;
  while (
    start < a.length &&
    start < b.length &&
    a[start] === b[start] &&
    (preferred === undefined || start < preferred)
  )
    start++;
  let end = a.length,
    tail = b.length;
  while (end > start && tail > start && a[end - 1] === b[tail - 1]) {
    end--;
    tail--;
  }
  while (start < end && start < tail && a[start] === b[start]) start++;
  return {
    start,
    end,
    added: b.slice(start, tail),
    removed: a.slice(start, end),
  };
}
export class WritingSession {
  readonly id = crypto.randomUUID();
  private baseline: boolean[];
  private previous: number | null = null;
  constructor(text: string) {
    this.baseline = Array(text.length).fill(true);
  }
  record(
    doc: string,
    before: string,
    after: string,
    kind: Kind,
    time = Date.now(),
    preferred?: number,
  ): Activity | null {
    if (before === after) return null;
    const delta = difference(before, after, preferred),
      inserted = characters(delta.added),
      removed = characters(delta.removed);
    const revised = Array.from(segment.segment(delta.removed)).filter(
      (g) => this.baseline[delta.start + g.index],
    ).length;
    this.baseline = this.baseline
      .slice(0, delta.start)
      .concat(
        Array(delta.added.length).fill(false),
        this.baseline.slice(delta.end),
      );
    const gap = this.previous === null ? 0 : time - this.previous,
      active = gap >= 0 && gap <= 60000 ? gap : 0;
    this.previous = time;
    const direct = kind === "typing" || kind === "replace";
    const net = words(after) - words(before);
    const gross = Math.max(
      0,
      net,
      Math.min(words(delta.added), net + words(delta.removed)),
    );
    const date = new Date(time);
    return {
      id: crypto.randomUUID(),
      session: this.id,
      doc,
      time,
      day: dayKey(date),
      week: weekKey(date),
      kind: direct && removed && inserted ? "replace" : kind,
      typed: direct ? inserted : 0,
      added: inserted,
      removed,
      revised,
      words: gross,
      typedWords: direct ? gross : 0,
      net,
      paragraphs: Math.max(0, paragraphs(after) - paragraphs(before)),
      active,
    };
  }
}
export function totals(rows: Activity[]) {
  const n = {
    typed: 0,
    added: 0,
    removed: 0,
    revised: 0,
    words: 0,
    typedWords: 0,
    net: 0,
    paragraphs: 0,
    active: 0,
  };
  for (const a of rows) {
    for (const k of Object.keys(n) as (keyof typeof n)[]) n[k] += a[k];
  }
  return {
    ...n,
    cpm: n.active ? (n.typed * 60000) / n.active : 0,
    wpm: n.active ? (n.typedWords * 60000) / n.active : 0,
    churn: n.removed ? n.revised / n.removed : 0,
  };
}
