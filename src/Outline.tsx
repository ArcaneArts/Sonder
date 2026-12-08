import { useEffect, useMemo, useState } from "react";
import { Camera, FileOutput, Pencil } from "lucide-react";
import { NameDialog } from "./Dialog";
import { listSnapshots, snapshotProject } from "./restore";
import type { Snapshot } from "./snapshots";
import { Sheet } from "./Dialog";
import { SheetFooter } from "./ScrollMaterial";
import { useReorder } from "./Reorder";
import { paceText } from "./GoalsView";
import { read } from "./files";
import { words } from "./activity";
import { manuscriptText } from "./manuscript";
import type { Entity } from "./bible";
import {
  folderKey,
  parentOf,
  placeAmong,
  progress,
  readingOrder,
  statuses,
  tree,
  type ChapterMeta,
  type Status,
} from "./chapters";
import {
  chapterTitle,
  saveChapterMeta,
  saveOrder,
  type Item,
  type Project,
} from "./projects";
import { when } from "./ideas";

const number = (n: number) => Intl.NumberFormat().format(n);
// Ideas stay neutral; the three working states use the validated chart hues.
export const statusColor: Record<Status | "None", string> = {
  None: "var(--hover)",
  Idea: "var(--viz-idle)",
  Drafting: "var(--viz-1)",
  Revising: "var(--viz-2)",
  Done: "var(--viz-3)",
};

