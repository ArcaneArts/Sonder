import { difference, type EditRange } from "./activity.ts";
import type { Note } from "./projects";
export function anchor(
  body: string,
  from: number,
  to: number,
  text: string,
  tag: string,
): Note {
  return {
    id: crypto.randomUUID(),
    from,
    to,
    quote: body.slice(from, to),
    before: body.slice(Math.max(0, from - 24), from),
    after: body.slice(to, to + 24),
    text,
    tag,
    detached: false,
  };
}
export function recover(note: Note, body: string): Note {
  if (note.detached) return note;
  const positions: number[] = [];
  let cursor = 0;
  while (note.quote) {
    const i = body.indexOf(note.quote, cursor);
    if (i < 0) break;
    positions.push(i);
    cursor = i + 1;
  }
  const ranked = positions
    .map((i) => ({
      i,
      score:
        Number(!!note.before && body.slice(0, i).endsWith(note.before)) +
        Number(
          !!note.after &&
            body.slice(i + note.quote.length).startsWith(note.after),
        ),
    }))
    .sort((a, b) => b.score - a.score);
  if (!ranked[0] || (ranked[1] && ranked[0].score === ranked[1].score))
    return { ...note, detached: true };
  const from = ranked[0].i;
  return { ...note, from, to: from + note.quote.length };
}
export function remap(
  notes: Note[],
  before: string,
  after: string,
  preferred?: number,
  exact?: EditRange,
): Note[] {
  const d = difference(before, after, preferred, exact),
    offset = d.added.length - d.removed.length;
  return notes.map((n) => {
    if (n.detached) return n;
    let { from, to } = n;
    if (d.end <= from) {
      from += offset;
      to += offset;
    } else if (d.start < to) {
      if (d.start <= from && d.end >= to) return { ...n, detached: true };
      if (d.start < from) from = d.start + d.added.length;
      to = d.end < to ? to + offset : d.start;
      if (to <= from) return { ...n, detached: true };
    }
    return { ...anchor(after, from, to, n.text, n.tag), id: n.id };
  });
}
