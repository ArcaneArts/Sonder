import { SheetFooter } from "./ScrollMaterial";
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ChevronRight,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  MoreHorizontal,
  Plus,
  Trash2,
  FileInput,
  ListOrdered,
  FileOutput,
  BookUser,
} from "lucide-react";
import {
  folderKey,
  inBible,
  placeAmong,
  tree as projectTree,
} from "./chapters";
import { useReorder } from "./Reorder";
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
  saveOrder,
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
  outline?: { open: () => void; current: boolean };
  bible?: { open: () => void; current: boolean };
  // Story bible files open as entries rather than as chapters.
  openEntry?: (item: Item) => void;
  exportBook?: () => void;
};
const ancestors = (path: string) =>
  path ? path.split("/").map((_, i, all) => all.slice(0, i + 1).join("/")) : [];
function loadExpanded(root?: string) {
  try {
    return new Set<string>(
      JSON.parse(localStorage.getItem("expanded:" + root) ?? "[]"),
    );
  } catch {
    return new Set<string>();
  }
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
  outline,
  bible,
  openEntry,
  exportBook,
}: Props) {
  const [dialog, setDialog] = useState(""),
    [item, setItem] = useState<Item>(),
    [dest, setDest] = useState(""),
    [error, setError] = useState("");
  const tree = useMemo(
    () => projectTree(p?.items ?? [], p?.meta.order),
    [p?.items, p?.meta.order],
  );
  // Put an item at `index` among its folder's rows and keep that order in the project.
  async function reorder(group: string, id: string, index: number) {
    if (!p) return;
    const ids = (tree.get(group) ?? []).map((i) => i.id);
    const next = placeAmong(ids, ids, id, index);
    update(await saveOrder(p, folderKey(p.items, group), next));
  }
  const sorter = useReorder({
    move: (group, id, index) =>
      void reorder(group, id, index).catch((e) => showError(String(e))),
    hold: (id) => {
      const found = p?.items.find((i) => i.id === id);
      if (!found) return;
      setItem(found);
      setDialog("actions");
    },
  });
  const [expanded, setExpanded] = useState(() => loadExpanded(p?.root));
  const [expandedRoot, setExpandedRoot] = useState(p?.root);
  if (expandedRoot !== p?.root) {
    setExpandedRoot(p?.root);
    setExpanded(loadExpanded(p?.root));
  }
  function saveExpanded(next: Set<string>) {
    setExpanded(next);
    try {
      localStorage.setItem("expanded:" + p?.root, JSON.stringify([...next]));
    } catch {
      // Expansion is a convenience; the tree still works without storage.
    }
  }
  // Reveal the folder that new files go into, which follows the open chapter.
  useEffect(() => {
    const missing = ancestors(folder).filter((path) => !expanded.has(path));
    if (missing.length) saveExpanded(new Set([...expanded, ...missing]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folder, expandedRoot]);
  function toggle(path: string) {
    const next = new Set(expanded);
    if (next.delete(path)) {
      if (folder === path || folder.startsWith(path + "/"))
        setFolder(parent(path));
    } else {
      next.add(path);
      setFolder(path);
    }
    saveExpanded(next);
  }
  const target = folder ? " in " + disk.leaf(folder) : "";
  function branch(path: string, depth: number): ReactNode {
    return (tree.get(path) ?? []).map((i) => {
      const open = i.folder && expanded.has(i.path);
      const row = (
        <div
          className={"file-row " + (i.id === active ? "selected" : "")}
          style={{ paddingInlineStart: Math.min(depth, 5) * 14 }}
          {...sorter.row(path, i.id, disk.leaf(i.path))}
          onContextMenu={(e) => {
            e.preventDefault();
            setItem(i);
            setDialog("actions");
          }}
        >
          <button
            title={i.path}
            aria-current={i.id === active ? "page" : undefined}
            aria-expanded={i.folder ? open : undefined}
            data-target={i.folder && folder === i.path ? "true" : undefined}
            onClick={() => {
              if (i.folder) toggle(i.path);
              else if (openEntry && editable(i.path) && inBible(i.path))
                openEntry(i);
              else if (editable(i.path))
                void choose(p!, i).catch((e) => showError(String(e)));
              else
                void disk
                  .preview(p!.root + "/" + i.path)
                  .catch((e) => showError(String(e)));
            }}
          >
            {!i.folder ? <FileText /> : open ? <FolderOpen /> : <Folder />}
            <span>{disk.leaf(i.path)}</span>
            {i.folder && <ChevronRight className="disclosure" />}
          </button>
          <button
            data-no-drag
            aria-label={"Actions for " + disk.leaf(i.path)}
            onClick={() => {
              setItem(i);
              setDialog("actions");
            }}
          >
            <MoreHorizontal />
          </button>
        </div>
      );
      if (!i.folder) return <Fragment key={i.id}>{row}</Fragment>;
      return (
        <div className="folder" key={i.id}>
          {row}
          <div className="folder-children" inert={!open}>
            <div role="group" aria-label={disk.leaf(i.path)}>
              {branch(i.path, depth + 1)}
              {!tree.get(i.path)?.length && (
                <small style={{ paddingInlineStart: (depth + 1) * 14 + 36 }}>
                  Empty
                </small>
              )}
            </div>
          </div>
        </div>
      );
    });
  }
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
            <span>{p.meta.name}</span>
            <div>
              <button
                title={"Import files" + target}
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
                title={"New folder" + target}
                aria-label="New folder"
                onClick={() => setDialog("folder")}
              >
                <FolderPlus />
              </button>
              <button
                title={"New chapter" + target}
                aria-label="New chapter"
                onClick={() => setDialog("chapter")}
              >
                <Plus />
              </button>
            </div>
          </div>
          <div className="files">
            {outline && (
              <div
                className={"file-row " + (outline.current ? "selected" : "")}
              >
                <button
                  aria-current={outline.current ? "page" : undefined}
                  onClick={outline.open}
                >
                  <ListOrdered />
                  <span>Outline</span>
                </button>
              </div>
            )}
            {bible && (
              <div className={"file-row " + (bible.current ? "selected" : "")}>
                <button
                  aria-current={bible.current ? "page" : undefined}
                  onClick={bible.open}
                >
                  <BookUser />
                  <span>Story bible</span>
                </button>
              </div>
            )}
            {exportBook && (
              <div className="file-row">
                <button onClick={exportBook}>
                  <FileOutput />
                  <span>Export</span>
                </button>
              </div>
            )}
            {branch("", 0)}
          </div>
          {sorter.announcer}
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
            {(() => {
              const group = parent(item.path),
                ids = (tree.get(group) ?? []).map((i) => i.id),
                at = ids.indexOf(item.id);
              return (
                [
                  ["Move up", at - 1],
                  ["Move down", at + 1],
                ] as const
              )
                .filter(([, to]) => at >= 0 && to >= 0 && to < ids.length)
                .map(([label, to]) => (
                  <button
                    key={label}
                    onClick={() => {
                      void reorder(group, item.id, to).catch((e) =>
                        showError(String(e)),
                      );
                      close();
                    }}
                  >
                    {label}
                  </button>
                ));
            })()}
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
