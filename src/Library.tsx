import { SheetFooter } from "./ScrollMaterial";
import { useMemo, useState } from "react";
import {
  CornerLeftUp,
  ChevronRight,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  MoreHorizontal,
  Plus,
  Trash2,
  FileInput,
} from "lucide-react";
import { NameDialog, Sheet } from "./Dialog";
import * as disk from "./files";
import {
  createItem,
  chapterTitle,
  chapterFilename,
  createProject,
  editable,
  openProject,
  parent,
  relocate,
  remember,
  type Item,
  type Project,
} from "./projects";
type Props = {
  flush: () => Promise<void>;
  projects: Project[];
  p: Project | undefined;
  folder: string;
  setFolder: (s: string) => void;
  choose: (p: Project, item: Item) => Promise<void>;
  update: (p: Project) => void;
  showError: (s: string) => void;
  active?: string;
  selectProject: (p: Project) => Promise<void>;
};
// Walk each folder before its siblings so every descendant stays beside its parent.
function projectTree(items: Item[]): Item[] {
  const children = new Map<string, Item[]>();
  for (const item of items) {
    const folder = parent(item.path);
    const siblings = children.get(folder);
    if (siblings) siblings.push(item);
    else children.set(folder, [item]);
  }
  const tree: Item[] = [];
  function visit(folder: string) {
    const rows = children.get(folder) ?? [];
    rows.sort(
      (a, b) =>
        Number(b.folder) - Number(a.folder) ||
        a.path.localeCompare(b.path, undefined, { numeric: true }),
    );
    for (const row of rows) {
      tree.push(row);
      if (row.folder) visit(row.path);
    }
  }
  visit("");
  return tree;
}
export function Library({
  flush,
  projects,
  p,
  folder,
  setFolder,
  choose,
  update,
  active,
  selectProject,
  showError,
}: Props) {
  const [dialog, setDialog] = useState(""),
    [item, setItem] = useState<Item>(),
    [dest, setDest] = useState(""),
    [error, setError] = useState("");
  const tree = useMemo(() => projectTree(p?.items ?? []), [p?.items]);
  const close = () => {
    setDialog("");
    setError("");
  };
  async function useFolder() {
    const { path, name } = await disk.pick();
    if (!path) return;
    const project = await openProject(path, name);
    remember(path);
    update(project);
    await selectProject(project);
    close();
  }
  async function finishMove(to: string, name: string, trash = false) {
    if (!p || !item) return;
    await flush();
    const next = await relocate(p, item, to, name, trash);
    update(next);
    await selectProject(next);
    close();
  }
  return (
    <>
      {!p && (
        <>
          <div className="library-actions">
            <button className="primary" onClick={() => setDialog("project")}>
              <Plus />
              New project
            </button>
            <button
              onClick={() =>
                void useFolder().catch((e) => showError(String(e)))
              }
            >
              <FolderOpen />
              Open project folder…
            </button>
          </div>
          <div className="project-list">
            {projects.map((project) => (
              <button
                className="project-row"
                aria-label={project.meta.name}
                key={project.root}
                onClick={() =>
                  void selectProject(project).catch((e) => showError(String(e)))
                }
              >
                <Folder />
                <span>
                  {project.meta.name}
                  <small>{project.root}</small>
                </span>
                <ChevronRight />
              </button>
            ))}
            {!projects.length && <p>No projects yet.</p>}
          </div>
        </>
      )}
      {p && (
        <>
          <div className="rail-heading">
            <span>{folder || p.meta.name}</span>
            <div>
              <button
                title="Import files"
                aria-label="Import files"
                onClick={() =>
                  void (async () => {
                    await flush();
                    await disk.importFiles(
                      folder ? p.root + "/" + folder : p.root,
                    );
                    update(await openProject(p.root));
                  })().catch((e) => showError(String(e)))
                }
              >
                <FileInput />
              </button>
              <button
                title="New folder"
                aria-label="New folder"
                onClick={() => setDialog("folder")}
              >
                <FolderPlus />
              </button>
              <button
                title="New chapter"
                aria-label="New chapter"
                onClick={() => setDialog("chapter")}
              >
                <Plus />
              </button>
            </div>
          </div>
          {folder && (
            <button
              title="Create files at project root"
              onClick={() => setFolder("")}
            >
              <CornerLeftUp />
              Project root
            </button>
          )}
          <div className="files">
            {tree.map((i) => (
              <div
                className={"file-row " + (i.id === active ? "selected" : "")}
                key={i.id}
                style={{
                  paddingInlineStart:
                    Math.min(i.path.split("/").length - 1, 5) * 10,
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setItem(i);
                  setDialog("actions");
                }}
              >
                <button
                  title={i.path}
                  aria-current={i.id === active ? "page" : undefined}
                  aria-pressed={i.folder ? folder === i.path : undefined}
                  onClick={() => {
                    if (i.folder) setFolder(i.path);
                    else if (editable(i.path))
                      void choose(p, i).catch((e) => showError(String(e)));
                    else
                      void disk
                        .preview(p.root + "/" + i.path)
                        .catch((e) => showError(String(e)));
                  }}
                >
                  {i.folder ? <Folder /> : <FileText />}
                  <span>{disk.leaf(i.path)}</span>
                </button>
                <button
                  aria-label={"Actions for " + disk.leaf(i.path)}
                  onClick={() => {
                    setItem(i);
                    setDialog("actions");
                  }}
                >
                  <MoreHorizontal />
                </button>
              </div>
            ))}
          </div>
        </>
      )}
      {dialog === "project" && (
        <NameDialog
          title="New project"
          label="Project name"
          action="Create project"
          close={close}
          submit={async (value) => {
            const next = await createProject(value);
            update(next);
            await selectProject(next);
          }}
        />
      )}
      {(dialog === "chapter" || dialog === "folder") && p && (
        <NameDialog
          title={"New " + dialog}
          label={dialog === "chapter" ? "Chapter name" : "Folder name"}
          action="Create"
          close={close}
          submit={async (n) => {
            const { project, path } = await createItem(p, folder, n, dialog);
            update(project);
            if (dialog === "chapter")
              await choose(
                project,
                project.items.find((i) => i.path === path)!,
              );
            else setFolder(path);
          }}
        />
      )}
      {item && dialog === "actions" && (
        <Sheet title={disk.leaf(item.path)} close={close}>
          <div className="choices">
            {["Rename", "Move", "Delete"].map((a) => (
              <button
                key={a}
                onClick={() => {
                  setDest(parent(item.path));
                  setDialog(a);
                }}
              >
                {a}
              </button>
            ))}
          </div>
        </Sheet>
      )}
      {item && dialog === "Rename" && (
        <NameDialog
          title="Rename"
          label="Name"
          initial={
            !item.folder && editable(item.path)
              ? chapterTitle(item.path)
              : disk.leaf(item.path)
          }
          action="Save"
          close={close}
          submit={(n) =>
            finishMove(
              parent(item.path),
              !item.folder && editable(item.path)
                ? chapterFilename(item.path, n)
                : n,
            )
          }
        />
      )}
      {item && p && dialog === "Move" && (
        <Sheet title="Move to folder" close={close}>
          <label>
            Destination
            <select value={dest} onChange={(e) => setDest(e.target.value)}>
              <option value="">{p.meta.name}</option>
              {p.items
                .filter(
                  (i) =>
                    i.folder &&
                    i.path !== item.path &&
                    !i.path.startsWith(item.path + "/"),
                )
                .map((i) => (
                  <option key={i.id}>{i.path}</option>
                ))}
            </select>
          </label>
          <SheetFooter>
            <button onClick={close}>Cancel</button>
            <button
              className="primary"
              onClick={() =>
                void finishMove(dest, disk.leaf(item.path)).catch((e) =>
                  setError(String(e)),
                )
              }
            >
              Move
            </button>
          </SheetFooter>
          {error}
        </Sheet>
      )}
      {item && dialog === "Delete" && (
        <Sheet title={"Delete " + disk.leaf(item.path) + "?"} close={close}>
          <p>
            The original will be kept in the project’s .sonder/trash folder.
          </p>
          <SheetFooter>
            <button onClick={close}>Cancel</button>
            <button
              onClick={() =>
                void finishMove(
                  ".sonder/trash/" + crypto.randomUUID(),
                  disk.leaf(item.path),
                  true,
                ).catch((e) => setError(String(e)))
              }
            >
              <Trash2 />
              Delete
            </button>
          </SheetFooter>
          {error}
        </Sheet>
      )}
    </>
  );
}
