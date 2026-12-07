import { useEffect, useRef, useState } from "react";
import { writes } from "./typewriter";

export const mac =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/.test(navigator.platform);
export const focusShortcut = mac ? "⌘⇧F" : "Ctrl+Shift+F";
const inText = (t: EventTarget | null) =>
  t instanceof Element && !!t.closest(".tiptap, textarea.source");

/*
 * Focus mode stays on across launches. While it is on in the editor, typing hides the sidebar,
 * breadcrumb and toolbar; moving the mouse, pressing Escape, tapping outside the text or
 * leaving the text brings them back until the next keystroke.
 */
export function useFocusMode(active: boolean) {
  const [on, setOn] = useState(() => localStorage.getItem("focus") === "on");
  const [hidden, setHidden] = useState(false);
  const moved = useRef(0);
  function toggle() {
    setOn((v) => {
      localStorage.setItem("focus", v ? "off" : "on");
      return !v;
    });
    setHidden(false);
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.shiftKey &&
        e.key.toLowerCase() === "f"
      ) {
        e.preventDefault();
        toggle();
      }
    }
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, []);
  useEffect(() => {
    if (!on || !active) return;
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") setHidden(false);
      else if (inText(e.target) && writes(e)) {
        moved.current = 0;
        setHidden(true);
      }
    }
    // Screen coordinates ignore the moves WebKit reports when the page scrolls under a still pointer.
    let last: { x: number; y: number } | undefined;
    function move(e: PointerEvent) {
      if (e.pointerType !== "mouse") return;
      if (last)
        moved.current +=
          Math.abs(e.screenX - last.x) + Math.abs(e.screenY - last.y);
      last = { x: e.screenX, y: e.screenY };
      if (moved.current > 12) setHidden(false);
    }
    function down(e: PointerEvent) {
      if (e.pointerType !== "mouse" && !inText(e.target)) setHidden(false);
    }
    function leave(e: FocusEvent) {
      if (inText(e.target) && !inText(e.relatedTarget)) setHidden(false);
    }
    document.addEventListener("keydown", key);
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerdown", down);
    document.addEventListener("focusout", leave);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("focusout", leave);
    };
  }, [on, active]);
  return { on, hidden: on && active && hidden, toggle };
}
export type Focus = ReturnType<typeof useFocusMode>;
