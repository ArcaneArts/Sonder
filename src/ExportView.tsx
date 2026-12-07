import { useEffect, useMemo, useRef, useState } from "react";
import { Sheet } from "./Dialog";
import { SheetFooter } from "./ScrollMaterial";
import { read, saveExport } from "./files";
import { chapterTitle, type Project } from "./projects";
import { parentOf, statuses, type Status } from "./chapters";
import {
  formats,
  headingStyles,
  roundedWords,
  selection,
  wordLine,
  type CompileOptions,
  type Format,
  type HeadingStyle,
  type Paper,
} from "./compile";

const stored = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const store = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Choices only fall back to their defaults next time.
  }
};
export const authorKey = "author";
const kinds = ["Done", "Revising", "Drafting", "Idea", "None"] as const;
type Kind = Status | "None";
const kindLabel = (k: Kind) => (k === "None" ? "No status" : k);
const defaultPaper = (): Paper =>
  /^en-(US|CA)$/i.test(navigator.language) || navigator.language === "en"
    ? "Letter"
    : "A4";
const fileName = (title: string, extension: string) =>
  (title
    .trim()
    .replace(/[/\\:\x00-\x1f]/g, "-")
    .replace(/^\.+/, "") || "Manuscript") +
  "." +
  extension;

type Preview = { words: number; headings: { label: string; title: string }[] };

