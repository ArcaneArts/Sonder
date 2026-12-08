import {
  entries,
  filename,
  library,
  mkdir,
  read,
  saveChapter,
  write,
} from "./files";
import {
  addIdea,
  appendDated,
  appendToChapter,
  holds,
  ideaSpan,
  inboxName,
  marginNote,
  noteFromIdea,
  parseInbox,
  removeIdea,
  type Idea,
} from "./ideas";
import { anchor } from "./anchors";
import { manuscriptText } from "./manuscript";
import { notesFolder } from "./chapters";
import { loadEntities, saveEntity } from "./bibleStore";
import {
  available,
  chapterTitle,
  location,
  openProject,
  saveChapterMeta,
  type Item,
  type Project,
} from "./projects";
import type { Draft } from "./drafts";

async function inbox() {
  const root = await library();
  const path = root + "/" + inboxName;
  const exists = (await entries(root)).some((e) => e.name === inboxName);
  return { path, exists, source: exists ? await read(path) : "" };
}

export async function loadIdeas() {
  return parseInbox((await inbox()).source).ideas;
}

/*
 * Applies a change to Ideas.md as it is on disk now. The save only lands if the file still holds
 * what was read, so an edit made on another device or in a text editor is never overwritten;
 * the change is then worked out again from the newer file. Changes are by idea id, so running
 * one twice gives the same file.
 */
async function changeInbox(change: (source: string) => string) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { path, exists, source } = await inbox();
    const next = change(source);
    if (next === source) return;
    if (!exists) {
      await write(path, next);
      return;
    }
    if (await saveChapter(path, source, next)) return;
  }
  throw Error(inboxName + " kept changing while saving. Try again.");
}

export const saveIdea = (idea: Idea) =>
  changeInbox((source) => addIdea(source, idea));
export const deleteIdea = (id: string) =>
  changeInbox((source) => removeIdea(source, id));

export type Destination =
  | { kind: "chapter"; title: string }
  | { kind: "note"; title: string }
  | { kind: "append"; id: string }
  | { kind: "entity"; id: string };

// A new file for the idea. If a retry finds the file already holding the idea, it is reused.
async function newFile(
  p: Project,
  folder: string,
  title: string,
  body: string,
  idea: Idea,
) {
  const name = filename(title).replace(/\.(md|markdown|txt)$/i, "") + ".md";
  const path = folder ? folder + "/" + name : name;
  const dir = folder ? location(p, folder) : p.root;
  if (folder) await mkdir(dir);
  const existing = (await entries(dir)).find(
    (e) => e.name.normalize().toLowerCase() === name.normalize().toLowerCase(),
  );
  if (!(existing && holds(await read(dir + "/" + existing.name), idea))) {
    await available(dir, name);
    await write(location(p, path), body);
  }
  const project = await openProject(p.root);
  const item = project.items.find(
    (i) => i.path.normalize().toLowerCase() === path.normalize().toLowerCase(),
  );
  if (!item) throw Error("Could not find " + path + " after saving it.");
  return { project, item };
}

/*
 * Files an idea into a project, then takes it out of the inbox. Every step first checks whether
 * the destination already has the idea, so a retry after a failure part way never adds it twice.
 */
export async function fileIdea(
  p: Project,
  idea: Idea,
  to: Destination,
  draftFor: (p: Project, id: string) => Promise<Draft | undefined>,
): Promise<{ project: Project; message: string; item?: Item }> {
  let project = p;
  let message: string;
  let item: Item | undefined;
  if (to.kind === "chapter") {
    ({ project, item } = await newFile(
      p,
      "",
      to.title,
      idea.text.trim() + "\n",
      idea,
    ));
    if (!project.meta.outline[item.id]?.captured)
      project = await saveChapterMeta(project, item.id, {
        ...project.meta.outline[item.id],
        status: project.meta.outline[item.id]?.status ?? "Idea",
        captured: idea.at,
      });
    message =
      "Filed in " +
      p.meta.name +
      " as the chapter “" +
      chapterTitle(item.path) +
      "”.";
  } else if (to.kind === "note") {
    ({ project, item } = await newFile(
      p,
      notesFolder,
      to.title,
      noteFromIdea(idea),
      idea,
    ));
    message =
      "Filed in " +
      p.meta.name +
      " as the note “" +
      chapterTitle(item.path) +
      "”.";
  } else if (to.kind === "append") {
    const draft = await draftFor(p, to.id);
    if (!draft) throw Error("That chapter is no longer in the project.");
    await draft.flush();
    if (!holds(draft.body, idea)) {
      const body = appendToChapter(draft.body, idea);
      const span = ideaSpan(body, idea);
      const id = "idea-" + idea.id;
      const notes = draft.notes.filter((n) => n.id !== id);
      if (span)
        notes.push({
          ...anchor(
            manuscriptText(body),
            span.from,
            span.to,
            marginNote(idea),
            "idea",
          ),
          id,
        });
      draft.edit(body, notes, null);
    }
    await draft.flush();
    project = draft.project;
    item = draft.item;
    message =
      "Added to the end of “" +
      chapterTitle(item.path) +
      "” in " +
      p.meta.name +
      ".";
  } else {
    const entity = (await loadEntities(p)).find((e) => e.id === to.id);
    if (!entity)
      throw Error("That story bible entry is no longer in the project.");
    if (!holds(entity.body, idea))
      project = (
        await saveEntity(
          p,
          { ...entity, body: appendDated(entity.body, idea) },
          entity.source,
        )
      ).project;
    message =
      "Added to " + entity.name + " in the story bible of " + p.meta.name + ".";
  }
  await deleteIdea(idea.id);
  return { project, message, item };
}
