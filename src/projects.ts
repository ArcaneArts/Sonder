import { z } from "zod";
import * as disk from "./files";
import {
  chapterMetaSchema,
  editable,
  orderSchema,
  type ChapterMeta,
} from "./chapters";
import { targetSchema, type Target } from "./goals";
import { sprintRecord, type SprintRecord } from "./sprints";
import { readingOrder } from "./chapters";
import { words } from "./activity";
import { manuscriptText } from "./manuscript";
export { editable };
export const noteSchema = z.object({
  id: z.string(),
  from: z.number(),
  to: z.number(),
  quote: z.string(),
  before: z.string(),
  after: z.string(),
  text: z.string(),
  tag: z.string(),
  detached: z.boolean(),
});
export type Note = z.infer<typeof noteSchema>;
const manifestSchema = z.object({
  version: z.literal(1),
  id: z.uuid(),
  name: z.string(),
  files: z.record(z.string(), z.uuid()),
  order: orderSchema.default({}),
  outline: z.record(z.string(), chapterMetaSchema).default({}),
  target: targetSchema.optional(),
});
type Manifest = z.infer<typeof manifestSchema>;
export type Item = { path: string; folder: boolean; id: string };
export type Project = { root: string; meta: Manifest; items: Item[] };
const json = (data: unknown) => JSON.stringify(data, null, 2);
export const location = (p: Project, path: string) => p.root + "/" + path;
export const parent = (path: string) => path.split("/").slice(0, -1).join("/");
export const inside = (folder: string, name: string) =>
  folder ? folder + "/" + name : name;
export function chapterTitle(path: string) {
  return disk.leaf(path).replace(/\.(md|markdown|txt)$/i, "");
}
export function chapterFilename(path: string, value: string) {
  const title = disk.filename(value);
  const extension = path.slice(path.lastIndexOf("."));
  return title.toLowerCase().endsWith(extension.toLowerCase())
    ? title
    : title + extension;
}
const manifest = (root: string) => root + "/.sonder/project.json";
const persist = (p: Project) => disk.write(manifest(p.root), json(p.meta));
async function scan(
  root: string,
  folder = "",
): Promise<{ path: string; folder: boolean }[]> {
  const rows = (
    await disk.entries(inside(root, folder).replace(/\/$/, ""))
  ).filter(
    (row) =>
      !row.name.startsWith(".") && !/\.[\da-f-]{36}\.tmp$/.test(row.name),
  );
  const result = [];
  for (const row of rows) {
    const path = inside(folder, row.name);
    result.push({ path, folder: row.folder });
    if (row.folder) result.push(...(await scan(root, path)));
  }
  return result;
}
export async function openProject(
  root: string,
  name = disk.leaf(root),
): Promise<Project> {
  const hasMeta = (await disk.entries(root)).some((e) => e.name === ".sonder");
  if (!hasMeta) await disk.mkdir(root + "/.sonder");
  const existing = (await disk.entries(root + "/.sonder")).some(
    (e) => e.name === "project.json",
  );
  const meta: Manifest = existing
    ? manifestSchema.parse(JSON.parse(await disk.read(manifest(root))))
    : {
        version: 1,
        id: crypto.randomUUID(),
        name,
        files: {},
        order: {},
        outline: {},
      };
  const files = await scan(root);
  const opFile = root + "/.sonder/move.json";
  if (
    (await disk.entries(root + "/.sonder")).some((f) => f.name === "move.json")
  ) {
    const op = z
      .object({ from: z.string(), to: z.string() })
      .nullable()
      .parse(JSON.parse(await disk.read(opFile)));
    if (op) {
      const source = files.some((i) => i.path === op.from);
      if (!source) {
        remapPaths(meta, op.from, op.to);
        await disk.write(manifest(root), json(meta));
      }
      await disk.write(opFile, "null");
    }
  }
  let dirty = !existing;
  const items = files.map((f) => {
    if (!Object.hasOwn(meta.files, f.path)) {
      meta.files[f.path] = crypto.randomUUID();
      dirty = true;
    }
    return { ...f, id: meta.files[f.path] };
  });
  const project = { root, meta, items };
  if (dirty) await persist(project);
  return project;
}
export async function available(root: string, name: string, except?: string) {
  if (
    (await disk.entries(root)).some(
      (e) =>
        e.name !== except &&
        e.name.normalize().toLowerCase() === name.normalize().toLowerCase(),
    )
  )
    throw Error("That name is already in use.");
}
export async function createProject(value: string) {
  const root = await disk.library(),
    name = disk.filename(value);
  await available(root, name);
  const path = inside(root, name);
  await disk.mkdir(path);
  await disk.write(path + "/Chapter 1.md", "");
  return openProject(path);
}
export async function roots() {
  const base = await disk.library();
  const local = (await disk.entries(base))
    .filter((e) => e.folder && !e.name.startsWith("."))
    .map((e) => inside(base, e.name));
  const extra = z
    .array(z.string())
    .parse(JSON.parse(localStorage.getItem("folders") || "[]"));
  return [...new Set([...local, ...extra])];
}
export function remember(root: string) {
  const values = z
    .array(z.string())
    .parse(JSON.parse(localStorage.getItem("folders") || "[]"));
  localStorage.setItem(
    "folders",
    JSON.stringify([...new Set([...values, root])]),
  );
}
export async function createItem(
  p: Project,
  folder: string,
  value: string,
  kind: "folder" | "chapter",
) {
  let name = disk.filename(value);
  if (kind === "chapter" && !editable(name)) name += ".md";
  await available(inside(p.root, folder).replace(/\/$/, ""), name);
  const path = inside(folder, name);
  if (kind === "folder") await disk.mkdir(location(p, path));
  else await disk.write(location(p, path), "");
  return { project: await openProject(p.root), path };
}
export async function relocate(
  p: Project,
  item: Item,
  folder: string,
  value: string,
  trash = false,
) {
  const name = disk.filename(value);
  if (folder === item.path || folder.startsWith(item.path + "/"))
    throw Error("Choose a folder outside this folder.");
  const target = inside(folder, name);
  if (item.path === target) return p;
  if (trash) await disk.mkdir(location(p, folder));
  await available(
    inside(p.root, folder).replace(/\/$/, ""),
    name,
    folder === parent(item.path) ? disk.leaf(item.path) : undefined,
  );
  const journal = location(p, ".sonder/move.json");
  await disk.write(journal, json({ from: item.path, to: target }));
  await disk.move(location(p, item.path), location(p, target));
  remapPaths(p.meta, item.path, target);
  await persist(p);
  await disk.write(journal, "null");
  return openProject(p.root);
}
function remapPaths(meta: Manifest, from: string, to: string) {
  for (const [path, id] of Object.entries(meta.files)) {
    if (path === from || path.startsWith(from + "/")) {
      delete meta.files[path];
      meta.files[to + path.slice(from.length)] = id;
    }
  }
}
export async function notes(p: Project, id: string): Promise<Note[]> {
  const folder = location(p, ".sonder/notes");
  await disk.mkdir(folder);
  if (!(await disk.entries(folder)).some((e) => e.name === id + ".json"))
    return [];
  return z
    .array(noteSchema)
    .parse(JSON.parse(await disk.read(folder + "/" + id + ".json")));
}
export async function putNotes(p: Project, id: string, list: Note[]) {
  const folder = location(p, ".sonder/notes");
  await disk.mkdir(folder);
  await disk.write(folder + "/" + id + ".json", json(list));
}

