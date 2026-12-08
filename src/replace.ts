import { Transform } from "@tiptap/pm/transform";
import { diffWordsWithSpace } from "diff";
import {
  manuscriptText,
  projection,
  richDocument,
  serializeDocument,
} from "./manuscript.ts";
import { anchor, recover } from "./anchors.ts";
import type { Note } from "./projects";

/*
 * Find and replace works on the text the writer sees: the chapter as plain text, the same text
 * search and note anchors use. A chapter whose Markdown the editor can't round-trip is matched
 * in its source, as the source view shows it.
 */
export type ReplaceOptions = { caseSensitive: boolean; wholeWord: boolean };
export type Span = { from: number; to: number };
export type Edit = Span & { insert: string };

const wordCharacter = /[\p{L}\p{N}\p{M}_]/u;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function findMatches(
  text: string,
  term: string,
  { caseSensitive, wholeWord }: ReplaceOptions,
): Span[] {
  if (!term) return [];
  const pattern = new RegExp(escape(term), caseSensitive ? "gu" : "giu");
  const found: Span[] = [];
  for (const m of text.matchAll(pattern)) {
    const from = m.index,
      to = from + m[0].length;
    if (
      wholeWord &&
      (wordCharacter.test(text[from - 1] ?? "") ||
        wordCharacter.test(text[to] ?? ""))
    )
      continue;
    found.push({ from, to });
  }
  return found;
}

// A short excerpt around a match, kept to its own paragraph.
export function excerpt(text: string, m: Span, radius = 48) {
  const start = text.lastIndexOf("\n", m.from - 1) + 1;
  let end = text.indexOf("\n", m.to);
  if (end < 0) end = text.length;
  const from = Math.max(start, m.from - radius),
    to = Math.min(end, m.to + radius);
  return {
    before: (from > start ? "…" : "") + text.slice(from, m.from),
    match: text.slice(m.from, m.to),
    after: text.slice(m.to, to) + (to < end ? "…" : ""),
  };
}

export function applyText(text: string, edits: Edit[]) {
  let out = "",
    at = 0;
  for (const e of edits) {
    out += text.slice(at, e.from) + e.insert;
    at = e.to;
  }
  return out + text.slice(at);
}

/*
 * Moves note anchors through a batch of edits (ascending, not overlapping). A note around a
 * replaced word keeps covering it with the new word; a note whose whole passage was replaced
 * keeps the replacement; a note whose passage was deleted is detached and keeps its excerpt.
 */
export function shiftNotes(notes: Note[], after: string, edits: Edit[]) {
  const place = (pos: number, side: "start" | "end") => {
    let shift = 0;
    for (const e of edits) {
      if (pos <= e.from) break;
      if (pos >= e.to) {
        shift += e.insert.length - (e.to - e.from);
        continue;
      }
      return e.from + shift + (side === "end" ? e.insert.length : 0);
    }
    return pos + shift;
  };
  return notes.map((n) => {
    if (n.detached) return n;
    const from = place(n.from, "start"),
      to = place(n.to, "end");
    if (to <= from) return { ...n, detached: true };
    return { ...anchor(after, from, to, n.text, n.tag), id: n.id };
  });
}

/*
 * Carries notes from one text to another, such as through a restore: the two texts are compared
 * word by word and each note moves with its passage. A note whose passage is gone is detached and
 * keeps its excerpt; a detached note whose passage is back (and found once) is attached again.
 * When the comparison takes too long, notes find their passage by quote instead.
 */
export function carryNotes(notes: Note[], before: string, after: string) {
  const parts = diffWordsWithSpace(before, after, { timeout: 300 });
  const reattach = (n: Note) =>
    n.quote ? recover({ ...n, detached: false }, after) : n;
  if (!parts) return notes.map(reattach);
  const edits: Edit[] = [];
  let at = 0;
  for (const p of parts) {
    const last = edits[edits.length - 1];
    const open = last && last.to === at;
    if (p.removed) {
      if (open) last.to += p.value.length;
      else edits.push({ from: at, to: at + p.value.length, insert: "" });
      at += p.value.length;
    } else if (p.added) {
      if (open) last.insert += p.value;
      else edits.push({ from: at, to: at, insert: p.value });
    } else at += p.value.length;
  }
  const moved = shiftNotes(
    notes.filter((n) => !n.detached),
    after,
    edits,
  );
  const byId = new Map(moved.map((n) => [n.id, n]));
  return notes.map((n) => (n.detached ? reattach(n) : byId.get(n.id)!));
}

/*
 * Applies plain-text edits to a chapter's Markdown. A round-trippable chapter is edited through
 * the editor's document, so formatting around a match is kept and the rest of the file is
 * written back unchanged; the replacement takes the formatting of the first character it
 * replaces.
 */
export function replaceInMarkdown(source: string, edits: Edit[]) {
  const doc = richDocument(source);
  if (!doc) return applyText(source, edits);
  const { positions } = projection(doc);
  const tr = new Transform(doc);
  for (const e of [...edits].reverse()) {
    const a = positions[e.from],
      b = positions[e.to];
    if (a === undefined || b === undefined)
      throw Error("A match could not be placed in the chapter.");
    if (e.insert)
      tr.replaceWith(
        a,
        b,
        doc.type.schema.text(e.insert, doc.nodeAt(a)?.marks),
      );
    else tr.delete(a, b);
  }
  const lead = source.match(/^\s*/)![0],
    tail = source.match(/\s*$/)![0];
  return lead + serializeDocument(tr.doc).trim() + tail;
}

export type ChapterMatches = {
  id: string;
  plain: string;
  matches: (Span & ReturnType<typeof excerpt>)[];
};
export function scanChapter(
  id: string,
  body: string,
  term: string,
  options: ReplaceOptions,
): ChapterMatches {
  const plain = manuscriptText(body);
  return {
    id,
    plain,
    matches: findMatches(plain, term, options).map((m) => ({
      ...m,
      ...excerpt(plain, m),
    })),
  };
}

// Replaces the chosen matches (by their order in the chapter) and moves the notes with them.
export function replaceChapter(
  body: string,
  notes: Note[],
  term: string,
  replacement: string,
  options: ReplaceOptions,
  chosen: number[],
) {
  const plain = manuscriptText(body);
  const keep = new Set(chosen);
  const edits = findMatches(plain, term, options)
    .filter((_, i) => keep.has(i))
    .map((m) => ({ ...m, insert: replacement }));
  const planned = applyText(plain, edits);
  const next = replaceInMarkdown(body, edits),
    after = manuscriptText(next);
  return {
    body: next,
    // If the saved text reads back differently than planned, notes find their passage by quote.
    notes:
      after === planned
        ? shiftNotes(notes, after, edits)
        : notes.map((n) => recover(n, after)),
    before: plain,
    after,
    count: edits.length,
  };
}
