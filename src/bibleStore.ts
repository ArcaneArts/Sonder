import { mkdir, read, saveChapter, write } from "./files";
import {
  bibleFolder,
  inBible,
  parseEntity,
  serializeEntity,
  type Entity,
} from "./bible";
import { editable } from "./chapters";
import { location, openProject, relocate, type Project } from "./projects";

// An entry with the file text it was read from, which a later save compares against.
export type Loaded = Entity & { source: string };

export async function loadEntities(p: Project): Promise<Loaded[]> {
  const files = p.items.filter(
    (i) => !i.folder && editable(i.path) && inBible(i.path),
  );
  const list = await Promise.all(
    files.map(async (i) => {
      const source = await read(location(p, i.path));
      return { ...parseEntity(source, i.path, i.id), source };
    }),
  );
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

/*
 * Writes an entry. A new one gets its own file; an existing one is saved only if its file is
 * still what Sonder read, so an edit made in another app isn't overwritten.
 */
export async function saveEntity(p: Project, e: Entity, base?: string) {
  const text = serializeEntity(e);
  if (base === undefined) {
    await mkdir(location(p, bibleFolder));
    await write(location(p, e.path), text);
  } else if (!(await saveChapter(location(p, e.path), base, text)))
    throw Error(
      e.path +
        " changed outside Sonder, so this edit wasn't saved. Open the entry again to see that version.",
    );
  return { project: await openProject(p.root), source: text };
}

// Gives an entry's file its new name when that name is free; otherwise the file keeps its name.
export async function renameEntityFile(p: Project, path: string, name: string) {
  const item = p.items.find((i) => i.path === path);
  const base = name
    .trim()
    .replace(/[/\\:\x00-\x1f]/g, "-")
    .replace(/^\.+/, "");
  if (!item || !base) return { project: p, path };
  try {
    const project = await relocate(p, item, bibleFolder, base + ".md");
    return {
      project,
      path: project.items.find((i) => i.id === item.id)?.path ?? path,
    };
  } catch {
    return { project: p, path };
  }
}
