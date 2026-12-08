import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BookOpen,
  ChartNoAxesColumnIncreasing,
  Feather,
  FolderOpen,
  Lightbulb,
  Settings as SettingsIcon,
  Search as Glass,
  X,
} from "lucide-react";
import { isTauri } from "@tauri-apps/api/core";
import { ScrollMaterial, useScrollSurface } from "./ScrollMaterial";
import { Library } from "./Library";
import { Manuscript } from "./Editor";
import { Search, type Jump } from "./Search";
import { Stats } from "./Stats";
import { Outline } from "./Outline";
import { GoalNotice, GoalReadout, GoalsSheet, useGoals } from "./GoalsView";
import {
  SprintSheet,
  SprintSummary,
  SprintTimer,
  useSprint,
} from "./SprintView";
import { useFocusMode } from "./FocusMode";
import { ExportSheet } from "./ExportView";
import { BibleView, EntitySheet, useBible } from "./BibleView";
import { IdeasView } from "./IdeasView";
import { readingOrder } from "./chapters";
import { Settings, usePreferences } from "./Settings";
import { Draft, observeText } from "./drafts";
import { read } from "./files";
import {
  openProject,
  relocate,
  chapterFilename,
  roots,
  notes,
  manuscriptWords,
  parent,
  type Item,
  type Project,
} from "./projects";
import "./style.css";
type View =
  | "Write"
  | "Outline"
  | "Bible"
  | "Files"
  | "Projects"
  | "Ideas"
  | "Search"
  | "Stats"
  | "Settings";
