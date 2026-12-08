import { z } from "zod";

// Reading order and chapter details. Pure functions so tests run without the native file bridge.
export const statuses = ["Idea", "Drafting", "Revising", "Done"] as const;
export type Status = (typeof statuses)[number];
export const chapterMetaSchema = z.object({
  synopsis: z.string().optional(),
  status: z.enum(statuses).optional(),
  pov: z.string().optional(),
  // The story bible entry for the point-of-view character, when there is one; `pov` keeps its name.
  povId: z.string().optional(),
  // When the chapter began as an idea in the inbox, the moment that idea was written.
  captured: z.string().optional(),
});
export type ChapterMeta = z.infer<typeof chapterMetaSchema>;
export const orderSchema = z.record(z.string(), z.array(z.string()));
export type Order = z.infer<typeof orderSchema>;

type Row = { path: string; folder: boolean; id: string };
export const editable = (path: string) => /\.(md|markdown|txt)$/i.test(path);
// The story bible's entries are Markdown too, but they aren't chapters of the book.
export const bibleFolder = "Story bible";
export const inBible = (path: string) =>
  path === bibleFolder || path.startsWith(bibleFolder + "/");
// Notes, including ideas filed as notes, sit beside the book in their own folder.
export const notesFolder = "Notes";
export const inNotes = (path: string) =>
  path === notesFolder || path.startsWith(notesFolder + "/");
export const parentOf = (path: string) =>
  path.split("/").slice(0, -1).join("/");

// The project root uses the empty key. A folder uses its stable ID so order survives renames.
export function folderKey(items: Row[], folder: string) {
  return folder ? (items.find((i) => i.path === folder)?.id ?? folder) : "";
}

// Ranked rows keep the writer's order. Rows added outside Sonder follow, folders first, by name.
export function sortChildren<T extends Row>(rows: T[], order: string[] = []) {
  const rank = new Map(order.map((id, i) => [id, i]));
  return rows.slice().sort((a, b) => {
    const ra = rank.get(a.id),
      rb = rank.get(b.id);
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra !== undefined) return -1;
    if (rb !== undefined) return 1;
    return (
      Number(b.folder) - Number(a.folder) ||
      a.path.localeCompare(b.path, undefined, { numeric: true })
    );
  });
}

export function tree<T extends Row>(items: T[], order: Order = {}) {
  const children = new Map<string, T[]>();
  for (const item of items) {
    const folder = parentOf(item.path);
    const siblings = children.get(folder);
    if (siblings) siblings.push(item);
    else children.set(folder, [item]);
  }
  for (const [folder, rows] of children)
    children.set(folder, sortChildren(rows, order[folderKey(items, folder)]));
  return children;
}

// Depth-first through folders in their sorted position gives the book's reading order.
export function readingOrder<T extends Row>(
  items: T[],
  order: Order = {},
  include: (item: T) => boolean = (i) =>
    !i.folder && editable(i.path) && !inBible(i.path) && !inNotes(i.path),
) {
  const children = tree(items, order);
  const result: T[] = [];
  const visit = (folder: string) => {
    for (const row of children.get(folder) ?? []) {
      if (row.folder) visit(row.path);
      else if (include(row)) result.push(row);
    }
  };
  visit("");
  return result;
}

// Move `id` to position `index` among the visible siblings, keeping hidden siblings where they were.
export function placeAmong(
  all: string[],
  visible: string[],
  id: string,
  index: number,
) {
  const shown = visible.filter((v) => v !== id);
  const clamped = Math.max(0, Math.min(index, shown.length));
  const rest = all.filter((v) => v !== id);
  if (!shown.length) return [...rest, id];
  if (clamped < shown.length) {
    const at = rest.indexOf(shown[clamped]);
    return [...rest.slice(0, at), id, ...rest.slice(at)];
  }
  const at = rest.indexOf(shown[shown.length - 1]) + 1;
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}

export function progress(
  chapters: { id: string }[],
  meta: Record<string, ChapterMeta>,
) {
  const counts = Object.fromEntries(statuses.map((s) => [s, 0])) as Record<
    Status | "None",
    number
  >;
  counts.None = 0;
  for (const c of chapters) counts[meta[c.id]?.status ?? "None"]++;
  return { counts, done: counts.Done, total: chapters.length };
}
