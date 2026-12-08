import { useState, useEffect, useRef } from "react";
import { Search as Glass, Replace as ReplaceIcon } from "lucide-react";
import { ReplacePanel } from "./ReplaceView";
import type { Draft } from "./drafts";
import { manuscriptText } from "./manuscript";
import { read } from "./files";
import { editable, notes, type Project, type Item } from "./projects";
import { loadIdeas } from "./ideaStore";
import { when } from "./ideas";
// Ideas in the inbox are indexed under this root, so a project scope leaves them out.
const ideaRoot = "idea:";
export type Jump = {
  text: string;
  occurrence?: number;
  note?: string;
  nonce: number;
};
type Row = [string, string, string, string, string, number];
export function Search({
  projects,
  current,
  chapter,
  choose,
  draftFor,
  openIdea,
}: {
  projects: Project[];
  current?: Project;
  // The chapter open in the current project, if any.
  chapter?: Item;
  choose: (p: Project, i: Item, j: Jump) => Promise<void>;
  draftFor: (p: Project, id: string) => Promise<Draft | undefined>;
  openIdea: (id: string) => void;
}) {
  const [term, setTerm] = useState(
      () => sessionStorage.getItem("last-search") || "",
    ),
    [scope, setScope] = useState(""),
    [rows, setRows] = useState<Row[]>([]),
    [error, setError] = useState(""),
    [ready, setReady] = useState(false),
    [replacing, setReplacing] = useState(
      () => !!current && sessionStorage.getItem("replace-open") === "on",
    ),
    [indexed, setIndexed] = useState(0);
  const worker = useRef<Worker | null>(null),
    sequence = useRef(0);
  useEffect(() => {
    let live = true;
    const w = new Worker(new URL("./indexer.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.current = w;
    w.onerror = (e) => setError(e.message);
    w.onmessage = (e) => {
      if (e.data.error) setError(e.data.error);
      else if (e.data.id === sequence.current) setRows(e.data.rows);
    };
    void (async () => {
      const data: Row[] = [];
      for (const p of projects) {
        for (const i of p.items) {
          if (!editable(i.path) || i.folder) continue;
          const base = [p.root, i.id, i.path] as const;
          data.push([...base, i.path, "", -1]);
          let offset = 0;
          for (const line of manuscriptText(
            await read(p.root + "/" + i.path),
          ).split("\n")) {
            if (line.trim()) data.push([...base, line, "", offset]);
            offset += line.length + 1;
          }
          for (const n of await notes(p, i.id))
            data.push([...base, [n.tag, n.text, n.quote].join(" · "), n.id, 0]);
        }
      }
      for (const idea of await loadIdeas()) {
        const base = [ideaRoot, idea.id, when(idea.at)] as const;
        if (idea.tags.length)
          data.push([...base, idea.tags.map((t) => "#" + t).join(" "), "", 0]);
        for (const line of idea.text.split("\n"))
          if (line.trim()) data.push([...base, line, "", 0]);
      }
      if (live) {
        w.postMessage({ kind: "replace", rows: data });
        setReady(true);
      }
    })().catch((e) => setError(String(e)));
    return () => {
      live = false;
      w.terminate();
      setReady(false);
    };
  }, [projects, indexed]);
  useEffect(() => {
    sequence.current++;
    if (!term.trim()) {
      setRows([]);
      return;
    }
    if (ready)
      worker.current?.postMessage({
        kind: "query",
        term: term.trim(),
        root: scope,
        id: sequence.current,
      });
  }, [term, scope, ready]);
  return (
    <div className="view">
      <h1>Search</h1>
      <div className="filters">
        <label className="query">
          <Glass />
          <input
            type="search"
            aria-label="Search manuscripts, notes and ideas"
            placeholder="Search manuscripts, notes and ideas"
            autoFocus
            value={term}
            onChange={(e) => {
              setTerm(e.target.value);
              sessionStorage.setItem("last-search", e.target.value);
            }}
          />
        </label>
        {!replacing && (
          <select
            aria-label="Search scope"
            value={scope}
            onChange={(e) => setScope(e.target.value)}
          >
            <option value="">All projects</option>
            {current && <option value={current.root}>This project</option>}
          </select>
        )}
        {current && (
          <button
            aria-pressed={replacing}
            onClick={() => {
              sessionStorage.setItem("replace-open", replacing ? "off" : "on");
              setReplacing(!replacing);
            }}
          >
            <ReplaceIcon />
            Replace
          </button>
        )}
      </div>
      {replacing && current && (
        <ReplacePanel
          key={current.root}
          project={current}
          chapter={chapter}
          term={term}
          draftFor={(id) => draftFor(current, id)}
          changed={() => setIndexed((n) => n + 1)}
        />
      )}
      {error && <p role="alert">{error}</p>}
      {term && !replacing && (
        <small>
          {ready
            ? (rows.length === 250 ? "First 250" : rows.length) + " results"
            : "Indexing manuscripts…"}
        </small>
      )}
      {!replacing && (
        <div className="results">
          {rows.map(([root, id, path, passage, note, pos], n) => {
            if (root === ideaRoot)
              return (
                <button key={n} onClick={() => openIdea(id)}>
                  <small>Ideas / {path}</small>
                  <span>{passage}</span>
                </button>
              );
            const p = projects.find((x) => x.root === root),
              i = p?.items.find((x) => x.id === id);
            if (!p || !i) return null;
            return (
              <button
                key={n}
                onClick={() =>
                  void choose(p, i, {
                    text: term.trim(),
                    note: note || undefined,
                    occurrence: Math.max(0, pos),
                    nonce: Date.now(),
                  }).catch((e) => setError(String(e)))
                }
              >
                <small>
                  {p.meta.name} / {path}
                </small>
                <span>{passage}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
