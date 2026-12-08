import { useEffect, useState } from "react";
import { Sheet } from "./Dialog";
import type { Draft } from "./drafts";
import { Camera, RotateCcw } from "lucide-react";
import { SheetFooter } from "./ScrollMaterial";
import { listRevisions, revisionDirectory } from "./revisions";
import {
  listSnapshots,
  readVersion,
  restoreChapter,
  takeSnapshot,
} from "./restore";
import {
  snapshotFolder,
  versions as versionList,
  type Version,
} from "./snapshots";
import { chapterTitle } from "./projects";

type Part = { value: string; added?: boolean; removed?: boolean };
export function CompareEdits({
  draft,
  close,
  restored,
}: {
  draft: Draft;
  close: () => void;
  restored?: (message: string) => void;
}) {
  const [versions, setVersions] = useState<Version[]>(),
    [from, setFrom] = useState(""),
    [to, setTo] = useState("");
  const [fullChapter, setFullChapter] = useState(false);
  const [current, setCurrent] = useState(""),
    [parts, setParts] = useState<Part[]>(),
    [error, setError] = useState("");
  const [mode, setMode] = useState<"compare" | "name" | "confirm">("compare"),
    [name, setName] = useState(""),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [loads, setLoads] = useState(0);
  const root = draft.project.root,
    id = draft.item.id;
  useEffect(() => {
    let live = true;
    async function load() {
      await draft.flush();
      const [names, snapshots] = await Promise.all([
        listRevisions(revisionDirectory(root, id)),
        listSnapshots(root),
      ]);
      const list = versionList(names, snapshots, id);
      const body = draft.body;
      const latest = list[0]?.value;
      const previous =
        latest && (await readVersion(root, id, latest)) === body
          ? list[1]?.value
          : latest;
      if (live) {
        setCurrent(body);
        setVersions(list);
        setFrom((f) =>
          f && list.some((v) => v.value === f) ? f : (previous ?? latest ?? ""),
        );
      }
    }
    void load().catch((e) => {
      if (live) setError(String(e));
    });
    return () => {
      live = false;
    };
  }, [draft, root, id, loads]);
  useEffect(() => {
    if (!versions?.length) return;
    let live = true;
    const worker = new Worker(new URL("./compare.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = (e) => setParts(e.data);
    worker.onerror = (e) => setError(e.message);
    setError("");
    setParts(undefined);
    const load = (value: string) =>
      value ? readVersion(root, id, value) : Promise.resolve(current);
    void Promise.all([load(from), load(to)])
      .then(([before, after]) => {
        if (live) worker.postMessage({ before, after });
      })
      .catch((e) => {
        if (live) setError(String(e));
      });
    return () => {
      live = false;
      worker.terminate();
    };
  }, [versions, from, to, current, root, id]);
  const chosen = versions?.find((v) => v.value === from);
  async function snapshot() {
    setBusy(true);
    try {
      await draft.flush();
      const snap = await takeSnapshot(
        draft.project,
        name.trim(),
        [{ id, path: draft.item.path, body: draft.body }],
        "chapter",
      );
      setNotice("Saved snapshot “" + snap.name + "”.");
      setName("");
      setMode("compare");
      setFrom("snapshot:" + snapshotFolder(snap));
      setLoads((n) => n + 1);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function restore() {
    if (!chosen) return;
    setBusy(true);
    try {
      const text = await readVersion(root, id, chosen.value);
      const backup = await restoreChapter(draft, text, chosen.source);
      const message = backup
        ? "Restored " +
          chosen.source +
          ". To undo, restore the snapshot taken just before, in Compare edits."
        : "That version matches the current text.";
      if (restored) restored(message);
      else {
        setNotice(message);
        setMode("compare");
        setLoads((n) => n + 1);
      }
    } catch (e) {
      setError(String(e));
      setMode("compare");
    } finally {
      setBusy(false);
    }
  }
  if (mode === "name")
    return (
      <Sheet title="Take a snapshot" close={close}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && name.trim()) void snapshot();
          }}
        >
          <p className="setting-help">
            Keeps a copy of this chapter as it is now, to compare with or
            restore later. To keep every chapter at once, use Snapshot in the
            Outline.
          </p>
          <label>
            Name
            <input
              autoFocus
              required
              value={name}
              placeholder="Before the big rewrite"
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <SheetFooter>
            <button type="button" onClick={() => setMode("compare")}>
              Cancel
            </button>
            <button className="primary" disabled={busy || !name.trim()}>
              Save snapshot
            </button>
          </SheetFooter>
        </form>
      </Sheet>
    );
  if (mode === "confirm" && chosen)
    return (
      <Sheet title="Restore this version?" close={close} deliberate>
        <p>
          The text of {chapterTitle(draft.item.path)} becomes {chosen.source}.
          Sonder saves the current text as a snapshot first, so you can undo
          this from Compare edits. Notes stay with their passages; a note whose
          passage isn’t in that version keeps its excerpt.
        </p>
        {error && <p role="alert">{error}</p>}
        <SheetFooter>
          <button onClick={() => setMode("compare")} disabled={busy}>
            Cancel
          </button>
          <button
            className="primary"
            disabled={busy}
            onClick={() => void restore()}
          >
            {busy ? "Restoring…" : "Restore"}
          </button>
        </SheetFooter>
      </Sheet>
    );
  const hasLongContext = parts?.some(
    (p) => !p.added && !p.removed && p.value.length > 480,
  );
  function context(value: string, index: number) {
    if (fullChapter || value.length <= 480) return value;
    const head = index > 0 ? value.slice(0, 200) : "";
    const tail = index < (parts?.length ?? 0) - 1 ? value.slice(-200) : "";
    return (
      <span key={index}>
        {head}
        <span className="diff-gap" aria-label="Unchanged text omitted">
          {" "}
          …{" "}
        </span>
        {tail}
      </span>
    );
  }
  const options = versions?.map((v) => (
    <option key={v.value} value={v.value}>
      {v.label}
    </option>
  ));
  return (
    <Sheet title="Compare edits" close={close}>
      {versions?.length ? (
        <div className="revision-compare">
          <div className="from-row">
            <label>
              From
              <select
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                  setNotice("");
                }}
              >
                {options}
              </select>
            </label>
            <button
              aria-label="Restore the version chosen in From"
              disabled={!chosen}
              onClick={() => {
                setError("");
                setMode("confirm");
              }}
            >
              <RotateCcw />
              Restore
            </button>
          </div>
          <label>
            To
            <select value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">Current draft</option>
              {options}
            </select>
          </label>
          {parts &&
            (parts.some((p) => p.added || p.removed) ? (
              <>
                <small>
                  <ins>Added</ins> · <del>Removed</del>
                </small>
                {hasLongContext && (
                  <label className="diff-context">
                    <input
                      type="checkbox"
                      checked={fullChapter}
                      onChange={(e) => setFullChapter(e.target.checked)}
                    />{" "}
                    Show full chapter
                  </label>
                )}
                <div className="revision-text">
                  {parts.map((part, i) =>
                    part.added ? (
                      <ins key={i}>{part.value}</ins>
                    ) : part.removed ? (
                      <del key={i}>{part.value}</del>
                    ) : (
                      context(part.value, i)
                    ),
                  )}
                </div>
              </>
            ) : (
              <p>No text changes between these versions.</p>
            ))}
          {!parts && !error && <p role="status">Comparing…</p>}
        </div>
      ) : (
        !error && (
          <p>
            {versions
              ? "Your next saved edit will appear here."
              : "Loading revisions…"}
          </p>
        )
      )}
      {notice && (
        <p role="status" className="snapshot-notice">
          {notice}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <SheetFooter>
        <button
          onClick={() => {
            setError("");
            setMode("name");
          }}
        >
          <Camera />
          Take snapshot
        </button>
      </SheetFooter>
    </Sheet>
  );
}