export function ExportSheet({
  project,
  flush,
  close,
}: {
  project: Project;
  flush: () => Promise<void>;
  close: () => void;
}) {
  const [format, setFormat] = useState<Format>(() => {
    const f = stored("export.format");
    return f && f in formats ? (f as Format) : "docx";
  });
  const [headings, setHeadings] = useState<HeadingStyle>(() => {
    const h = stored("export.headings");
    return h && h in headingStyles ? (h as HeadingStyle) : "number-title";
  });
  const [paper, setPaper] = useState<Paper>(() => {
    const p = stored("export.paper");
    return p === "A4" || p === "Letter" ? p : defaultPaper();
  });
  const [include, setInclude] = useState<Kind[]>(() => {
    try {
      const list = JSON.parse(stored("export.include") ?? "null");
      if (Array.isArray(list)) return kinds.filter((k) => list.includes(k));
    } catch {
      // Fall through to everything.
    }
    return [...kinds];
  });
  const [folder, setFolder] = useState("");
  const [author, setAuthor] = useState(() => stored(authorKey) ?? "");
  const [title, setTitle] = useState(project.meta.name);
  const [texts, setTexts] = useState<Map<string, string>>();
  const [preview, setPreview] = useState<Preview>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const worker = useRef<Worker | null>(null);
  const done = useRef<HTMLParagraphElement>(null);
  // The result line sits below the options, so bring it into view when it appears.
  useEffect(() => {
    if (message) done.current?.scrollIntoView({ block: "nearest" });
  }, [message]);
  const pending = useRef(new Map<number, (data: any) => void>());
  const next = useRef(0);

  useEffect(() => {
    const w = new Worker(new URL("./export.worker.ts", import.meta.url), {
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

  const all = useMemo(
    () =>
      selection(
        project.items,
        project.meta.order,
        project.meta.outline,
        "",
        kinds,
      ),
    [project],
  );
  const chosen = useMemo(
    () =>
      selection(
        project.items,
        project.meta.order,
        project.meta.outline,
        folder,
        include,
      ),
    [project, folder, include],
  );
  const folders = useMemo(
    () => [
      ...new Set(
        all.flatMap((c) => {
          const parts = parentOf(c.path).split("/").filter(Boolean);
          return parts.map((_, i) => parts.slice(0, i + 1).join("/"));
        }),
      ),
    ],
    [all],
  );
  const counts = useMemo(() => {
    const inFolder = selection(
      project.items,
      project.meta.order,
      project.meta.outline,
      folder,
      kinds,
    );
    return Object.fromEntries(
      kinds.map((k) => [
        k,
        inFolder.filter(
          (c) => (project.meta.outline[c.id]?.status ?? "None") === k,
        ).length,
      ]),
    ) as Record<Kind, number>;
  }, [project, folder]);

  async function load() {
    await flush();
    const map = new Map<string, string>();
    for (const c of all) map.set(c.id, await read(project.root + "/" + c.path));
    return map;
  }
  useEffect(() => {
    let live = true;
    load()
      .then((m) => live && setTexts(m))
      .catch((e) => live && setError(String(e)));
    return () => {
      live = false;
    };
  }, [all]);

  const options = (): CompileOptions => ({
    id: project.meta.id,
    title: title.trim() || project.meta.name,
    author: author.trim(),
    headings,
    paper,
    modified: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
  });
  const input = (map: Map<string, string>) =>
    chosen.map((c) => ({
      title: chapterTitle(c.path),
      markdown: map.get(c.id) ?? "",
    }));

  useEffect(() => {
    if (!texts) return;
    let live = true;
    ask({ kind: "preview", chapters: input(texts), format, options: options() })
      .then((p) => live && setPreview(p))
      .catch((e) => live && setError(String(e)));
    return () => {
      live = false;
    };
  }, [texts, chosen, headings, title]);

  async function run() {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      // Read again so edits made since the sheet opened are included.
      const fresh = await load();
      setTexts(fresh);
      const result = await ask({
        kind: "export",
        chapters: input(fresh),
        format,
        options: options(),
      });
      const name = fileName(
        title || project.meta.name,
        formats[format].extension,
      );
      const saved = await saveExport(name, result.bytes, formats[format]);
      if (!saved.saved) return;
      const where = saved.path
        ? "Saved to " + saved.path + "."
        : saved.activity?.includes("SaveToFiles")
          ? "Saved " + name + " to Files."
          : "Shared " + name + ".";
      const n = result.replaced;
      setMessage(
        where +
          (n
            ? ` ${n} ${n === 1 ? "character isn't" : "characters aren't"} in the PDF's built-in font and ${n === 1 ? "shows" : "show"} as ?. DOCX and EPUB keep ${n === 1 ? "it" : "them"}.`
            : ""),
      );
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  const pick = <T extends string>(key: string, set: (v: T) => void, v: T) => {
    store(key, v);
    set(v);
    setMessage("");
  };
  const manuscript = format === "docx" || format === "pdf";

  return (
    <Sheet title="Export" close={close} deliberate={busy}>
      <form
        className="export-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy && chosen.length) void run();
        }}
      >
        <fieldset className="segmented" aria-label="Format">
          {(Object.keys(formats) as Format[]).map((f) => (
            <label key={f}>
              <input
                type="radio"
                name="format"
                value={f}
                checked={format === f}
                onChange={() => pick<Format>("export.format", setFormat, f)}
              />
              <span>{f === "md" ? "Markdown" : f.toUpperCase()}</span>
            </label>
          ))}
        </fieldset>
        <p className="setting-help">
          {format === "docx" &&
            "Standard manuscript format for agents and editors: title page with word count, 12 pt Times New Roman, double spaced, each chapter on a new page."}
          {format === "pdf" &&
            "The same manuscript layout as the DOCX, ready to print or send."}
          {format === "epub" &&
            "An ebook with a contents page, for reading on a phone or e-reader."}
          {format === "md" &&
            "One plain-text file with every chapter, for other tools or backups."}
        </p>
        <label>
          Title
          <input value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>
          Author name
          <input
            value={author}
            placeholder="Shown on the title page"
            autoComplete="name"
            onChange={(e) => {
              setAuthor(e.target.value);
              store(authorKey, e.target.value);
            }}
          />
        </label>
        {folders.length > 0 && (
          <label>
            Chapters from
            <select value={folder} onChange={(e) => setFolder(e.target.value)}>
              <option value="">The whole project</option>
              {folders.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </label>
        )}
        <fieldset className="status-filter">
          <legend>Include chapters marked</legend>
          {kinds.map((k) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={include.includes(k)}
                onChange={(e) => {
                  const nextList = e.target.checked
                    ? kinds.filter((x) => x === k || include.includes(x))
                    : include.filter((x) => x !== k);
                  store("export.include", JSON.stringify(nextList));
                  setInclude(nextList);
                }}
              />
              {kindLabel(k)} <small>{counts[k]}</small>
            </label>
          ))}
        </fieldset>
        <label>
          Chapter headings
          <select
            value={headings}
            onChange={(e) =>
              pick<HeadingStyle>(
                "export.headings",
                setHeadings,
                e.target.value as HeadingStyle,
              )
            }
          >
            {(Object.keys(headingStyles) as HeadingStyle[]).map((h) => (
              <option key={h} value={h}>
                {headingStyles[h]}
              </option>
            ))}
          </select>
        </label>
        {manuscript && (
          <label>
            Paper
            <select
              value={paper}
              onChange={(e) =>
                pick<Paper>("export.paper", setPaper, e.target.value as Paper)
              }
            >
              <option value="Letter">US Letter</option>
              <option value="A4">A4</option>
            </select>
          </label>
        )}
        <section className="export-preview" aria-label="Chapters to export">
          <h3>
            {chosen.length} {chosen.length === 1 ? "chapter" : "chapters"}
            {preview && chosen.length > 0 && (
              <small>
                {" · " +
                  preview.words.toLocaleString() +
                  (preview.words === 1 ? " word" : " words")}
                {manuscript &&
                  " · title page says " + wordLine(roundedWords(preview.words))}
              </small>
            )}
          </h3>
          {!chosen.length ? (
            <p className="placeholder">No chapters match these choices.</p>
          ) : (
            <ol>
              {chosen.map((c, i) => {
                const h = preview?.headings[i];
                return (
                  <li key={c.id}>
                    {h
                      ? [h.label, h.title].filter(Boolean).join(" · ")
                      : chapterTitle(c.path)}
                  </li>
                );
              })}
            </ol>
          )}
          <p className="setting-help">
            A chapter that starts with a top-level heading uses it as its title;
            otherwise the file name is used.
          </p>
        </section>
        {message && (
          <p ref={done} role="status" className="export-done">
            {message}
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        <SheetFooter>
          <button type="button" onClick={close} disabled={busy}>
            Close
          </button>
          <button
            className="primary"
            disabled={busy || !chosen.length || !texts}
          >
            {busy
              ? "Exporting…"
              : "Export " +
                (format === "md" ? "Markdown" : format.toUpperCase())}
          </button>
        </SheetFooter>
      </form>
    </Sheet>
  );
}
