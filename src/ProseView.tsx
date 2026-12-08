import { useEffect, useMemo, useState } from "react";
import { read } from "./files";
import { readingOrder } from "./chapters";
import { loadEntities } from "./bibleStore";
import { useWorker } from "./useWorker";
import { chapterTitle, type Project } from "./projects";
import type { ProseSummary } from "./prose";

const number = (n: number) => n.toLocaleString();
const plural = (n: number, one: string, many = one + "s") =>
  number(n) + " " + (n === 1 ? one : many);
const share = (n: number, of: number) =>
  of ? Math.round((n / of) * 100) + "%" : "0%";
const perThousand = (n: number, words: number) =>
  words ? Math.round((n / words) * 1000) : 0;

type Result = {
  total?: ProseSummary;
  chapters: { root: string; id: string; summary: ProseSummary }[];
};

/*
 * Prose statistics for a project or one chapter, counted in a worker from the chapters as saved.
 * Nothing here marks up the manuscript; every chart has its numbers written beside it.
 */
export function ProseSection({ projects }: { projects: Project[] }) {
  const [root, setRoot] = useState(() => {
    try {
      return localStorage.getItem("prose.project") ?? "";
    } catch {
      return "";
    }
  });
  const [chapter, setChapter] = useState("");
  const [result, setResult] = useState<Result>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ask = useWorker(
    () =>
      new Worker(new URL("./prose.worker.ts", import.meta.url), {
        type: "module",
      }),
  );
  const chosen = useMemo(
    () => projects.filter((p) => !root || p.root === root),
    [projects, root],
  );
  const choose = (value: string) => {
    setRoot(value);
    setChapter("");
    try {
      localStorage.setItem("prose.project", value);
    } catch {
      // The filter just resets next time.
    }
  };
  useEffect(() => {
    let live = true;
    setBusy(true);
    void (async () => {
      const list = await Promise.all(
        chosen.map(async (p) => ({
          root: p.root,
          characters: (await loadEntities(p))
            .filter((e) => e.kind === "Character")
            .map(({ id, name, aliases }) => ({ id, name, aliases })),
          chapters: await Promise.all(
            readingOrder(p.items, p.meta.order).map(async (c) => ({
              id: c.id,
              body: await read(p.root + "/" + c.path),
            })),
          ),
        })),
      );
      const r = await ask({ projects: list });
      if (live) setResult(r);
    })()
      .catch((e) => live && setError(String(e)))
      .finally(() => live && setBusy(false));
    return () => {
      live = false;
    };
  }, [chosen]);

  const titles = new Map(
    chosen.flatMap((p) =>
      p.items.map((i) => [p.root + "\n" + i.id, chapterTitle(i.path)] as const),
    ),
  );
  const names = new Map(projects.map((p) => [p.root, p.meta.name]));
  const picked = result?.chapters.find((c) => c.root + "\n" + c.id === chapter);
  const s = chapter ? picked?.summary : result?.total;
  const scope = chapter
    ? (titles.get(chapter) ?? "This chapter")
    : root
      ? names.get(root)
      : "All projects";
  return (
    <section className="prose-section" aria-labelledby="prose-heading">
      <h2 id="prose-heading">Prose</h2>
      <p className="setting-help">
        Counted on this device from the saved chapters, by simple rules written
        under each number. They describe the text; they don’t grade it.
      </p>
      <div className="filters">
        <label>
          Project
          <select value={root} onChange={(e) => choose(e.target.value)}>
            <option value="">All projects</option>
            {projects.map((p) => (
              <option key={p.root} value={p.root}>
                {p.meta.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Chapter
          <select
            value={chapter}
            onChange={(e) => setChapter(e.target.value)}
            disabled={!result?.chapters.length}
          >
            <option value="">All chapters</option>
            {result?.chapters.map((c) => {
              const key = c.root + "\n" + c.id;
              return (
                <option key={key} value={key}>
                  {(root ? "" : names.get(c.root) + " / ") + titles.get(key)}
                </option>
              );
            })}
          </select>
        </label>
      </div>
      {error && <p role="alert">{error}</p>}
      {!s && (
        <p className="placeholder">
          {busy ? "Counting…" : "No chapter text to count yet."}
        </p>
      )}
      {s && !s.words && <p>{scope} has no words yet.</p>}
      {s && s.words > 0 && (
        <div aria-busy={busy}>
          <div className="metrics secondary">
            <div>
              <small>Words counted</small>
              <strong>{number(s.words)}</strong>
            </div>
            <div>
              <small>Average sentence</small>
              <strong>{plural(s.average, "word")}</strong>
            </div>
            <div>
              <small>Dialogue</small>
              <strong>{s.dialogue}% of words</strong>
            </div>
            <div>
              <small>‑ly words</small>
              <strong>{number(s.adverbRate)} per 1,000</strong>
            </div>
          </div>
          <div className="charts">
            <article>
              <h3>Sentence length</h3>
              <ul className="prose-bars">
                {s.histogram.map((b) => (
                  <li key={b.label}>
                    <span>{b.label} words</span>
                    <i aria-hidden>
                      <b
                        style={{
                          width:
                            (b.count /
                              Math.max(...s.histogram.map((x) => x.count))) *
                              100 +
                            "%",
                          minWidth: b.count ? 2 : 0,
                        }}
                      />
                    </i>
                    <span>
                      {number(b.count)} · {share(b.count, s.sentences)}
                    </span>
                  </li>
                ))}
              </ul>
              <p>
                {plural(s.sentences, "sentence")}.{" "}
                {s.shortest === s.longest
                  ? "Every one has " + plural(s.shortest, "word") + "."
                  : (s.middle[0] === s.middle[1]
                      ? "The middle half have " + plural(s.middle[0], "word")
                      : "The middle half run " +
                        s.middle[0] +
                        "–" +
                        s.middle[1] +
                        " words") +
                    "; the shortest has " +
                    plural(s.shortest, "word") +
                    " and the longest " +
                    plural(s.longest, "word") +
                    "."}
              </p>
              <small>
                A sentence ends at . ! ? or … followed by a space or line end,
                except after Mr., Dr. and similar, an initial, or before a
                lowercase word (as in “Wait!” she said). Each line, including a
                heading or list item, ends one.
              </small>
            </article>
            <article>
              <h3>Dialogue</h3>
              <div className="prose-split" aria-hidden>
                <b style={{ width: s.dialogue + "%" }} />
              </div>
              <p>
                {number(s.dialogueWords)} of {number(s.words)} words (
                {s.dialogue}%) are inside double quotation marks.
              </p>
              {s.speakers.length > 0 ? (
                <ul className="prose-bars speakers">
                  {s.speakers.map((p) => (
                    <li key={p.id}>
                      <span>{p.name}</span>
                      <i aria-hidden>
                        <b
                          style={{
                            width: (p.words / s.dialogueWords) * 100 + "%",
                          }}
                        />
                      </i>
                      <span>
                        {plural(p.words, "word")} ·{" "}
                        {share(p.words, s.dialogueWords)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
              <p>
                {s.dialogueWords === 0
                  ? "No dialogue found."
                  : s.speakers.length
                    ? 100 -
                      s.credited +
                      "% of dialogue isn’t credited to anyone."
                    : "No dialogue could be credited to a story bible character."}
              </p>
              <small>
                Single quotation marks aren’t counted, since they double as
                apostrophes. A paragraph’s dialogue is credited to a character
                when the paragraph names exactly one story bible character
                outside the quotes, by name, other name or @ mention. “He said”
                can’t be credited.
              </small>
            </article>
            <article>
              <h3>Most used words</h3>
              {s.vocabulary.length ? (
                <ol className="prose-list">
                  {s.vocabulary.map(([w, n]) => (
                    <li key={w}>
                      <span>{w}</span>
                      <span>
                        {number(n)} · {perThousand(n, s.words)} per 1,000
                      </span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="placeholder">No word appears 3 times yet.</p>
              )}
              <small>
                Words used at least 3 times, leaving out short and common words
                (the, said, would…) and story bible names.
              </small>
            </article>
            <article>
              <h3>Repeated phrases</h3>
              {s.phrases.length ? (
                <ol className="prose-list">
                  {s.phrases.map(([w, n]) => (
                    <li key={w}>
                      <span>{w}</span>
                      <span>{number(n)} times</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="placeholder">No phrase repeats yet.</p>
              )}
              <small>
                Runs of 2–4 words within a clause that appear more than once and
                don’t start or end with a common word. A shorter phrase that
                only appears inside a longer one is left out.
              </small>
            </article>
            <article>
              <h3>‑ly words</h3>
              <p>
                {plural(s.adverbs, "word")} ending in -ly,{" "}
                {number(s.adverbRate)} per 1,000 words.
              </p>
              {s.topAdverbs.length > 0 && (
                <ol className="prose-list">
                  {s.topAdverbs.map(([w, n]) => (
                    <li key={w}>
                      <span>{w}</span>
                      <span>{number(n)}</span>
                    </li>
                  ))}
                </ol>
              )}
              <small>
                A rough stand-in for adverbs: words over four letters ending in
                -ly, less common non-adverbs such as only, family and lovely. It
                misses adverbs like soon and very and still counts some
                adjectives.
              </small>
            </article>
            <article>
              <h3>Readability</h3>
              {s.readability ? (
                <p>
                  {s.readability.grade < 1
                    ? "Below grade 1"
                    : "About grade " + s.readability.grade}
                  . Reading ease about {s.readability.ease} (
                  {s.readability.band}).
                </p>
              ) : (
                <p className="placeholder">
                  Needs at least 3 sentences and 50 English words.
                </p>
              )}
              <small>
                Flesch–Kincaid grade and Flesch reading ease, from words per
                sentence and syllables per word. Syllables are guessed from
                spelling, so this only suits English and is shown rounded.
              </small>
            </article>
          </div>
          {result && result.chapters.length > 1 && (
            <>
              <h3 className="prose-chapters-heading">By chapter</h3>
              <div className="activity-list prose-chapters">
                {result.chapters.map((c) => {
                  const key = c.root + "\n" + c.id;
                  const t = c.summary;
                  return (
                    <button
                      key={key}
                      aria-current={key === chapter ? "true" : undefined}
                      onClick={() => setChapter(key === chapter ? "" : key)}
                    >
                      <span>
                        {(root ? "" : names.get(c.root) + " / ") +
                          titles.get(key)}
                      </span>
                      <small>
                        {t.words
                          ? [
                              plural(t.words, "word"),
                              "average sentence " + plural(t.average, "word"),
                              t.dialogue + "% dialogue",
                              t.adverbRate + " \u2011ly per 1,000",
                              t.readability
                                ? t.readability.grade < 1
                                  ? "below grade 1"
                                  : "grade " + t.readability.grade
                                : "",
                            ]
                              .filter(Boolean)
                              .join(" · ")
                          : "No words yet"}
                      </small>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
