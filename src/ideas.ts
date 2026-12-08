import { manuscriptText } from "./manuscript.ts";

/*
 * The idea inbox is one Markdown file, Ideas.md, at the top of the Sonder library. It is global
 * rather than per project because an idea usually arrives before you know where it belongs.
 * Each idea is a section:
 *
 *   ## 8 December 2026, 08:30
 *   <!-- sonder:idea 3f2a… 2026-12-08T08:30:12.345Z -->
 *   Tags: harbour, Ann
 *
 *   The idea's text, in as many paragraphs as it needs.
 *
 * The comment holds the idea's id and the moment it was written; the heading is that moment in
 * local time for people reading the file. Text before the first idea is kept as it is.
 */
export type Idea = { id: string; at: string; tags: string[]; text: string };
export type Inbox = { head: string; ideas: Idea[] };

export const inboxName = "Ideas.md";
const defaultHead = "# Ideas";
const marker = /^<!-- sonder:idea (\S+) (\S+) -->[ \t]*$/;
const months = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

// "8 December 2026, 08:30" in local time; the same words go in the file and on screen.
export function when(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    d.getDate() +
    " " +
    months[d.getMonth()] +
    " " +
    d.getFullYear() +
    ", " +
    pad(d.getHours()) +
    ":" +
    pad(d.getMinutes())
  );
}

// Tags are typed separated by commas; a leading # is dropped and repeats are ignored.
export function parseTags(value: string) {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const raw of value.split(",")) {
    const tag = raw.trim().replace(/^#+/, "").trim();
    const folded = tag.toLocaleLowerCase();
    if (!tag || seen.has(folded)) continue;
    seen.add(folded);
    tags.push(tag);
  }
  return tags;
}

export function parseInbox(source: string): Inbox {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const starts: { line: number; marker: number; id: string; at: string }[] =
    [];
  lines.forEach((line, i) => {
    const m = marker.exec(line);
    if (!m) return;
    const heading = i > 0 && lines[i - 1].startsWith("## ") ? i - 1 : i;
    starts.push({ line: heading, marker: i, id: m[1], at: m[2] });
  });
  const head = lines
    .slice(0, starts[0]?.line ?? lines.length)
    .join("\n")
    .trim();
  const ideas = starts.map((s, n) => {
    const body = lines.slice(s.marker + 1, starts[n + 1]?.line ?? lines.length);
    let tags: string[] = [];
    if (body[0]?.startsWith("Tags:")) {
      tags = parseTags(body[0].slice(5));
      body.shift();
    }
    return { id: s.id, at: s.at, tags, text: body.join("\n").trim() };
  });
  return { head: head || defaultHead, ideas };
}

export function serializeInbox({ head, ideas }: Inbox) {
  const blocks = ideas.map((idea) =>
    [
      "## " + when(idea.at),
      "<!-- sonder:idea " + idea.id + " " + idea.at + " -->",
      ...(idea.tags.length ? ["Tags: " + idea.tags.join(", ")] : []),
      "",
      idea.text.trim(),
    ].join("\n"),
  );
  return [head.trim() || defaultHead, ...blocks].join("\n\n") + "\n";
}

// Adding an idea that is already there (a retried save) changes nothing.
export function addIdea(source: string, idea: Idea) {
  const inbox = parseInbox(source);
  if (inbox.ideas.some((i) => i.id === idea.id)) return source;
  return serializeInbox({ ...inbox, ideas: [...inbox.ideas, idea] });
}

export function removeIdea(source: string, id: string) {
  const inbox = parseInbox(source);
  if (!inbox.ideas.some((i) => i.id === id)) return source;
  return serializeInbox({
    ...inbox,
    ideas: inbox.ideas.filter((i) => i.id !== id),
  });
}

// Newest first, as the inbox lists them.
export const newestFirst = (ideas: Idea[]) =>
  ideas.slice().sort((a, b) => b.at.localeCompare(a.at));

// A name for a chapter or note made from an idea: its first line, cut at a word near 48 characters.
export function ideaTitle(text: string) {
  const first =
    manuscriptText(text)
      .split("\n")
      .find((l) => l.trim())
      ?.trim()
      .replace(/[/\\:\x00-\x1f]/g, "-")
      .replace(/^\.+/, "")
      .replace(/[.!?…,;]+$/, "") ?? "";
  if (first.length <= 48) return first || "Idea";
  const cut = first.slice(0, 48);
  const space = cut.lastIndexOf(" ");
  return (space > 20 ? cut.slice(0, space) : cut).trim();
}

const stamp = (idea: Idea) =>
  when(idea.at) + (idea.tags.length ? " · " + idea.tags.join(", ") : "");

// The text of a new note: the moment the idea was written, then the idea.
export function noteFromIdea(idea: Idea) {
  return "*" + stamp(idea) + "*\n\n" + idea.text.trim() + "\n";
}

// A story bible entry gets the idea as a dated paragraph at the end of its notes.
export function appendDated(body: string, idea: Idea) {
  const kept = body.replace(/\s+$/, "");
  return (
    (kept ? kept + "\n\n" : "") +
    "*" +
    stamp(idea) +
    "*\n\n" +
    idea.text.trim() +
    "\n"
  );
}

// A chapter gets the idea's text alone at its end; the date goes in a margin note.
export function appendToChapter(body: string, idea: Idea) {
  const kept = body.replace(/\s+$/, "");
  return (kept ? kept + "\n\n" : "") + idea.text.trim();
}

export const marginNote = (idea: Idea) =>
  "From an idea written " +
  stamp(idea).replace(" · ", ", tagged ") +
  ".";

// Whether a destination already holds the idea, so filing it again after a retry adds nothing.
export function holds(body: string, idea: Idea) {
  const want = manuscriptText(idea.text.trim()).trim();
  return !!want && manuscriptText(body).includes(want);
}

// Where the idea's first paragraph sits in a chapter's plain text, for anchoring its margin note.
export function ideaSpan(body: string, idea: Idea) {
  const text = manuscriptText(body);
  const first = manuscriptText(idea.text.trim()).split("\n")[0].trim();
  const from = text.lastIndexOf(first);
  return from < 0 || !first ? undefined : { from, to: from + first.length };
}
