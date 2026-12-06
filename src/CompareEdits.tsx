import { useEffect, useState } from "react";
import { Sheet } from "./Dialog";
import type { Draft } from "./drafts";
import { listRevisions, readRevision, revisionDirectory } from "./revisions";

type Part = { value: string; added?: boolean; removed?: boolean };
export function CompareEdits({
  draft,
  close,
}: {
  draft: Draft;
  close: () => void;
}) {
  const [versions, setVersions] = useState<string[]>(),
    [from, setFrom] = useState(""),
    [to, setTo] = useState("");
  const [fullChapter, setFullChapter] = useState(false);
  const [current, setCurrent] = useState(""),
    [parts, setParts] = useState<Part[]>(),
    [error, setError] = useState("");
  const dir = revisionDirectory(draft.project.root, draft.item.id);
  useEffect(() => {
    let live = true;
    async function load() {
      await draft.flush();
      const names = await listRevisions(dir);
      const body = draft.body;
      const latest = names[0];
      const previous =
        latest && (await readRevision(dir, latest)) === body
          ? names[1]
          : latest;
      if (live) {
        setCurrent(body);
        setVersions(names);
        setFrom(previous ?? latest ?? "");
      }
    }
    void load().catch((e) => {
      if (live) setError(String(e));
    });
    return () => {
      live = false;
    };
  }, [draft, dir]);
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
    const load = (name: string) =>
      name ? readRevision(dir, name) : Promise.resolve(current);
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
  }, [versions, from, to, current, dir]);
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
  const options = versions?.map((name, i) => (
    <option key={name} value={name}>
      {versions.length - i} ·{" "}
      {new Date(Number(name.slice(0, 13))).toLocaleString()}{" "}
      {name.endsWith(".md") ? "· Before editing" : ""}
    </option>
  ));
  return (
    <Sheet title="Compare edits" close={close}>
      {versions?.length ? (
        <div className="revision-compare">
          <label>
            From
            <select value={from} onChange={(e) => setFrom(e.target.value)}>
              {options}
            </select>
          </label>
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
      {error && <p role="alert">{error}</p>}
    </Sheet>
  );
}
