/*
 * Focus mode helpers. Markdown source separates paragraphs with blank lines, so the current
 * paragraph is the run of non-blank lines around the caret.
 */
export type Span = { from: number; to: number };

export function paragraphs(text: string): Span[] {
  const spans: Span[] = [];
  const gap = /\n[ \t]*\n(?:[ \t]*\n)*/g;
  let from = 0;
  for (const m of text.matchAll(gap)) {
    spans.push({ from, to: m.index });
    from = m.index + m[0].length;
  }
  spans.push({ from, to: text.length });
  return spans;
}

// The paragraph holding the caret. A caret inside a blank gap belongs to the paragraph after it.
export function paragraphAt(text: string, caret: number): Span {
  const all = paragraphs(text);
  return (
    all.find((p) => caret >= p.from && caret <= p.to) ??
    all.find((p) => p.from >= caret) ??
    all[all.length - 1]
  );
}

/*
 * How far to scroll so the caret line sits at `ratio` of the visible height. Positive scrolls
 * the page up. Small offsets are left alone so the page doesn't twitch within a line.
 */
export function typewriterShift(
  caret: { top: number; bottom: number },
  view: { top: number; height: number },
  ratio = 0.45,
  slack = 4,
) {
  const line = (caret.top + caret.bottom) / 2;
  const target = view.top + view.height * ratio;
  const shift = line - target;
  return Math.abs(shift) <= slack ? 0 : Math.round(shift);
}

// Keys that put text into the chapter, as opposed to shortcuts and navigation.
export function writes(e: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey?: boolean;
}) {
  if (e.metaKey || e.ctrlKey) return false;
  return (
    e.key.length === 1 ||
    ["Enter", "Backspace", "Delete", "Tab"].includes(e.key)
  );
}
