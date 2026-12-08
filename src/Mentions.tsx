import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Entity } from "./bible";

type Rect = { top: number; bottom: number; left: number };

/*
 * Keeps a floating box beside a line of text, inside the window and above the software keyboard.
 * It measures again whenever the page scrolls or the keyboard moves, since iOS scrolls the
 * chapter to reveal the caret after the box first appears.
 */
function useFloating(anchor: () => Rect | undefined, key: unknown) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ top: number; left: number }>();
  const measure = useRef(() => {});
  measure.current = () => {
    const el = box.current;
    const at = anchor();
    if (!el || !at) return;
    const keyboard = (window as { sonderKeyboardTop?: number | null })
      .sonderKeyboardTop;
    const floor = Math.min(innerHeight, keyboard ?? Infinity) - 8;
    const { width, height } = el.getBoundingClientRect();
    const below = at.bottom + 6;
    const next = {
      top: below + height <= floor ? below : Math.max(8, at.top - 6 - height),
      left: Math.max(16, Math.min(at.left, innerWidth - width - 16)),
    };
    setPlace((p) =>
      p && p.top === next.top && p.left === next.left ? p : next,
    );
  };
  useLayoutEffect(() => measure.current(), [key]);
  useEffect(() => {
    let frame = 0;
    const again = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => measure.current());
    };
    const viewport = window.visualViewport;
    window.addEventListener("scroll", again, true);
    window.addEventListener("resize", again);
    window.addEventListener("sonder-keyboard", again);
    viewport?.addEventListener("resize", again);
    viewport?.addEventListener("scroll", again);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", again, true);
      window.removeEventListener("resize", again);
      window.removeEventListener("sonder-keyboard", again);
      viewport?.removeEventListener("resize", again);
      viewport?.removeEventListener("scroll", again);
    };
  }, []);
  return {
    ref: box,
    // Page coordinates: iOS scrolls the page under the keyboard, which moves fixed boxes off their text.
    style: place
      ? { top: place.top + scrollY, left: place.left + scrollX }
      : { top: 0, left: 0, visibility: "hidden" as const },
  };
}

// Entries that match an @ being typed. Arrow keys move, Enter or Tab inserts, Escape closes.
export function MentionMenu({
  items,
  index,
  anchor,
  pick,
}: {
  items: Entity[];
  index: number;
  // Where the @ is now, measured each time the box is placed.
  anchor: () => Rect | undefined;
  pick: (i: number) => void;
}) {
  const float = useFloating(anchor, items.map((e) => e.id).join());
  // In the body, so no transformed ancestor shifts where a fixed box lands.
  return createPortal(
    <div
      ref={float.ref}
      className="mention-menu"
      style={float.style}
      role="listbox"
      aria-label="Story bible entries"
    >
      {items.map((e, i) => (
        <div
          key={e.id}
          id={"mention-" + e.id}
          role="option"
          aria-selected={i === index}
          // Keep the caret in the chapter while choosing.
          onMouseDown={(ev) => ev.preventDefault()}
          onClick={() => pick(i)}
        >
          <strong>{e.name}</strong>
          <small>{e.kind}</small>
        </div>
      ))}
    </div>,
    document.body,
  );
}

// The card shown when pointing at a mention, or after a long press on a touch screen.
export function MentionCard({
  entity,
  anchor,
  open,
  touch,
}: {
  entity?: Entity;
  anchor: () => Rect | undefined;
  open: () => void;
  touch: boolean;
}) {
  const float = useFloating(anchor, entity?.id);
  return createPortal(
    <div
      ref={float.ref}
      className="mention-card"
      data-touch={touch}
      style={float.style}
      role="dialog"
      aria-label={entity ? entity.name : "Missing entry"}
    >
      {entity ? (
        <>
          <small>{entity.kind}</small>
          <strong>{entity.name}</strong>
          <p className={entity.summary ? "" : "placeholder"}>
            {entity.summary || "No summary yet."}
          </p>
          {touch ? (
            <button className="primary" onClick={open}>
              Open entry
            </button>
          ) : (
            <small>Click to open the entry.</small>
          )}
        </>
      ) : (
        <p>This entry is no longer in the story bible.</p>
      )}
    </div>,
    document.body,
  );
}
