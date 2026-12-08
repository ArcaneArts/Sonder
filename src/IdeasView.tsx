import { useEffect, useMemo, useRef, useState } from "react";
import { Lightbulb, Trash2 } from "lucide-react";
import { Sheet } from "./Dialog";
import { SheetFooter } from "./ScrollMaterial";
import {
  ideaTitle,
  inboxName,
  newestFirst,
  parseTags,
  when,
  type Idea,
} from "./ideas";
import {
  deleteIdea,
  fileIdea,
  loadIdeas,
  saveIdea,
  type Destination,
} from "./ideaStore";
import { loadEntities, type Loaded } from "./bibleStore";
import { readingOrder } from "./chapters";
import { chapterTitle, type Item, type Project } from "./projects";
import type { Draft } from "./drafts";

type Notice = {
  message: string;
  undo?: () => Promise<void>;
  open?: () => void;
};

const remembered = (key: string) => {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
};
const remember = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Only a convenience; the choice resets next time.
  }
};

/*
 * The idea inbox: a box to jot an idea with optional tags, and every idea not yet filed, newest
 * first. Ideas live in Ideas.md at the top of the Sonder folder until they are filed in a project.
 */
export function IdeasView({
  projects,
  focus,
  draftFor,
  filed,
  open,
}: {
  projects: Project[];
  // An idea to open, from a search result.
  focus?: { id: string; nonce: number };
  draftFor: (p: Project, id: string) => Promise<Draft | undefined>;
  filed: (p: Project) => void;
  open: (p: Project, item: Item) => void;
}) {
  const [ideas, setIdeas] = useState<Idea[]>();
  const [text, setText] = useState(() => remembered("ideas.draft"));
  const [tags, setTags] = useState("");
  const [tag, setTag] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<Notice>();
  const [chosen, setChosen] = useState<string>();
  // The idea being saved keeps its id and time, so pressing Save again after a failure can't add it twice.
  const pending = useRef<Idea | undefined>(undefined);
  const box = useRef<HTMLTextAreaElement>(null);

  const reload = () =>
    loadIdeas()
      .then(setIdeas)
      .catch((e) => setError(String(e)));
  useEffect(() => {
    void reload();
  }, []);
  useEffect(() => {
    if (focus) setChosen(focus.id);
  }, [focus?.nonce]);

  const allTags = useMemo(() => {
    const seen = new Map<string, string>();
    for (const i of ideas ?? [])
      for (const t of i.tags)
        if (!seen.has(t.toLocaleLowerCase()))
          seen.set(t.toLocaleLowerCase(), t);
    return [...seen.values()].sort((a, b) => a.localeCompare(b));
  }, [ideas]);
  const shown = newestFirst(ideas ?? []).filter(
    (i) =>
      !tag ||
      i.tags.some((t) => t.toLocaleLowerCase() === tag.toLocaleLowerCase()),
  );
  const selected = ideas?.find((i) => i.id === chosen);

  async function save() {
    if (busy || !text.trim()) return;
    setBusy(true);
    setError("");
    try {
      const idea = (pending.current ??= {
        id: crypto.randomUUID(),
        at: new Date().toISOString(),
        tags: parseTags(tags),
        text: text.trim(),
      });
      await saveIdea(idea);
      pending.current = undefined;
      setText("");
      setTags("");
      remember("ideas.draft", "");
      setNotice(undefined);
      await reload();
      box.current?.focus();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove(idea: Idea) {
    await deleteIdea(idea.id);
    // The list changes before the notice says so.
    await reload();
    setChosen(undefined);
    setNotice({
      message: "Idea deleted.",
      undo: async () => {
        await saveIdea(idea);
        setNotice(undefined);
        await reload();
      },
    });
  }

  return (
    <div className="view ideas">
      <h1>Ideas</h1>
      <form
        className="idea-capture"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <textarea
          ref={box}
          aria-label="Idea"
          placeholder="What’s the idea?"
          rows={3}
          value={text}
          onChange={(e) => {
            pending.current = undefined;
            setText(e.target.value);
            remember("ideas.draft", e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void save();
            }
          }}
        />
        <div className="idea-capture-row">
          <input
            aria-label="Tags"
            placeholder="Tags, separated by commas"
            value={tags}
            onChange={(e) => {
              pending.current = undefined;
              setTags(e.target.value);
            }}
          />
          <button className="primary" disabled={busy || !text.trim()}>
            Save idea
          </button>
        </div>
      </form>
      {error && <p role="alert">{error}</p>}
      {notice && (
        <p role="status" className="replace-done idea-notice">
          <span>{notice.message}</span>
          {notice.open && (
            <button className="link-button" onClick={notice.open}>
              Open
            </button>
          )}
          {notice.undo && (
            <button
              className="link-button"
              onClick={() =>
                void notice.undo!().catch((e) => setError(String(e)))
              }
            >
              Undo
            </button>
          )}
        </p>
      )}
      {allTags.length > 0 && (
        <div className="idea-tags" role="group" aria-label="Show ideas tagged">
          <button aria-pressed={!tag} onClick={() => setTag("")}>
            All
          </button>
          {allTags.map((t) => (
            <button
              key={t}
              aria-pressed={tag.toLocaleLowerCase() === t.toLocaleLowerCase()}
              onClick={() => setTag(tag === t ? "" : t)}
            >
              #{t}
            </button>
          ))}
        </div>
      )}
      {ideas && !ideas.length && (
        <p className="placeholder">
          No ideas yet. They’re saved in {inboxName} in your Sonder folder until
          you file them in a project.
        </p>
      )}
      <div className="idea-list stagger">
        {shown.map((i, n) => (
          <button
            key={i.id}
            className="idea-row"
            style={{ "--i": n } as React.CSSProperties}
            onClick={() => setChosen(i.id)}
          >
            <Lightbulb aria-hidden />
            <span>
              <span className="idea-text">{i.text}</span>
              <small>
                {when(i.at)}
                {i.tags.length > 0 &&
                  " · " + i.tags.map((t) => "#" + t).join(" ")}
              </small>
            </span>
          </button>
        ))}
      </div>
      {selected && (
        <IdeaSheet
          idea={selected}
          projects={projects}
          close={() => setChosen(undefined)}
          remove={() => remove(selected)}
          file={async (p, to) => {
            const r = await fileIdea(p, selected, to, draftFor);
            filed(r.project);
            await reload();
            setChosen(undefined);
            const item = r.item;
            setNotice({
              message: r.message,
              open: item ? () => open(r.project, item) : undefined,
            });
          }}
        />
      )}
    </div>
  );
}

const destinations = [
  ["chapter", "New chapter"],
  ["note", "New note"],
  ["append", "Add to chapter"],
  ["entity", "Add to entry"],
] as const;
type Kind = (typeof destinations)[number][0];

function IdeaSheet({
  idea,
  projects,
  close,
  remove,
  file,
}: {
  idea: Idea;
  projects: Project[];
  close: () => void;
  remove: () => Promise<void>;
  file: (p: Project, to: Destination) => Promise<void>;
}) {
  const [filing, setFiling] = useState(false);
  const [root, setRoot] = useState(() => {
    const last = remembered("ideas.project");
    return projects.some((p) => p.root === last)
      ? last
      : (projects[0]?.root ?? "");
  });
  const [kind, setKind] = useState<Kind>(
    () =>
      destinations.find(([k]) => k === remembered("ideas.kind"))?.[0] ??
      "chapter",
  );
  const [title, setTitle] = useState(() => ideaTitle(idea.text));
  const [target, setTarget] = useState("");
  const [entities, setEntities] = useState<Loaded[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const project = projects.find((p) => p.root === root);
  const chapters = useMemo(
    () => (project ? readingOrder(project.items, project.meta.order) : []),
    [project],
  );
  useEffect(() => {
    if (!project || kind !== "entity") return;
    let live = true;
    setEntities(undefined);
    loadEntities(project)
      .then((list) => live && setEntities(list))
      .catch((e) => live && setError(String(e)));
    return () => {
      live = false;
    };
  }, [project, kind]);
  const options =
    kind === "append"
      ? chapters.map((c) => [c.id, chapterTitle(c.path)] as const)
      : kind === "entity"
        ? (entities ?? []).map((e) => [e.id, e.name] as const)
        : [];
  const pick = options.some(([id]) => id === target)
    ? target
    : (options[0]?.[0] ?? "");

  async function submit() {
    if (!project || busy) return;
    setBusy(true);
    setError("");
    try {
      remember("ideas.project", project.root);
      remember("ideas.kind", kind);
      await file(
        project,
        kind === "chapter" || kind === "note"
          ? { kind, title }
          : { kind, id: pick },
      );
    } catch (e) {
      setError(String(e));
      setBusy(false);
    }
  }

  if (!filing)
    return (
      <Sheet title="Idea" close={close}>
        <div className="idea-page">
          <small>
            {when(idea.at)}
            {idea.tags.length > 0 &&
              " · " + idea.tags.map((t) => "#" + t).join(" ")}
          </small>
          <p>{idea.text}</p>
        </div>
        {error && <p role="alert">{error}</p>}
        <SheetFooter>
          <button
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void remove().catch((e) => {
                setError(String(e));
                setBusy(false);
              });
            }}
          >
            <Trash2 />
            Delete
          </button>
          <button
            className="primary"
            disabled={!projects.length}
            onClick={() => setFiling(true)}
          >
            File in a project
          </button>
        </SheetFooter>
        {!projects.length && (
          <p className="setting-help">
            Create a project first to file ideas in it.
          </p>
        )}
      </Sheet>
    );

  return (
    <Sheet title="File idea" close={close} deliberate>
      <form
        className="idea-file"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <p className="idea-quote">{idea.text}</p>
        <label>
          Project
          <select value={root} onChange={(e) => setRoot(e.target.value)}>
            {projects.map((p) => (
              <option key={p.root} value={p.root}>
                {p.meta.name}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="segmented idea-destination" aria-label="File as">
          {destinations.map(([k, label]) => (
            <label key={k}>
              <input
                type="radio"
                name="destination"
                value={k}
                checked={kind === k}
                onChange={() => setKind(k)}
              />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
        <p className="setting-help">
          {kind === "chapter" &&
            "A new chapter at the end of the book, marked Idea in the outline with the time you wrote it."}
          {kind === "note" &&
            "A Markdown file in the project’s Notes folder, which isn’t part of the book."}
          {kind === "append" &&
            "The idea goes at the end of the chapter, with a margin note giving the time you wrote it."}
          {kind === "entity" &&
            "The idea goes at the end of the entry’s notes, under the time you wrote it."}
        </p>
        {(kind === "chapter" || kind === "note") && (
          <label>
            Title
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
        )}
        {(kind === "append" || kind === "entity") &&
          (options.length ? (
            <label>
              {kind === "append" ? "Chapter" : "Entry"}
              <select value={pick} onChange={(e) => setTarget(e.target.value)}>
                {options.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="placeholder">
              {kind === "append"
                ? "This project has no chapters yet."
                : entities
                  ? "This project’s story bible has no entries yet."
                  : "Loading entries…"}
            </p>
          ))}
        {error && <p role="alert">{error}</p>}
        <SheetFooter>
          <button type="button" onClick={() => setFiling(false)}>
            Back
          </button>
          <button
            className="primary"
            disabled={
              busy ||
              !project ||
              ((kind === "append" || kind === "entity") && !pick)
            }
          >
            File idea
          </button>
        </SheetFooter>
      </form>
    </Sheet>
  );
}