export function Outline({
  project: p,
  update,
  choose,
  showError,
  povOptions = [],
  characters = [],
  openEntity,
  today,
  openGoals,
  openExport,
  flush,
}: {
  project: Project;
  update: (p: Project) => void;
  choose: (p: Project, item: Item) => Promise<void>;
  showError: (s: string) => void;
  povOptions?: string[];
  // Story bible characters, offered as points of view and shown by their current name.
  characters?: Entity[];
  openEntity?: (id: string) => void;
  today: string;
  openGoals: () => void;
  openExport: () => void;
  flush: () => Promise<void>;
}) {
  const chapters = useMemo(
    () => readingOrder(p.items, p.meta.order),
    [p.items, p.meta.order],
  );
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [editing, setEditing] = useState<Item>();
  const [naming, setNaming] = useState(false);
  const [latest, setLatest] = useState<Snapshot | null>();
  useEffect(() => {
    let live = true;
    listSnapshots(p.root)
      .then((all) => live && setLatest(all.find((s) => !s.automatic) ?? null))
      .catch((e) => showError(String(e)));
    return () => {
      live = false;
    };
  }, [p.root]);
  useEffect(() => {
    let live = true;
    void (async () => {
      const next: Record<string, number> = {};
      for (const c of chapters)
        next[c.id] = words(manuscriptText(await read(p.root + "/" + c.path)));
      if (live) setCounts(next);
    })().catch((e) => showError(String(e)));
    return () => {
      live = false;
    };
  }, [chapters, p.root]);
  const groups = useMemo(() => {
    const map = new Map<string, Item[]>();
    for (const c of chapters) {
      const folder = parentOf(c.path);
      map.set(folder, [...(map.get(folder) ?? []), c]);
    }
    return [...map];
  }, [chapters]);
  async function reorder(group: string, id: string, index: number) {
    const siblings = (tree(p.items, p.meta.order).get(group) ?? []).map(
      (i) => i.id,
    );
    const visible = chapters
      .filter((c) => parentOf(c.path) === group)
      .map((c) => c.id);
    update(
      await saveOrder(
        p,
        folderKey(p.items, group),
        placeAmong(siblings, visible, id, index),
      ),
    );
  }
  const sorter = useReorder({
    move: (group, id, index) =>
      void reorder(group, id, index).catch((e) => showError(String(e))),
    hold: (id) => setEditing(chapters.find((c) => c.id === id)),
  });
  async function change(id: string, value: ChapterMeta) {
    update(await saveChapterMeta(p, id, value));
  }
  const { counts: byStatus, done, total } = progress(chapters, p.meta.outline);
  const totalWords = chapters.reduce((n, c) => n + (counts[c.id] ?? 0), 0);
  const ready = chapters.every((c) => counts[c.id] !== undefined);
  let position = 0;
  return (
    <div className="view outline">
      <div className="view-heading">
        <h1>Outline</h1>
        <div className="view-actions">
          <button onClick={() => setNaming(true)}>
            <Camera />
            Snapshot
          </button>
          <button onClick={openExport}>
            <FileOutput />
            Export
          </button>
        </div>
      </div>
      {naming && (
        <NameDialog
          title="Snapshot the whole project"
          label="Name"
          action="Save snapshot"
          close={() => setNaming(false)}
          submit={async (name) => {
            await flush();
            setLatest(await snapshotProject(p, name.trim()));
          }}
        />
      )}
      <section className="book-progress" aria-label="Book progress">
        <p>
          <strong>
            {done} of {total}
          </strong>{" "}
          {total === 1 ? "chapter" : "chapters"} done
          {ready && <> · {number(totalWords)} words</>}
        </p>
        {latest !== undefined && (
          <p className="snapshot-line">
            {latest
              ? "Latest snapshot: " +
                latest.name +
                ", " +
                new Date(latest.created).toLocaleString(undefined, {
                  dateStyle: "medium",
                  timeStyle: "short",
                }) +
                (latest.scope === "chapter"
                  ? " (one chapter)"
                  : latest.scope === "chapters"
                    ? " (" + latest.chapters.length + " chapters)"
                    : "")
              : "No snapshots yet. A snapshot keeps a copy of every chapter to compare with or restore later."}
          </p>
        )}
        {ready && (
          <p className="target-line">
            {p.meta.target
              ? paceText(p.meta.target, totalWords, today)
              : "No length target yet."}{" "}
            <button onClick={openGoals}>
              {p.meta.target ? "Edit target" : "Set a target"}
            </button>
          </p>
        )}
        <div
          className="status-bar"
          role="img"
          aria-label={statuses
            .map((s) => byStatus[s] + " " + s)
            .concat(byStatus.None ? [byStatus.None + " without a status"] : [])
            .join(", ")}
        >
          {(["Done", "Revising", "Drafting", "Idea", "None"] as const).map(
            (s) =>
              byStatus[s] > 0 && (
                <i
                  key={s}
                  style={{
                    flexGrow: byStatus[s],
                    background: statusColor[s],
                  }}
                />
              ),
          )}
        </div>
        <div className="status-legend">
          {statuses.map((s) => (
            <small key={s}>
              <i style={{ background: statusColor[s] }} />
              {s} {byStatus[s]}
            </small>
          ))}
        </div>
      </section>
      {!chapters.length && <p>Create a chapter to start your outline.</p>}
      <div className="outline-list stagger" key={p.root}>
        {groups.map(([folder, rows]) => (
          <section key={folder} aria-label={folder || p.meta.name}>
            {folder && <h2>{folder}</h2>}
            {rows.map((c) => {
              const meta = p.meta.outline[c.id] ?? {};
              const n = ++position;
              return (
                <div
                  key={c.id}
                  className="outline-row"
                  style={{ "--i": n - 1 } as React.CSSProperties}
                  {...sorter.row(folder, c.id, chapterTitle(c.path))}
                >
                  <span className="outline-number" aria-hidden>
                    {n}
                  </span>
                  <div className="outline-main">
                    <button
                      className="outline-title"
                      onClick={() =>
                        void choose(p, c).catch((e) => showError(String(e)))
                      }
                    >
                      {chapterTitle(c.path)}
                    </button>
                    <p className={meta.synopsis ? "" : "placeholder"}>
                      {meta.synopsis || "No synopsis yet"}
                    </p>
                    <small>
                      {(() => {
                        const character = characters.find(
                          (e) => e.id === meta.povId,
                        );
                        const pov = character?.name ?? meta.pov;
                        const length =
                          counts[c.id] !== undefined &&
                          number(counts[c.id]) +
                            (counts[c.id] === 1 ? " word" : " words");
                        return (
                          <>
                            {pov &&
                              (character && openEntity ? (
                                <button
                                  data-no-drag
                                  className="link-button"
                                  onClick={() => openEntity(character.id)}
                                >
                                  POV {pov}
                                </button>
                              ) : (
                                "POV " + pov
                              ))}
                            {pov && length && " · "}
                            {length}
                            {meta.captured &&
                              (pov || length ? " · " : "") +
                                "From an idea written " +
                                when(meta.captured)}
                          </>
                        );
                      })()}
                    </small>
                  </div>
                  <label className="outline-status" data-no-drag>
                    <i
                      style={{ background: statusColor[meta.status ?? "None"] }}
                    />
                    <select
                      aria-label={"Status of " + chapterTitle(c.path)}
                      value={meta.status ?? ""}
                      onChange={(e) =>
                        void change(c.id, {
                          ...meta,
                          status: (e.target.value || undefined) as
                            Status | undefined,
                        }).catch((err) => showError(String(err)))
                      }
                    >
                      <option value="">No status</option>
                      {statuses.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </label>
                  <button
                    data-no-drag
                    title="Edit details"
                    aria-label={"Edit details for " + chapterTitle(c.path)}
                    onClick={() => setEditing(c)}
                  >
                    <Pencil />
                  </button>
                </div>
              );
            })}
          </section>
        ))}
      </div>
      {sorter.announcer}
      {chapters.length > 1 && (
        <>
          <small className="outline-hint pointer-hint fine">
            Drag a chapter to reorder it, or focus it and press Alt with the
            arrow keys.
          </small>
          <small className="outline-hint pointer-hint touch">
            Touch and hold a chapter, then drag it to a new place.
          </small>
        </>
      )}
      {editing && (
        <ChapterDetails
          title={chapterTitle(editing.path)}
          meta={p.meta.outline[editing.id] ?? {}}
          povOptions={povOptions}
          characters={characters}
          close={() => setEditing(undefined)}
          save={(value) => change(editing.id, value)}
        />
      )}
    </div>
  );
}

function ChapterDetails({
  title,
  meta,
  povOptions,
  characters,
  close,
  save,
}: {
  title: string;
  meta: ChapterMeta;
  povOptions: string[];
  characters: Entity[];
  close: () => void;
  save: (value: ChapterMeta) => Promise<void>;
}) {
  const [synopsis, setSynopsis] = useState(meta.synopsis ?? ""),
    [status, setStatus] = useState(meta.status ?? ""),
    [pov, setPov] = useState(
      characters.find((e) => e.id === meta.povId)?.name ?? meta.pov ?? "",
    ),
    [error, setError] = useState("");
  return (
    <Sheet deliberate title={title} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          // A name or other name of a story bible character links the chapter to that entry.
          const name = pov.trim();
          const character =
            characters.find((e) => e.name === name) ??
            characters.find((e) => e.aliases.includes(name));
          void save({
            synopsis: synopsis.trim(),
            status: (status || undefined) as Status | undefined,
            pov: character?.name ?? name,
            povId: character?.id,
            captured: meta.captured,
          })
            .then(close)
            .catch((err) => setError(String(err)));
        }}
      >
        <label>
          Synopsis
          <input
            autoFocus
            value={synopsis}
            placeholder="One line about this chapter"
            onChange={(e) => setSynopsis(e.target.value)}
          />
        </label>
        <label>
          Status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">No status</option>
            {statuses.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          Point of view
          <input
            value={pov}
            list="pov-options"
            placeholder="Optional"
            onChange={(e) => setPov(e.target.value)}
          />
          <datalist id="pov-options">
            {[
              ...new Set([...characters.map((e) => e.name), ...povOptions]),
            ].map((o) => (
              <option key={o} value={o} />
            ))}
          </datalist>
        </label>
        {error && <p role="alert">{error}</p>}
        <SheetFooter>
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className="primary">Save</button>
        </SheetFooter>
      </form>
    </Sheet>
  );
}
