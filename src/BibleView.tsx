import { useEffect, useMemo, useState } from "react";
import { Box, MapPin, Plus, Shapes, UserRound } from "lucide-react";
import { Sheet } from "./Dialog";
import { SheetFooter } from "./ScrollMaterial";
import {
  entityPath,
  kinds,
  type Appearance,
  type Entity,
  type Kind,
} from "./bible";
import {
  loadEntities,
  renameEntityFile,
  saveEntity,
  type Loaded,
} from "./bibleStore";
import { useWorker } from "./useWorker";
import {
  MatchList,
  manuscriptChapters,
  plural,
  useReplace,
} from "./ReplaceView";
import { chapterTitle, type Item, type Project } from "./projects";
import type { Draft } from "./drafts";
import type { Snapshot } from "./snapshots";
import { undoReplace } from "./restore";

const heading: Record<Kind, string> = {
  Character: "Characters",
  Place: "Places",
  Object: "Objects",
  Other: "Other",
};
const icon: Record<Kind, typeof UserRound> = {
  Character: UserRound,
  Place: MapPin,
  Object: Box,
  Other: Shapes,
};

// The open project's story bible, read again after each save and whenever its files change.
export function useBible(project: Project | undefined) {
  const [entities, setEntities] = useState<Loaded[]>([]);
  const [round, setRound] = useState(0);
  const [error, setError] = useState("");
  const files = project?.items
    .filter((i) => i.path.startsWith("Story bible/"))
    .map((i) => i.id + i.path)
    .join();
  useEffect(() => {
    if (!project) {
      setEntities([]);
      return;
    }
    let live = true;
    loadEntities(project)
      .then((list) => live && setEntities(list))
      .catch((e) => live && setError(String(e)));
    return () => {
      live = false;
    };
  }, [project?.root, files, round]);
  return { entities, error, reload: () => setRound((n) => n + 1) };
}

// Mention counts for some entries across the project's chapters, counted in a worker.
function useAppearances(
  project: Project,
  entities: Entity[],
  draftFor: (id: string) => Promise<Draft | undefined>,
  round = 0,
) {
  const ask = useWorker(
    () =>
      new Worker(new URL("./bible.worker.ts", import.meta.url), {
        type: "module",
      }),
  );
  const [result, setResult] = useState<Record<string, Appearance>>();
  const [error, setError] = useState("");
  const chapters = useMemo(() => manuscriptChapters(project), [project]);
  const key = entities
    .map((e) => e.id + ":" + [e.name, ...e.aliases].join("|"))
    .join();
  useEffect(() => {
    let live = true;
    void (async () => {
      const rows: { id: string; body: string }[] = [];
      for (const c of chapters) {
        const d = await draftFor(c.id);
        if (d) rows.push({ id: c.id, body: d.body });
      }
      const r = await ask({
        chapters: rows,
        entities: entities.map(({ id, name, aliases }) => ({
          id,
          name,
          aliases,
        })),
      });
      if (live) setResult(r.result);
    })().catch((e) => live && setError(String(e)));
    return () => {
      live = false;
    };
  }, [chapters, key, round]);
  return { result, error };
}

const mentionLine = (a?: Appearance) =>
  !a
    ? ""
    : a.total
      ? plural(a.total, "mention") +
        " in " +
        plural(a.chapters.length, "chapter")
      : "Not mentioned yet";