// Apply a change to the latest manifest on disk so concurrent file operations are not lost.
async function changeManifest(p: Project, change: (meta: Manifest) => void) {
  const meta = manifestSchema.parse(
    JSON.parse(await disk.read(manifest(p.root))),
  );
  change(meta);
  await disk.write(manifest(p.root), json(meta));
  return { ...p, meta };
}
export function saveOrder(p: Project, key: string, ids: string[]) {
  return changeManifest(p, (meta) => {
    meta.order[key] = ids;
  });
}
export function saveChapterMeta(p: Project, id: string, value: ChapterMeta) {
  return changeManifest(p, (meta) => {
    const clean = Object.fromEntries(
      Object.entries(value).filter(([, v]) => v !== undefined && v !== ""),
    );
    if (Object.keys(clean).length) meta.outline[id] = clean;
    else delete meta.outline[id];
  });
}
export function saveTarget(p: Project, target: Target | undefined) {
  return changeManifest(p, (meta) => {
    if (target) meta.target = target;
    else delete meta.target;
  });
}
// Word counts of every chapter in reading order, read from the files on disk.
export async function manuscriptWords(p: Project) {
  const counts: Record<string, number> = {};
  for (const c of readingOrder(p.items, p.meta.order))
    counts[c.id] = words(manuscriptText(await disk.read(location(p, c.path))));
  return counts;
}
// Each sprint is one file named by its ID, so writing it again after a retry changes nothing.
export async function saveSprint(p: Project, record: SprintRecord) {
  const dir = location(p, ".sonder/sprints");
  await disk.mkdir(dir);
  await disk.write(dir + "/" + record.id + ".json", json(record));
}
export async function loadSprints(p: Project) {
  const dir = location(p, ".sonder/sprints");
  await disk.mkdir(dir);
  const files = (await disk.entries(dir)).filter((f) =>
    f.name.endsWith(".json"),
  );
  return Promise.all(
    files.map(async (f) =>
      sprintRecord.parse(JSON.parse(await disk.read(dir + "/" + f.name))),
    ),
  );
}
