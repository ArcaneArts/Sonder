import { z } from "zod";
import { dayKey, digest, weekKey, type Activity } from "./activity.ts";
import { characters, words } from "./activity.ts";

/*
 * Named snapshots copy chapter text into .sonder/snapshots/<created>-<id>/ next to a
 * snapshot.json manifest, written last so a folder without one is an unfinished snapshot.
 */
export const snapshotSchema = z.object({
  version: z.literal(1),
  id: z.string(),
  name: z.string(),
  created: z.number(),
  automatic: z.boolean().default(false),
  // "chapters" holds the chapters one batch changed, such as a find and replace.
  scope: z.enum(["chapter", "project", "chapters"]),
  chapters: z.array(
    z.object({ id: z.string(), path: z.string(), digest: z.string() }),
  ),
  // Set on the snapshot a find and replace takes first, so the whole batch can be undone.
  replace: z
    .object({
      find: z.string(),
      with: z.string(),
      count: z.number(),
      undone: z.number().optional(),
    })
    .optional(),
});
export type Snapshot = z.infer<typeof snapshotSchema>;
export const snapshotFolder = (s: Pick<Snapshot, "created" | "id">) =>
  s.created + "-" + s.id;

// Taking the same snapshot twice (a double click, a retried save) keeps the first one.
export function sameSnapshot(
  s: Snapshot,
  name: string,
  scope: Snapshot["scope"],
  chapters: { id: string; digest: string }[],
) {
  if (s.name !== name || s.scope !== scope) return false;
  if (s.chapters.length !== chapters.length) return false;
  const known = new Map(s.chapters.map((c) => [c.id, c.digest]));
  return chapters.every((c) => known.get(c.id) === c.digest);
}

export const scopeLabel = (s: Pick<Snapshot, "scope" | "chapters">) =>
  s.scope === "project"
    ? " (whole project)"
    : s.scope === "chapters"
      ? " (" + s.chapters.length + " chapters)"
      : "";

export type Version = {
  value: string;
  time: number;
  label: string;
  // How a restore names this version in the automatic snapshot it takes first.
  source: string;
};
const when = (time: number) =>
  new Date(time).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

// Saved revisions and snapshots that hold this chapter, newest first.
export function versions(
  revisions: string[],
  snapshots: Snapshot[],
  chapter: string,
): Version[] {
  const list: Version[] = revisions.map((name, i) => {
    const time = Number(name.slice(0, 13));
    return {
      value: "revision:" + name,
      time,
      label:
        revisions.length -
        i +
        " · " +
        when(time) +
        (name.endsWith(".md") ? " · Before editing" : ""),
      source: "the revision from " + when(time),
    };
  });
  for (const s of snapshots)
    if (s.chapters.some((c) => c.id === chapter))
      list.push({
        value: "snapshot:" + snapshotFolder(s),
        time: s.created,
        label:
          (s.automatic ? "" : "Snapshot · ") +
          s.name +
          scopeLabel(s) +
          " · " +
          when(s.created),
        source: s.automatic
          ? "the copy saved " + when(s.created)
          : "“" + s.name + "”",
      });
  return list.sort((a, b) => b.time - a.time);
}

/*
 * Restores and find-and-replace batches are recorded as their own kinds of activity: the
 * change in words and characters is real, but goals, sprints and session stats don't count it
 * as writing. The id comes from the chapter, both texts and the snapshot the batch took first:
 * a retry finds the same snapshot and records once, while doing the same thing again later
 * records again.
 */
export async function batchEvent(
  kind: "restore" | "find-replace",
  doc: string,
  backup: string,
  before: string,
  after: string,
  time = Date.now(),
): Promise<Activity> {
  const id = await digest(
    kind +
      ":" +
      doc +
      ":" +
      backup +
      ":" +
      (await digest(before)) +
      ":" +
      (await digest(after)),
  );
  const date = new Date(time);
  const diff = characters(after) - characters(before);
  return {
    id,
    session: id,
    doc,
    time,
    day: dayKey(date),
    week: weekKey(date),
    kind,
    typed: 0,
    added: Math.max(0, diff),
    removed: Math.max(0, -diff),
    revised: 0,
    words: 0,
    typedWords: 0,
    net: words(after) - words(before),
    paragraphs: 0,
    active: 0,
  };
}
export const restoreEvent = (
  doc: string,
  backup: string,
  before: string,
  after: string,
  time?: number,
) => batchEvent("restore", doc, backup, before, after, time);
