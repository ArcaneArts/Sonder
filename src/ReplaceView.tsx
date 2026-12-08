import { useEffect, useMemo, useRef, useState } from "react";
import { Sheet } from "./Dialog";
import { SheetFooter } from "./ScrollMaterial";
import { chapterTitle, editable, type Item, type Project } from "./projects";
import type { Draft } from "./drafts";
import type { ReplaceOptions, Span, excerpt } from "./replace";
import {
  listSnapshots,
  replaceAcross,
  undoReplace,
  type Replaced,
} from "./restore";
import type { Snapshot } from "./snapshots";
import { readingOrder } from "./chapters";

type Match = Span & ReturnType<typeof excerpt>;
type Found = { id: string; path: string; matches: Match[] };
const plural = (n: number, one: string, many = one + "s") =>
  n.toLocaleString() + " " + (n === 1 ? one : many);
const when = (time: number) =>
  new Date(time).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
const stored = (key: string) => {
  try {
    return localStorage.getItem(key) === "on";
  } catch {
    return false;
  }
};
const store = (key: string, on: boolean) => {
  try {
    localStorage.setItem(key, on ? "on" : "off");
  } catch {
    // The option only resets next time.
  }
};

/*
 * Replace across the open project or chapter. The preview lists every match with its context;
 * each can be left out. Applying takes a snapshot first, so the batch can be undone here.
 */
