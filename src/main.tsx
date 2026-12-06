import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BookOpen,
  ChartNoAxesColumnIncreasing,
  Feather,
  FolderOpen,
  Monitor,
  Search as Glass,
  X,
} from "lucide-react";
import { Library } from "./Library";
import { Manuscript } from "./Editor";
import { Search, type Jump } from "./Search";
import { Stats } from "./Stats";
import { Sheet } from "./Dialog";
import { Draft, observeText } from "./drafts";
import { read } from "./files";
import {
  openProject,
  roots,
  notes,
  editable,
  parent,
  type Item,
  type Project,
} from "./projects";
import "./style.css";
type View = "Write" | "Projects" | "Search" | "Stats";
function App() {
  const [projects, setProjects] = useState<Project[]>([]),
    [project, setProject] = useState<Project>(),
    [draft, setDraft] = useState<Draft>();
  const [folder, setFolder] = useState(""),
    [view, setView] = useState<View>("Write"),
    [jump, setJump] = useState<Jump>(),
    [status, setStatus] = useState(""),
    [error, setError] = useState("");
  const [theme, setTheme] = useState(
      () => localStorage.getItem("theme") || "system",
    ),
    [themeOpen, setThemeOpen] = useState(false);
  const current = useRef<Draft | undefined>(undefined),
    request = useRef(0);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("theme", theme);
  }, [theme]);
  async function choose(p: Project, i?: Item, j?: Jump) {
    const stamp = ++request.current;
    await current.current?.flush();
    const chosen = i || p.items.find((i) => !i.folder && editable(i.path));
    let next: Draft | undefined;
    if (chosen) {
      const [body, list] = await Promise.all([
        read(p.root + "/" + chosen.path),
        notes(p, chosen.id),
      ]);
      if (stamp !== request.current) return;
      next = new Draft(p, chosen, body, list, setStatus, (project, message) => {
        update(project);
        setError(message);
      });
      next.restore();
      await next.flush();
      await observeText(next.project, next.item.id, next.body);
    }
    if (stamp !== request.current) return;
    current.current = next;
    setProject(next?.project ?? p);
    setDraft(next);
    setJump(j);
    setFolder(chosen ? parent(chosen.path) : "");
    setView("Write");
    setStatus("");
    localStorage.setItem("current", p.root);
    localStorage.setItem("chapter:" + p.root, next?.item.id || "");
  }
  async function selectProject(p: Project) {
    await choose(
      p,
      p.items.find((i) => i.id === localStorage.getItem("chapter:" + p.root)),
    );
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
      setProjects(loaded);
      const p =
        loaded.find((x) => x.root === localStorage.getItem("current")) ||
        loaded[0];
      if (p) await selectProject(p);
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
  async function navigate(v: View) {
    await current.current?.flush();
    setView(v);
  }
  const nav = (mobile: boolean) => (
    <nav aria-label={mobile ? "Mobile navigation" : "Studio navigation"}>
      {(
        [
          ["Write", BookOpen],
          ["Projects", FolderOpen],
          ["Search", Glass],
          ["Stats", ChartNoAxesColumnIncreasing],
        ] as const
      )
        .filter(([k]) => mobile || k !== "Projects")
        .map(([v, Icon]) => (
          <button
            aria-current={v === view ? "page" : undefined}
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
      p={project}
      active={draft?.item.id}
      folder={folder}
      setFolder={setFolder}
      choose={choose}
      update={update}
      selectProject={selectProject}
      showError={setError}
    />
  );
  return (
    <main className={"shell view-" + view}>
      <aside className="sidebar">
        <div className="brand">
          <Feather />
          Sonder
        </div>
        {nav(false)}
        <div className="tree">{library}</div>
        <button className="theme" onClick={() => setThemeOpen(true)}>
          <Monitor />
          Appearance
        </button>
      </aside>
      <section className="content">
        <div className="mobile-header">
          <span className="brand">
            <Feather />
            Sonder
          </span>
          <button aria-label="Appearance" onClick={() => setThemeOpen(true)}>
            <Monitor />
          </button>
        </div>
        {error && (
          <div role="alert" className="error">
            {error}
            <button aria-label="Dismiss error" onClick={() => setError("")}>
              <X />
            </button>
          </div>
        )}
        {view === "Write" &&
          (draft ? (
            <Manuscript
              key={draft.project.root + draft.item.id + ":" + request.current}
              draft={draft}
              jump={jump}
            />
          ) : (
            <div className="view empty">
              <Feather size={40} />
              <h1>{project?.meta.name || "Your writing desk"}</h1>
              <p>
                {project
                  ? "Choose or create a chapter."
                  : "Create a project to begin your first chapter."}
              </p>
              <div className="empty-library">{library}</div>
            </div>
          ))}
        {view === "Search" && (
          <Search projects={projects} current={project} choose={choose} />
        )}
        {view === "Stats" && <Stats projects={projects} />}
        {view === "Projects" && (
          <div className="view">
            <h1>Projects</h1>
            {library}
          </div>
        )}
        {view === "Write" && status && (
          <output className="save-state">{status}</output>
        )}
      </section>
      <div className="mobile-nav">{nav(true)}</div>
      {themeOpen && (
        <Sheet title="Appearance" close={() => setThemeOpen(false)}>
          <div className="choices">
            {["system", "dark", "light"].map((v) => (
              <button
                aria-pressed={v === theme}
                key={v}
                onClick={() => {
                  setTheme(v);
                  setThemeOpen(false);
                }}
              >
                {v[0].toUpperCase() + v.slice(1)}
                {v === theme ? " ✓" : ""}
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
