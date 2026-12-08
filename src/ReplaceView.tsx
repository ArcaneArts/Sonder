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
import { useWorker } from "./useWorker";

type Match = Span & ReturnType<typeof excerpt>;
export type Found = { id: string; path: string; matches: Match[] };
export const plural = (n: number, one: string, many = one + "s") =>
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
 * The scan, preview choices, apply and undo behind a replacement, shared by find and replace and
 * by renaming a story bible entry. Scans run in a worker; applying takes a snapshot first.
 */
export function useReplace({
  project,
  inScope,
  term,
  replacement,
  options,
  draftFor,
  changed,
}: {
  project: Project;
  inScope: Item[];
  term: string;
  replacement: string;
  options: ReplaceOptions;
  draftFor: (id: string) => Promise<Draft | undefined>;
  changed: () => void;
}) {
  const [found, setFound] = useState<Found[]>();
  const [left, setLeft] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [latest, setLatest] = useState<Snapshot>();
  const [round, setRound] = useState(0);
  const ask = useWorker(
    () =>
      new Worker(new URL("./replace.worker.ts", import.meta.url), {
        type: "module",
      }),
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
  const toggleAll = () =>
    setLeft(
      left.size
        ? new Set()
        : new Set(
            found?.flatMap((c) => c.matches.map((_, i) => c.id + ":" + i)),
          ),
    );

  // Says what happened; `done` is false when the preview was stale and nothing changed.
  async function apply(): Promise<{
    done: boolean;
    message: string;
    snapshot?: Snapshot;
  }> {
    if (!found) return { done: false, message: "" };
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
        setRound((n) => n + 1);
        return {
          done: false,
          message:
            "The text changed since this preview, so nothing was replaced. Check the matches again.",
        };
      }
      const results = new Map<string, Replaced>(
        r.chapters.map((c: Replaced & { id: string }) => [c.id, c]),
      );
      const snapshot = await replaceAcross(
        drafts.map((draft) => ({
          draft,
          result: results.get(draft.item.id)!,
        })),
        term,
        replacement,
      );
      const message =
        "Replaced " +
        plural(chosen, "match", "matches") +
        " in " +
        plural(chosenChapters, "chapter") +
        ".";
      changed();
      setRound((n) => n + 1);
      return { done: true, message, snapshot };
    } finally {
      setBusy(false);
    }
  }

  async function undo(snap = latest) {
    if (!snap) return "";
    setBusy(true);
    setError("");
    try {
      const { restored, missing } = await undoReplace(
        project.root,
        snap,
        draftFor,
      );
      changed();
      setRound((n) => n + 1);
      return (
        "Put back " +
        plural(restored, "chapter") +
        (restored === 1 ? " as it was" : " as they were") +
        " before replacing “" +
        snap.replace?.find +
        "”." +
        (missing
          ? " " +
            plural(missing, "chapter") +
            " from that replacement no longer " +
            (missing === 1 ? "exists" : "exist") +
            "."
          : "")
      );
    } finally {
      setBusy(false);
    }
  }

  return {
    found,
    total,
    chosen,
    chosenChapters,
    left,
    toggle,
    toggleAll,
    apply,
    undo,
    latest,
    busy,
    error,
    setError,
  };
}

// Every match with its context, grouped by chapter, each with a box to leave it out.
export function MatchList({
  found,
  left,
  toggle,
  replacement,
}: {
  found: Found[];
  left: Set<string>;
  toggle: (key: string, on: boolean) => void;
  replacement: string;
}) {
  return found.map((c) => (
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
                  {!left.has(key) && replacement && <ins>{replacement}</ins>}
                  {m.after}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </section>
  ));
}

export const manuscriptChapters = (project: Project) =>
  readingOrder(project.items, project.meta.order).filter(
    (i) => !i.folder && editable(i.path),
  );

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
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState("");
  const inScope = useMemo(
    () =>
      scope === "chapter" && chapter ? [chapter] : manuscriptChapters(project),
    [project, chapter, scope],
  );
  const r = useReplace({
    project,
    inScope,
    term,
    replacement,
    options,
    draftFor,
    changed,
  });
  // A result line belongs to the search it came from.
  useEffect(() => setMessage(""), [term, replacement, options, scope]);
  const setOption = (key: keyof ReplaceOptions, on: boolean) => {
    store(key === "caseSensitive" ? "replace.case" : "replace.whole", on);
    setOptions((o) => ({ ...o, [key]: on }));
  };
  const run = (work: () => Promise<string>) =>
    void work()
      .then(setMessage)
      .catch((e) => r.setError(String(e)))
      .finally(() => setConfirm(false));

  const undoable = r.latest?.replace && !r.latest.replace.undone && r.latest;
  const { found, total, chosen, chosenChapters, left } = r;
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
          <button onClick={() => run(() => r.undo())} disabled={r.busy}>
            Undo
          </button>
        </p>
      )}
      {message && (
        <p role="status" className="replace-done">
          {message}
        </p>
      )}
      {r.error && <p role="alert">{r.error}</p>}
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
                <button onClick={r.toggleAll}>
                  {left.size ? "Include all" : "Leave all out"}
                </button>
                <button
                  className="primary"
                  disabled={!chosen || r.busy}
                  onClick={() => setConfirm(true)}
                >
                  Replace {chosen ? chosen.toLocaleString() : ""}
                </button>
              </>
            )}
          </div>
          <MatchList
            found={found}
            left={left}
            toggle={r.toggle}
            replacement={replacement}
          />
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
            <button onClick={() => setConfirm(false)} disabled={r.busy}>
              Cancel
            </button>
            <button
              className="primary"
              disabled={r.busy}
              onClick={() => run(async () => (await r.apply()).message)}
            >
              {r.busy ? "Replacing…" : "Replace"}
            </button>
          </SheetFooter>
        </Sheet>
      )}
    </div>
  );
}
