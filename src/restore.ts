import { entries, mkdir, read, write } from "./files";
import { digest } from "./activity";
import {
  restoreEvent,
  sameSnapshot,
  snapshotFolder,
  snapshotSchema,
  type Snapshot,
} from "./snapshots";
import { editable, parent, type Project } from "./projects";
import { recover } from "./anchors";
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

/*
 * Restores a chapter through the normal save path. The current text is snapshotted first so
 * the restore can be undone, the change is recorded as a restore, and notes follow their quoted
 * passage: a note whose passage is gone stays as a detached note with its excerpt, and a
 * detached note whose passage comes back is attached again.
 */
export async function restoreChapter(
  draft: Draft,
  text: string,
  source: string,
) {
  await draft.flush();
  const before = draft.body;
  if (before === text) return undefined;
  const backup = await takeSnapshot(
    draft.project,
    "Before restoring " + source,
    [{ id: draft.item.id, path: draft.item.path, body: before }],
    "chapter",
    true,
  );
  const plainBefore = manuscriptText(before),
    plainAfter = manuscriptText(text);
  const notes = draft.notes.map((n) =>
    n.quote ? recover({ ...n, detached: false }, plainAfter) : n,
  );
  const event = await restoreEvent(
    draft.item.id,
    backup.id,
    plainBefore,
    plainAfter,
  );
  draft.edit(text, notes, event);
  await draft.flush();
  return backup;
}
