import { entries, mkdir, read, write } from "./files";
import { digest } from "./activity";
import {
  batchEvent,
  restoreEvent,
  sameSnapshot,
  snapshotFolder,
  snapshotSchema,
  type Snapshot,
} from "./snapshots";
import { editable, parent, type Note, type Project } from "./projects";
import { carryNotes } from "./replace";
import { manuscriptText } from "./manuscript";
import { readRevision, revisionDirectory } from "./revisions";
import type { Draft } from "./drafts";

const home = (root: string) => root + "/.sonder/snapshots";

export async function listSnapshots(root: string): Promise<Snapshot[]> {
  await mkdir(home(root));
  const found: Snapshot[] = [];
  for (const row of await entries(home(root))) {
    if (!row.folder) continue;
    const dir = home(root) + "/" + row.name;
    if (!(await entries(dir)).some((f) => f.name === "snapshot.json")) continue;
    const snap = snapshotSchema.safeParse(
      JSON.parse(await read(dir + "/snapshot.json")),
    );
    if (snap.success && snapshotFolder(snap.data) === row.name)
      found.push(snap.data);
  }
  return found.sort((a, b) => b.created - a.created);
}

/*
 * Copies the chapters into the snapshot folder under their project paths, so the copies read
 * like the project itself, then writes the manifest.
 */
export async function takeSnapshot(
  project: Project,
  name: string,
  chapters: { id: string; path: string; body: string }[],
  scope: Snapshot["scope"],
  automatic = false,
  replace?: Snapshot["replace"],
) {
  const rows = await Promise.all(
    chapters.map(async (c) => ({ ...c, digest: await digest(c.body) })),
  );
  const existing = (await listSnapshots(project.root)).find((s) =>
    sameSnapshot(s, name, scope, rows),
  );
  if (existing) return existing;
  const snap: Snapshot = {
    version: 1,
    id: crypto.randomUUID(),
    name,
    created: Date.now(),
    automatic,
    scope,
    chapters: rows.map(({ id, path, digest }) => ({ id, path, digest })),
    ...(replace && { replace }),
  };
  const dir = home(project.root) + "/" + snapshotFolder(snap);
  for (const c of rows) {
    await mkdir([dir, parent(c.path)].filter(Boolean).join("/"));
    await write(dir + "/" + c.path, c.body);
  }
  await write(dir + "/snapshot.json", JSON.stringify(snap, null, 2));
  return snap;
}

export async function snapshotProject(project: Project, name: string) {
  const chapters = await Promise.all(
    project.items
      .filter((i) => !i.folder && editable(i.path))
      .map(async (i) => ({
        id: i.id,
        path: i.path,
        body: await read(project.root + "/" + i.path),
      })),
  );
  return takeSnapshot(project, name, chapters, "project");
}

// Reads one chapter's text from a revision ("revision:<file>") or a snapshot ("snapshot:<folder>").
export async function readVersion(
  root: string,
  chapter: string,
  value: string,
) {
  if (value.startsWith("revision:"))
    return readRevision(revisionDirectory(root, chapter), value.slice(9));
  const folder = value.slice(9);
  const snap = snapshotSchema.parse(
    JSON.parse(await read(home(root) + "/" + folder + "/snapshot.json")),
  );
  const row = snap.chapters.find((c) => c.id === chapter);
  if (!row) throw Error("That snapshot doesn't include this chapter.");
  return read(home(root) + "/" + folder + "/" + row.path);
}

const batchScope = (n: number): Snapshot["scope"] =>
  n === 1 ? "chapter" : "chapters";

/*
 * Restores chapters through the normal save path. The current text is snapshotted first so
 * the restore can be undone, the change is recorded as a restore, and notes move with their
 * passage (see carryNotes).
 */
export async function restoreChapters(
  targets: { draft: Draft; text: string }[],
  source: string,
  name = "Before restoring " + source,
) {
  for (const t of targets) await t.draft.flush();
  const changed = targets.filter((t) => t.draft.body !== t.text);
  if (!changed.length) return undefined;
  const backup = await takeSnapshot(
    changed[0].draft.project,
    name,
    changed.map(({ draft }) => ({
      id: draft.item.id,
      path: draft.item.path,
      body: draft.body,
    })),
    batchScope(changed.length),
    true,
  );
  for (const { draft, text } of changed) {
    const plainBefore = manuscriptText(draft.body),
      plainAfter = manuscriptText(text);
    const notes = carryNotes(draft.notes, plainBefore, plainAfter);
    const event = await restoreEvent(
      draft.item.id,
      backup.id,
      plainBefore,
      plainAfter,
    );
    draft.edit(text, notes, event);
    await draft.flush();
  }
  return backup;
}
export const restoreChapter = (draft: Draft, text: string, source: string) =>
  restoreChapters([{ draft, text }], source);

export type Replaced = {
  body: string;
  notes: Note[];
  before: string;
  after: string;
  count: number;
};
/*
 * Saves a find and replace. The chapters it changes are snapshotted first, marked with what was
 * replaced, so the whole batch can be undone; each chapter then saves through its draft, which
 * keeps an outside edit instead of overwriting it, and records the change as a replacement.
 */
export async function replaceAcross(
  targets: { draft: Draft; result: Replaced }[],
  find: string,
  replacement: string,
) {
  const changed = targets.filter((t) => t.result.count);
  if (!changed.length) return undefined;
  const backup = await takeSnapshot(
    changed[0].draft.project,
    "Before replacing “" + find + "” with “" + replacement + "”",
    changed.map(({ draft }) => ({
      id: draft.item.id,
      path: draft.item.path,
      body: draft.body,
    })),
    batchScope(changed.length),
    true,
    {
      find,
      with: replacement,
      count: changed.reduce((n, t) => n + t.result.count, 0),
    },
  );
  for (const { draft, result } of changed) {
    const event = await batchEvent(
      "find-replace",
      draft.item.id,
      backup.id,
      result.before,
      result.after,
    );
    draft.edit(result.body, result.notes, event);
    await draft.flush();
  }
  return backup;
}

// Puts back every chapter a find and replace changed, then marks the batch as undone.
export async function undoReplace(
  root: string,
  snap: Snapshot,
  draftFor: (id: string) => Promise<Draft | undefined>,
) {
  const targets: { draft: Draft; text: string }[] = [];
  let missing = 0;
  for (const c of snap.chapters) {
    const draft = await draftFor(c.id);
    if (!draft) {
      missing++;
      continue;
    }
    targets.push({
      draft,
      text: await read(home(root) + "/" + snapshotFolder(snap) + "/" + c.path),
    });
  }
  await restoreChapters(
    targets,
    "the text before replacing “" + snap.replace?.find + "”",
    "Before undoing the replacement of “" + snap.replace?.find + "”",
  );
  if (snap.replace)
    await write(
      home(root) + "/" + snapshotFolder(snap) + "/snapshot.json",
      JSON.stringify(
        { ...snap, replace: { ...snap.replace, undone: Date.now() } },
        null,
        2,
      ),
    );
  return { restored: targets.length, missing };
}