// Views that belong to the open project and keep its files in the sidebar.
const projectViews: View[] = ["Write", "Outline", "Bible"];
function App() {
  const surface = useScrollSurface<HTMLElement>();
  const [projects, setProjects] = useState<Project[]>([]),
    [project, setProject] = useState<Project>(),
    [draft, setDraft] = useState<Draft>();
  const [folder, setFolder] = useState(""),
    [view, setView] = useState<View>("Projects"),
    [jump, setJump] = useState<Jump>(),
    [status, setStatus] = useState(""),
    [restoredNotice, setRestoredNotice] = useState(""),
    [error, setError] = useState("");
  const prefs = usePreferences();
  const [ready, setReady] = useState(false);
  const goals = useGoals(projects, ready);
  const [goalSheet, setGoalSheet] = useState<{ words?: number }>();
  async function openGoals() {
    const counts = project ? await manuscriptWords(project) : {};
    setGoalSheet({
      words: Object.values(counts).reduce((a, b) => a + b, 0),
    });
  }
  const showGoals = () => void openGoals().catch((e) => setError(String(e)));
  const sprint = useSprint(goals, projects, project);
  const [sprintSheet, setSprintSheet] = useState(false);
  const showSprint = () => setSprintSheet(true);
  const focus = useFocusMode(view === "Write" && !!draft);
  const [exporting, setExporting] = useState(false);
  // A restore reopens the same chapter; a new key makes the editor start from the restored text.
  const [restores, setRestores] = useState(0);
  const bible = useBible(project);
  // The story bible entry shown in a sheet; no id means a new entry.
  const [entitySheet, setEntitySheet] = useState<{ id?: string }>();
  const openEntity = (id: string) => setEntitySheet({ id });
  // An idea to open in the inbox, from a search result.
  const [ideaFocus, setIdeaFocus] = useState<{ id: string; nonce: number }>();
  const theme = prefs.theme.value;
  const current = useRef<Draft | undefined>(undefined),
    request = useRef(0);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  // The open chapter's live draft, or a fresh one read from disk for any other chapter.
  async function draftFor(p: Project, id: string) {
    const open = current.current;
    if (open && open.project.root === p.root && open.item.id === id)
      return open;
    const item = p.items.find((i) => i.id === id);
    if (!item) return undefined;
    const [body, list] = await Promise.all([
      read(p.root + "/" + item.path),
      notes(p, item.id),
    ]);
    return new Draft(
      p,
      item,
      body,
      list,
      () => {},
      (project, message) => {
        update(project);
        setError(message);
      },
    );
  }
  async function choose(p: Project, chosen: Item, j?: Jump) {
    const stamp = ++request.current;
    await current.current?.flush();
    const [body, list] = await Promise.all([
      read(p.root + "/" + chosen.path),
      notes(p, chosen.id),
    ]);
    if (stamp !== request.current) return;
    const next = new Draft(
      p,
      chosen,
      body,
      list,
      setStatus,
      (project, message) => {
        update(project);
        setError(message);
      },
    );
    next.restore();
    await next.flush();
    await observeText(next.project, next.item.id, next.body);
    if (stamp !== request.current) return;
    localStorage.setItem("chapter:" + p.root, chosen.id);
    current.current = next;
    setProject(next.project);
    setDraft(next);
    setJump(j);
    setFolder(parent(chosen.path));
    setView("Write");
    surface.element?.scrollTo({ top: 0 });
    setStatus("");
    setRestoredNotice("");
  }
  async function selectProject(p: Project) {
    const preferred = localStorage.getItem("chapter:" + p.root);
    const manuscripts = readingOrder(p.items, p.meta.order);
    const chapter =
      manuscripts.find((item) => item.id === preferred) ?? manuscripts[0];
    if (chapter) return choose(p, chapter);
    const stamp = ++request.current;
    await current.current?.flush();
    if (stamp !== request.current) return;
    current.current = undefined;
    setDraft(undefined);
    setJump(undefined);
    setFolder("");
    setProject(p);
    setView("Write");
    surface.element?.scrollTo({ top: 0 });
  }
  useEffect(() => {
    void (async () => {
      const loaded: Project[] = [];
      for (const root of await roots()) {
        try {
          loaded.push(await openProject(root));
        } catch (e) {
          setError(root + " · " + String(e));
        }
      }
      setReady(true);
      setProjects((existing) => {
        const byRoot = new Map(
          [...loaded, ...existing].map((p) => [p.root, p]),
        );
        return [...byRoot.values()].sort((a, b) =>
          a.meta.name.localeCompare(b.meta.name),
        );
      });
    })().catch((e) => setError(String(e)));
    const save = () => {
      void current.current?.flush().catch((e) => setError(String(e)));
    };
    window.addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", save);
    return () => {
      window.removeEventListener("pagehide", save);
      document.removeEventListener("visibilitychange", save);
    };
  }, []);
  function update(p: Project) {
    setProjects((prev) =>
      [...prev.filter((x) => x.root !== p.root), p].sort((a, b) =>
        a.meta.name.localeCompare(b.meta.name),
      ),
    );
    setProject(p);
  }
  async function renameChapter(value: string) {
    const active = current.current;
    if (!active) return;
    await active.flush();
    const next = await relocate(
      active.project,
      active.item,
      parent(active.item.path),
      chapterFilename(active.item.path, value),
    );
    const item = next.items.find((i) => i.id === active.item.id);
    if (!item) throw Error("Could not reopen the renamed chapter.");
    active.item = item;
    active.project = next;
    update(next);
  }
  async function navigate(v: View) {
    const stamp = ++request.current;
    await current.current?.flush();
    if (stamp !== request.current) return;
    setView(v);
    surface.element?.scrollTo({ top: 0 });
  }
  const nav = (mobile: boolean) => (
    <nav aria-label={mobile ? "Mobile navigation" : "Studio navigation"}>
      {(
        [
          ["Projects", FolderOpen],
          ["Write", BookOpen],
          ["Ideas", Lightbulb],
          ["Search", Glass],
          ["Stats", ChartNoAxesColumnIncreasing],
          ["Settings", SettingsIcon],
        ] as const
      )
        .filter(
          ([k]) => (mobile || k !== "Settings") && (k !== "Write" || !!project),
        )
        .map(([v, Icon]) => (
          <button
            aria-current={
              v === view ||
              (v === "Write" &&
                (view === "Files" || projectViews.includes(view)))
                ? "page"
                : undefined
            }
            key={v}
            onClick={() => void navigate(v).catch((e) => setError(String(e)))}
          >
            <Icon />
            {v}
          </button>
        ))}
    </nav>
  );
  const library = (
    <Library
      flush={() => current.current?.flush() ?? Promise.resolve()}
      projects={projects}
      p={view === "Projects" ? undefined : project}
      active={draft?.item.id}
      folder={folder}
      setFolder={setFolder}
      choose={choose}
      update={update}
      selectProject={selectProject}
      showError={setError}
      outline={{
        current: view === "Outline",
        open: () => void navigate("Outline").catch((e) => setError(String(e))),
      }}
      bible={{
        current: view === "Bible",
        open: () => void navigate("Bible").catch((e) => setError(String(e))),
      }}
      openEntry={(item) => {
        const found = bible.entities.find((e) => e.path === item.path);
        if (found) openEntity(found.id);
        else if (project)
          void choose(project, item).catch((e) => setError(String(e)));
      }}
      exportBook={() => setExporting(true)}
    />
  );
  return (
    <main
      style={prefs.style}
      className={"shell view-" + view}
      data-focus={focus.on && view === "Write"}
      data-chrome={focus.hidden ? "hidden" : "shown"}
      data-mac={isTauri() && navigator.userAgent.includes("Mac OS X")}
    >
      <aside className="sidebar">
        <div className="brand" data-tauri-drag-region>
          <Feather />
          Sonder
        </div>
        {nav(false)}
        {projectViews.includes(view) && project && (
          <section className="project-sidebar" aria-label="Project files">
            {library}
          </section>
        )}
        <button
          className="settings-link"
          aria-current={view === "Settings" ? "page" : undefined}
          onClick={() =>
            void navigate("Settings").catch((e) => setError(String(e)))
          }
        >
          <SettingsIcon />
          Settings
        </button>
      </aside>
      <section className="content" ref={surface.ref}>
        <div className="scroll-body">
          <header className="workspace-bar" data-tauri-drag-region>
            <ScrollMaterial />
            <span className="workspace-location" data-tauri-drag-region>
              {(view === "Files" || projectViews.includes(view)) && project ? (
                <>
                  <button
                    onClick={() =>
                      void navigate("Projects").catch((e) =>
                        setError(String(e)),
                      )
                    }
                  >
                    Projects
                  </button>
                  <span aria-hidden>/</span>
                  {view === "Write" && draft ? (
                    <>
                      <span>{project.meta.name}</span>
                      <span aria-hidden>/</span>
                      <strong>{draft.item.path}</strong>
                    </>
                  ) : view === "Outline" || view === "Bible" ? (
                    <>
                      <span>{project.meta.name}</span>
                      <span aria-hidden>/</span>
                      <strong>
                        {view === "Bible" ? "Story bible" : "Outline"}
                      </strong>
                    </>
                  ) : (
                    <strong>{project.meta.name}</strong>
                  )}
                </>
              ) : (
                <strong>{view}</strong>
              )}
            </span>
            <SprintTimer sprint={sprint} open={showSprint} />
            {projectViews.includes(view) && project && (
              <button
                className="mobile-files"
                onClick={() =>
                  void navigate("Files").catch((e) => setError(String(e)))
                }
              >
                <FolderOpen />
                Files
              </button>
            )}
            {view === "Files" && (
              <button
                onClick={() =>
                  void navigate("Write").catch((e) => setError(String(e)))
                }
              >
                Done
              </button>
            )}
          </header>
          {error && (
            <div role="alert" className="error">
              {error}
              <button aria-label="Dismiss error" onClick={() => setError("")}>
                <X />
              </button>
            </div>
          )}
          {view === "Write" && draft && (
            <Manuscript
              key={draft.project.root + draft.item.id + ":" + restores}
              draft={draft}
              rename={renameChapter}
              jump={jump}
              goal={<GoalReadout goals={goals} open={showGoals} />}
              onActivity={goals.add}
              openSprint={showSprint}
              status={status}
              restoredNotice={restoredNotice}
              entities={bible.entities}
              openEntity={openEntity}
              reload={(message) => {
                const open = current.current;
                if (!open) return;
                void choose(open.project, open.item)
                  .then(() => {
                    setRestores((n) => n + 1);
                    setRestoredNotice(message);
                  })
                  .catch((e) => setError(String(e)));
              }}
              focus={{
                on: focus.on,
                toggle: focus.toggle,
                dim: prefs.dim.value === "on",
                typewriter: prefs.typewriter.value === "on",
              }}
            />
          )}
          {view === "Write" && project && !draft && (
            <div className="view">
              <h1>{project.meta.name}</h1>
              <p>Create a chapter to start writing.</p>
            </div>
          )}
          {view === "Outline" && project && (
            <Outline
              project={project}
              update={update}
              choose={choose}
              showError={setError}
              today={goals.today}
              openGoals={showGoals}
              openExport={() => setExporting(true)}
              flush={() => current.current?.flush() ?? Promise.resolve()}
              characters={bible.entities.filter((e) => e.kind === "Character")}
              openEntity={openEntity}
              povOptions={[
                ...new Set(
                  Object.values(project.meta.outline)
                    .map((m) => m.pov)
                    .filter((v): v is string => !!v),
                ),
              ]}
            />
          )}
          {view === "Bible" && project && (
            <BibleView
              project={project}
              entities={bible.entities}
              draftFor={(id) => draftFor(project, id)}
              open={openEntity}
              create={() => setEntitySheet({})}
            />
          )}
          {view === "Search" && (
            <Search
              projects={projects}
              current={project}
              chapter={
                draft && draft.project.root === project?.root
                  ? draft.item
                  : undefined
              }
              choose={choose}
              draftFor={draftFor}
              openIdea={(id) => {
                setIdeaFocus({ id, nonce: Date.now() });
                void navigate("Ideas").catch((e) => setError(String(e)));
              }}
            />
          )}
          {view === "Ideas" && (
            <IdeasView
              projects={projects}
              focus={ideaFocus}
              draftFor={draftFor}
              filed={(p) => {
                // Filing into another project leaves the open project as it is.
                if (p.root === project?.root) {
                  update(p);
                  bible.reload();
                } else
                  setProjects((prev) =>
                    prev.map((x) => (x.root === p.root ? p : x)),
                  );
                // An idea added to the open chapter shows once the editor starts from the new text.
                if (current.current?.project.root === p.root)
                  setRestores((n) => n + 1);
              }}
              open={(p, item) =>
                void choose(p, item).catch((e) => setError(String(e)))
              }
            />
          )}
          {view === "Settings" && <Settings prefs={prefs} />}
          {view === "Stats" && (
            <Stats
              projects={projects}
              goals={goals}
              openGoals={showGoals}
              sprints={sprint.records}
            />
          )}
          {(view === "Projects" || view === "Files") && (
            <div className="view library-view">
              <h1>{view === "Projects" ? "Projects" : project?.meta.name}</h1>
              {library}
            </div>
          )}
        </div>
      </section>
      <GoalNotice goals={goals} />
      {goalSheet && (
        <GoalsSheet
          goals={goals}
          project={project}
          projectWords={goalSheet.words}
          update={update}
          close={() => setGoalSheet(undefined)}
        />
      )}
      {sprintSheet && (
        <SprintSheet sprint={sprint} close={() => setSprintSheet(false)} />
      )}
      <SprintSummary sprint={sprint} again={sprint.start} />
      {exporting && project && (
        <ExportSheet
          project={project}
          flush={() => current.current?.flush() ?? Promise.resolve()}
          close={() => setExporting(false)}
        />
      )}
      {entitySheet && project && (
        <EntitySheet
          project={project}
          entity={bible.entities.find((e) => e.id === entitySheet.id)}
          entities={bible.entities}
          draftFor={(id) => draftFor(project, id)}
          close={() => setEntitySheet(undefined)}
          openChapter={(item, name) => {
            setEntitySheet(undefined);
            void choose(project, item, { text: name, nonce: Date.now() }).catch(
              (e) => setError(String(e)),
            );
          }}
          saved={(p, id) => {
            update(p);
            bible.reload();
            setEntitySheet({ id });
          }}
          changed={() => setRestores((n) => n + 1)}
        />
      )}
      <div className="mobile-nav">
        <ScrollMaterial edge="bottom" />
        {nav(true)}
      </div>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