export function BibleView({
  project,
  entities,
  draftFor,
  open,
  create,
}: {
  project: Project;
  entities: Entity[];
  draftFor: (id: string) => Promise<Draft | undefined>;
  open: (id: string) => void;
  create: () => void;
}) {
  const counts = useAppearances(project, entities, draftFor);
  let position = 0;
  return (
    <div className="view bible">
      <div className="view-heading">
        <h1>Story bible</h1>
        <div className="view-actions">
          <button onClick={create}>
            <Plus />
            New entry
          </button>
        </div>
      </div>
      <p className="setting-help">
        Characters, places and other things in the book. Each entry is a
        Markdown file in the Story bible folder. Type @ in a chapter to mention
        one.
      </p>
      {counts.error && <p role="alert">{counts.error}</p>}
      {!entities.length && (
        <div className="empty-bible">
          <p>No entries yet.</p>
          <button className="primary" onClick={create}>
            <Plus />
            New entry
          </button>
        </div>
      )}
      <div className="outline-list stagger" key={project.root}>
        {kinds.map((k) => {
          const rows = entities.filter((e) => e.kind === k);
          if (!rows.length) return null;
          const Icon = icon[k];
          return (
            <section key={k} aria-label={heading[k]}>
              <h2>{heading[k]}</h2>
              {rows.map((e) => (
                <button
                  key={e.id}
                  className="entity-row"
                  style={{ "--i": position++ } as React.CSSProperties}
                  onClick={() => open(e.id)}
                >
                  <Icon aria-hidden />
                  <span>
                    <strong>{e.name}</strong>
                    <span className={e.summary ? "" : "placeholder"}>
                      {e.summary || "No summary yet"}
                    </span>
                    <small>{mentionLine(counts.result?.[e.id])}</small>
                  </span>
                </button>
              ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}

/*
 * One entry's page: its summary, where it appears, and its notes. The same sheet edits it,
 * creates a new one, and renames it with a preview of every mention that changes.
 */
export function EntitySheet({
  project,
  entity,
  entities,
  draftFor,
  openChapter,
  close,
  saved,
  changed,
  startKind,
}: {
  project: Project;
  entity?: Loaded;
  entities: Entity[];
  draftFor: (id: string) => Promise<Draft | undefined>;
  openChapter: (item: Item, name: string) => void;
  close: () => void;
  saved: (p: Project, id: string) => void;
  changed: () => void;
  startKind?: Kind;
}) {
  const [mode, setMode] = useState<"page" | "edit" | "rename">(
    entity ? "page" : "edit",
  );
  const [message, setMessage] = useState("");
  const [undo, setUndo] = useState<() => Promise<string>>();
  const [error, setError] = useState("");
  const title =
    mode === "rename"
      ? "Rename " + entity?.name
      : mode === "edit"
        ? entity
          ? "Edit " + entity.name
          : "New entry"
        : (entity?.name ?? "");
  return (
    <Sheet title={title} close={close} deliberate={mode !== "page"}>
      {mode === "page" && entity && (
        <EntityPage
          project={project}
          entity={entity}
          draftFor={draftFor}
          openChapter={openChapter}
          message={message}
          error={error}
          undo={
            undo &&
            (() =>
              void undo()
                .then((m) => {
                  setMessage(m);
                  setUndo(undefined);
                })
                .catch((e) => setError(String(e))))
          }
          edit={() => {
            setMessage("");
            setMode("edit");
          }}
          rename={() => {
            setMessage("");
            setUndo(undefined);
            setMode("rename");
          }}
        />
      )}
      {mode === "edit" && (
        <EntityForm
          entity={entity}
          startKind={startKind}
          taken={new Set(project.items.map((i) => i.path.toLowerCase()))}
          cancel={() => (entity ? setMode("page") : close())}
          save={async (next) => {
            const r = await saveEntity(project, next, entity?.source);
            saved(r.project, next.id);
            setMode("page");
          }}
        />
      )}
      {mode === "rename" && entity && (
        <RenameForm
          project={project}
          entity={entity}
          entities={entities}
          draftFor={draftFor}
          changed={changed}
          cancel={() => setMode("page")}
          saved={(p) => saved(p, entity.id)}
          done={(p, line, back) => {
            saved(p, entity.id);
            setMessage(line);
            setUndo(() => back);
            setMode("page");
          }}
        />
      )}
    </Sheet>
  );
}

function EntityPage({
  project,
  entity,
  draftFor,
  openChapter,
  message,
  error,
  undo,
  edit,
  rename,
}: {
  project: Project;
  entity: Entity;
  draftFor: (id: string) => Promise<Draft | undefined>;
  openChapter: (item: Item, name: string) => void;
  message: string;
  error: string;
  undo?: () => void;
  edit: () => void;
  rename: () => void;
}) {
  const one = useMemo(() => [entity], [entity]);
  const { result, error: countError } = useAppearances(project, one, draftFor);
  const seen = result?.[entity.id];
  const items = new Map(project.items.map((i) => [i.id, i]));
  const title = (id?: string) => {
    const i = id ? items.get(id) : undefined;
    return i ? chapterTitle(i.path) : "";
  };
  const pov = manuscriptChapters(project).filter(
    (c) => project.meta.outline[c.id]?.povId === entity.id,
  );
  return (
    <div className="entity-page">
      <p className="entity-kind">
        {entity.kind}
        {entity.aliases.length > 0 && <> · also {entity.aliases.join(", ")}</>}
      </p>
      <p className={entity.summary ? "" : "placeholder"}>
        {entity.summary || "No summary yet."}
      </p>
      {message && (
        <p role="status" className="replace-done">
          {message}
          {undo && (
            <button className="link-button" onClick={undo}>
              Undo
            </button>
          )}
        </p>
      )}
      {(error || countError) && <p role="alert">{error || countError}</p>}
      <h3>Appearances</h3>
      {!seen ? (
        <p className="placeholder">Counting mentions…</p>
      ) : seen.total ? (
        <>
          <p>
            {plural(seen.total, "mention")} in{" "}
            {plural(seen.chapters.length, "chapter")}. First in{" "}
            <strong>{title(seen.first)}</strong>
            {seen.last !== seen.first && (
              <>
                , last in <strong>{title(seen.last)}</strong>
              </>
            )}
            .
          </p>
          <ul className="appearance-list">
            {seen.chapters.map((c) => {
              const item = items.get(c.id);
              if (!item) return null;
              return (
                <li key={c.id}>
                  <button onClick={() => openChapter(item, entity.name)}>
                    <span>{chapterTitle(item.path)}</span>
                    <small>{plural(c.count, "mention")}</small>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <p className="placeholder">
          Not mentioned in any chapter yet. Type @ in a chapter to mention{" "}
          {entity.name}.
        </p>
      )}
      {pov.length > 0 && (
        <p>
          Point of view in {pov.map((c) => chapterTitle(c.path)).join(", ")}.
        </p>
      )}
      <p className="setting-help">
        Counts links to this entry, plus its name or other names written with
        the same capitals. Chapters are in reading order.
      </p>
      <h3>Notes</h3>
      <p
        className={"entity-notes" + (entity.body.trim() ? "" : " placeholder")}
      >
        {entity.body.trim() || "No notes yet."}
      </p>
      <SheetFooter>
        <button onClick={rename}>Rename</button>
        <button className="primary" onClick={edit}>
          Edit
        </button>
      </SheetFooter>
    </div>
  );
}

function EntityForm({
  entity,
  startKind,
  taken,
  cancel,
  save,
}: {
  entity?: Entity;
  startKind?: Kind;
  taken: Set<string>;
  cancel: () => void;
  save: (e: Entity) => Promise<void>;
}) {
  const [name, setName] = useState(entity?.name ?? ""),
    [kind, setKind] = useState<Kind>(entity?.kind ?? startKind ?? "Character"),
    [aliases, setAliases] = useState(entity?.aliases.join(", ") ?? ""),
    [summary, setSummary] = useState(entity?.summary ?? ""),
    [body, setBody] = useState(entity?.body ?? ""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        setError("");
        const trimmed = name.trim();
        void save({
          id: entity?.id ?? crypto.randomUUID(),
          kind,
          name: entity?.name ?? trimmed,
          aliases: aliases
            .split(",")
            .map((a) => a.trim())
            .filter(Boolean),
          summary: summary.trim(),
          body: body.trim() ? body.trim() + "\n" : "",
          path: entity?.path ?? entityPath(trimmed, taken),
          extra: entity?.extra ?? [],
        }).catch((err) => {
          setError(String(err));
          setBusy(false);
        });
      }}
    >
      {!entity && (
        <label>
          Name
          <input
            autoFocus
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
      )}
      <label>
        Type
        <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
          {kinds.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      <label>
        Other names
        <input
          value={aliases}
          placeholder="Optional, separated by commas"
          onChange={(e) => setAliases(e.target.value)}
        />
      </label>
      <label>
        Summary
        <input
          value={summary}
          placeholder="One line, shown when you point at a mention"
          onChange={(e) => setSummary(e.target.value)}
        />
      </label>
      <label>
        Notes
        <textarea
          rows={6}
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <SheetFooter>
        <button type="button" onClick={cancel}>
          Cancel
        </button>
        <button className="primary" disabled={busy}>
          {entity ? "Save" : "Create entry"}
        </button>
      </SheetFooter>
    </form>
  );
}

const exact = { caseSensitive: true, wholeWord: true };

/*
 * Renaming changes the entry's name and file, and replaces the old name in chapters through find
 * and replace, so the writer sees every mention first and the chapters can be put back.
 */
function RenameForm({
  project,
  entity,
  entities,
  draftFor,
  changed,
  cancel,
  saved,
  done,
}: {
  project: Project;
  entity: Loaded;
  entities: Entity[];
  draftFor: (id: string) => Promise<Draft | undefined>;
  changed: () => void;
  cancel: () => void;
  saved: (p: Project) => void;
  done: (p: Project, message: string, undo: () => Promise<string>) => void;
}) {
  const [name, setName] = useState(entity.name),
    [keep, setKeep] = useState(false),
    [message, setMessage] = useState("");
  const next = name.trim();
  const inScope = useMemo(() => manuscriptChapters(project), [project]);
  const term = next && next !== entity.name ? entity.name : "";
  const r = useReplace({
    project,
    inScope,
    term,
    replacement: next,
    options: exact,
    draftFor,
    changed,
  });
  const clash = entities.find(
    (e) =>
      e.id !== entity.id &&
      [e.name, ...e.aliases].some(
        (n) => n.toLocaleLowerCase() === next.toLocaleLowerCase(),
      ),
  );
  async function rename() {
    let snapshot: Snapshot | undefined;
    let line = "";
    if (r.chosen) {
      const updated =
        " Updated " +
        plural(r.chosen, "mention") +
        " in " +
        plural(r.chosenChapters, "chapter") +
        ".";
      const applied = await r.apply();
      if (!applied.done) {
        setMessage(applied.message);
        return;
      }
      snapshot = applied.snapshot;
      line = updated;
    }
    const renamed: Entity = {
      ...entity,
      name: next,
      aliases: [
        ...entity.aliases.filter((a) => a !== next),
        ...(keep && !entity.aliases.includes(entity.name) ? [entity.name] : []),
      ],
    };
    const written = await saveEntity(project, renamed, entity.source);
    const moved = await renameEntityFile(written.project, entity.path, next);
    // Puts the chapters back from the snapshot, then the entry's name and file.
    const back = async () => {
      let restored = 0;
      if (snapshot) {
        restored = (await undoReplace(project.root, snapshot, draftFor))
          .restored;
        changed();
      }
      const again = await saveEntity(
        moved.project,
        { ...entity, path: moved.path },
        written.source,
      );
      const named = await renameEntityFile(
        again.project,
        moved.path,
        entity.name,
      );
      saved(named.project);
      return (
        "Renamed back to " +
        entity.name +
        "." +
        (restored
          ? " Put back " +
            plural(restored, "chapter") +
            (restored === 1 ? " as it was." : " as they were.")
          : "")
      );
    };
    done(
      moved.project,
      "Renamed " + entity.name + " to " + next + "." + line,
      back,
    );
  }
  return (
    <form
      className="rename-entity"
      onSubmit={(e) => {
        e.preventDefault();
        if (r.busy || !next || next === entity.name) return;
        setMessage("");
        void rename().catch((err) => r.setError(String(err)));
      }}
    >
      <label>
        New name
        <input
          autoFocus
          required
          value={name}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={keep}
          onChange={(e) => setKeep(e.target.checked)}
        />
        Keep “{entity.name}” as another name
      </label>
      {clash && (
        <p className="setting-help">
          {clash.name} already uses “{next}”. Mentions of it would count for
          both entries.
        </p>
      )}
      {message && (
        <p role="status" className="replace-done">
          {message}
        </p>
      )}
      {r.error && <p role="alert">{r.error}</p>}
      {next && next !== entity.name && r.found && (
        <>
          <p className="replace-summary">
            <span>
              {r.total
                ? "“" +
                  entity.name +
                  "” appears " +
                  plural(r.total, "time") +
                  " in " +
                  plural(r.found.length, "chapter") +
                  ". Chosen mentions become “" +
                  next +
                  "”."
                : "“" +
                  entity.name +
                  "” isn’t written in any chapter, so only the entry changes."}
            </span>
            {r.total > 1 && (
              <button type="button" onClick={r.toggleAll}>
                {r.left.size ? "Include all" : "Leave all out"}
              </button>
            )}
          </p>
          <MatchList
            found={r.found}
            left={r.left}
            toggle={r.toggle}
            replacement={next}
          />
          {r.total > 0 && (
            <p className="setting-help">
              Sonder saves a snapshot of these chapters first. Undo puts them
              and the old name back.
            </p>
          )}
        </>
      )}
      <SheetFooter>
        <button type="button" onClick={cancel}>
          Cancel
        </button>
        <button
          className="primary"
          disabled={
            r.busy || !next || next === entity.name || (term !== "" && !r.found)
          }
        >
          {r.busy
            ? "Renaming…"
            : r.chosen
              ? "Rename and replace " + r.chosen.toLocaleString()
              : "Rename"}
        </button>
      </SheetFooter>
    </form>
  );
}