export function ReplacePanel({
  project,
  chapter,
  term,
  draftFor,
  changed,
}: {
  project: Project;
  chapter?: Item;
  term: string;
  draftFor: (id: string) => Promise<Draft | undefined>;
  changed: () => void;
}) {
  const [replacement, setReplacement] = useState(
    () => sessionStorage.getItem("last-replacement") ?? "",
  );
  const [options, setOptions] = useState<ReplaceOptions>(() => ({
    caseSensitive: stored("replace.case"),
    wholeWord: stored("replace.whole"),
  }));
  const [scope, setScope] = useState<"project" | "chapter">("project");
  const [found, setFound] = useState<Found[]>();
  const [left, setLeft] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [latest, setLatest] = useState<Snapshot>();
  const [round, setRound] = useState(0);
  const worker = useRef<Worker | null>(null);
  const pending = useRef(new Map<number, (data: any) => void>());
  const next = useRef(0);

  useEffect(() => {
    const w = new Worker(new URL("./replace.worker.ts", import.meta.url), {
      type: "module",
    });
    w.onmessage = (e) => {
      pending.current.get(e.data.id)?.(e.data);
      pending.current.delete(e.data.id);
    };
    w.onerror = (e) => setError(e.message);
    worker.current = w;
    return () => w.terminate();
  }, []);
  const ask = (body: object) =>
    new Promise<any>((resolve, reject) => {
      const id = ++next.current;
      pending.current.set(id, (data) =>
        data.error ? reject(Error(data.error)) : resolve(data),
      );
      worker.current?.postMessage({ id, ...body });
    });

  const inScope = useMemo(
    () =>
      scope === "chapter" && chapter
        ? [chapter]
        : readingOrder(project.items, project.meta.order).filter(
            (i) => !i.folder && editable(i.path),
          ),
    [project, chapter, scope],
  );

  // Chapter text read once per panel and batch, so typing in the field doesn't reread the project.
  const texts = useRef({ round: -1, bodies: new Map<string, string>() });
  async function load() {
    if (texts.current.round !== round)
      texts.current = { round, bodies: new Map() };
    const { bodies } = texts.current;
    const rows: { id: string; body: string }[] = [];
    for (const i of inScope) {
      if (!bodies.has(i.id)) {
        const d = await draftFor(i.id);
        if (d) bodies.set(i.id, d.body);
      }
      const body = bodies.get(i.id);
      if (body !== undefined) rows.push({ id: i.id, body });
    }
    return rows;
  }

  // A result line belongs to the search it came from.
  useEffect(() => setMessage(""), [term, replacement, options, scope]);
  // Scan again whenever what to find, how, or where changes, and after each batch.
  useEffect(() => {
    if (!term.trim()) {
      setFound(undefined);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      load()
        .then((chapters) => ask({ kind: "scan", term, options, chapters }))
        .then((r) => {
          if (!live) return;
          const paths = new Map(inScope.map((i) => [i.id, i.path]));
          setFound(
            r.chapters.map((c: Omit<Found, "path">) => ({
              ...c,
              path: paths.get(c.id) ?? "",
            })),
          );
          setLeft(new Set());
        })
        .catch((e) => live && setError(String(e)));
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [term, options, inScope, round]);

  useEffect(() => {
    let live = true;
    listSnapshots(project.root)
      .then((list) => live && setLatest(list.find((s) => s.replace)))
      .catch((e) => live && setError(String(e)));
    return () => {
      live = false;
    };
  }, [project.root, round]);

  const total = found?.reduce((n, c) => n + c.matches.length, 0) ?? 0;
  const chosen = total - left.size;
  const chosenChapters =
    found?.filter((c) => c.matches.some((_, i) => !left.has(c.id + ":" + i)))
      .length ?? 0;
  const toggle = (key: string, on: boolean) =>
    setLeft((prev) => {
      const nextSet = new Set(prev);
      if (on) nextSet.delete(key);
      else nextSet.add(key);
      return nextSet;
    });
  const setOption = (key: keyof ReplaceOptions, on: boolean) => {
    store(key === "caseSensitive" ? "replace.case" : "replace.whole", on);
    setOptions((o) => ({ ...o, [key]: on }));
  };

  async function apply() {
    if (!found) return;
    setBusy(true);
    setError("");
    try {
      const drafts: Draft[] = [];
      for (const c of found) {
        const d = await draftFor(c.id);
        if (d) drafts.push(d);
      }
      for (const d of drafts) await d.flush();
      const r = await ask({
        kind: "apply",
        term,
        replacement,
        options,
        chapters: drafts.map((d) => ({
          id: d.item.id,
          body: d.body,
          notes: d.notes,
          chosen: found
            .find((c) => c.id === d.item.id)!
            .matches.flatMap((_, i) =>
              left.has(d.item.id + ":" + i) ? [] : [i],
            ),
        })),
      });
      // The replacement used the text as it is now; if that moved since the preview, show it again.
      const moved = r.chapters.some(
        (c: { id: string; matches: string[] }) =>
          c.matches.join() !==
          found
            .find((f) => f.id === c.id)
            ?.matches.map((m) => m.from + ":" + m.to)
            .join(),
      );
      if (moved || drafts.length !== found.length) {
        setMessage(
          "The text changed since this preview, so nothing was replaced. Check the matches again.",
        );
        setRound((n) => n + 1);
        return;
      }
      const results = new Map<string, Replaced>(
        r.chapters.map((c: Replaced & { id: string }) => [c.id, c]),
      );
      await replaceAcross(
        drafts.map((draft) => ({
          draft,
          result: results.get(draft.item.id)!,
        })),
        term,
        replacement,
      );
      setMessage(
        "Replaced " +
          plural(chosen, "match", "matches") +
          " in " +
          plural(chosenChapters, "chapter") +
          ".",
      );
      changed();
      setRound((n) => n + 1);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  }

  async function undo() {
    if (!latest) return;
    setBusy(true);
    setError("");
    try {
      const { restored, missing } = await undoReplace(
        project.root,
        latest,
        draftFor,
      );
      setMessage(
        "Put back " +
          plural(restored, "chapter") +
          (restored === 1 ? " as it was" : " as they were") +
          " before replacing “" +
          latest.replace?.find +
          "”." +
          (missing
            ? " " +
              plural(missing, "chapter") +
              " from that replacement no longer " +
              (missing === 1 ? "exists" : "exist") +
              "."
            : ""),
      );
      changed();
      setRound((n) => n + 1);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  const undoable = latest?.replace && !latest.replace.undone && latest;
  return (
    <div className="replace-panel">
      <div className="replace-fields">
        <label className="query">
          <input
            aria-label="Replace with"
            placeholder="Replace with"
            value={replacement}
            onChange={(e) => {
              setReplacement(e.target.value);
              sessionStorage.setItem("last-replacement", e.target.value);
            }}
          />
        </label>
        <select
          aria-label="Replace in"
          value={scope}
          onChange={(e) => setScope(e.target.value as "project" | "chapter")}
        >
          <option value="project">This project</option>
          {chapter && (
            <option value="chapter">{chapterTitle(chapter.path)}</option>
          )}
        </select>
      </div>
      <div className="replace-options">
        <label className="check">
          <input
            type="checkbox"
            checked={options.caseSensitive}
            onChange={(e) => setOption("caseSensitive", e.target.checked)}
          />
          Match case
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={options.wholeWord}
            onChange={(e) => setOption("wholeWord", e.target.checked)}
          />
          Whole words
        </label>
      </div>
      <p className="setting-help">
        Replaces text in chapters. Notes and file names stay as they are.
      </p>
      {undoable && (
        <p className="replace-last">
          <span>
            Last replacement: “{undoable.replace!.find}” → “
            {undoable.replace!.with}”,{" "}
            {plural(undoable.replace!.count, "match", "matches")},{" "}
            {when(undoable.created)}.
          </span>
          <button onClick={() => void undo()} disabled={busy}>
            Undo
          </button>
        </p>
      )}
      {message && (
        <p role="status" className="replace-done">
          {message}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {found && term.trim() && (
        <>
          <div className="replace-summary">
            <span>
              {total
                ? plural(total, "match", "matches") +
                  " in " +
                  plural(found.length, "chapter") +
                  (left.size ? " · " + chosen.toLocaleString() + " chosen" : "")
                : scope === "chapter"
                  ? "No matches in this chapter."
                  : "No matches in this project."}
            </span>
            {total > 0 && (
              <>
                <button
                  onClick={() =>
                    setLeft(
                      left.size
                        ? new Set()
                        : new Set(
                            found.flatMap((c) =>
                              c.matches.map((_, i) => c.id + ":" + i),
                            ),
                          ),
                    )
                  }
                >
                  {left.size ? "Include all" : "Leave all out"}
                </button>
                <button
                  className="primary"
                  disabled={!chosen || busy}
                  onClick={() => setConfirm(true)}
                >
                  Replace {chosen ? chosen.toLocaleString() : ""}
                </button>
              </>
            )}
          </div>
          {found.map((c) => (
            <section key={c.id} className="match-group">
              <h3>
                {chapterTitle(c.path)} <small>{c.path}</small>
              </h3>
              <ul>
                {c.matches.map((m, i) => {
                  const key = c.id + ":" + i;
                  return (
                    <li key={key}>
                      <label className="match-row">
                        <input
                          type="checkbox"
                          checked={!left.has(key)}
                          onChange={(e) => toggle(key, e.target.checked)}
                        />
                        <span>
                          {m.before}
                          <del>{m.match}</del>
                          {!left.has(key) && replacement && (
                            <ins>{replacement}</ins>
                          )}
                          {m.after}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </>
      )}
      {confirm && (
        <Sheet
          title={"Replace " + plural(chosen, "match", "matches") + "?"}
          close={() => setConfirm(false)}
          deliberate
        >
          <p>
            “{term}” {replacement ? <>becomes “{replacement}”</> : "is deleted"}{" "}
            in {plural(chosenChapters, "chapter")} of {project.meta.name}.
            Sonder saves a snapshot of{" "}
            {chosenChapters === 1 ? "that chapter" : "those chapters"} first, so
            you can undo the whole replacement here.
          </p>
          <SheetFooter>
            <button onClick={() => setConfirm(false)} disabled={busy}>
              Cancel
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() => void apply()}
            >
              {busy ? "Replacing…" : "Replace"}
            </button>
          </SheetFooter>
        </Sheet>
      )}
    </div>
  );
}
