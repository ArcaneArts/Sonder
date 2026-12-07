import { useEffect, useRef, useState, type PointerEvent } from "react";

type Target = { group: string; id: string; index: number };
type Pending = {
  group: string;
  id: string;
  x: number;
  y: number;
  touch: boolean;
  armed: boolean;
  active: boolean;
  index: number;
  timer?: ReturnType<typeof setTimeout>;
};

/*
 * Rows reorder with the pointer. A mouse drags after a few pixels of travel. A finger holds
 * still briefly to lift the row; lifting without moving opens the row's actions instead.
 * Alt+Arrow keys move a focused row, and a live region announces the new position.
 */
export function useReorder({
  move,
  hold,
}: {
  move: (group: string, id: string, index: number) => void;
  hold?: (id: string) => void;
}) {
  const [target, setTarget] = useState<Target>();
  const [lifted, setLifted] = useState("");
  const [message, setMessage] = useState("");
  const pending = useRef<Pending | null>(null);
  const handlers = useRef({ move, hold });
  handlers.current = { move, hold };
  const cleanup = useRef<() => void>(() => {});
  useEffect(() => () => cleanup.current(), []);

  function siblings(group: string) {
    return Array.from(
      document.querySelectorAll<HTMLElement>("[data-reorder-group]"),
    ).filter((e) => e.dataset.reorderGroup === group);
  }
  function indexAt(group: string, id: string, y: number) {
    return siblings(group)
      .filter((e) => e.dataset.reorderId !== id)
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.top + r.height / 2 < y;
      }).length;
  }
  function start(e: PointerEvent<HTMLElement>, group: string, id: string) {
    if (e.button !== 0 || (e.target as Element).closest("[data-no-drag]"))
      return;
    cleanup.current();
    const touch = e.pointerType !== "mouse";
    const state: Pending = {
      group,
      id,
      x: e.clientX,
      y: e.clientY,
      touch,
      armed: !touch,
      active: false,
      index: 0,
    };
    pending.current = state;
    if (touch)
      state.timer = setTimeout(() => {
        state.armed = true;
        setLifted(id);
        navigator.vibrate?.(8);
      }, 380);
    const onMove = (ev: globalThis.PointerEvent) => {
      const distance = Math.hypot(ev.clientX - state.x, ev.clientY - state.y);
      if (!state.armed) {
        if (distance > 8) finish(false);
        return;
      }
      if (!state.active) {
        if (distance < 5) return;
        state.active = true;
        setLifted(id);
      }
      ev.preventDefault();
      state.index = indexAt(group, id, ev.clientY);
      setTarget({ group, id, index: state.index });
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    // Once a row is lifted, the finger moves the row instead of scrolling the list.
    const onTouch = (ev: TouchEvent) => {
      if (state.armed) ev.preventDefault();
    };
    const swallow = (ev: MouseEvent) => {
      ev.stopPropagation();
      ev.preventDefault();
    };
    function finish(commit: boolean) {
      clearTimeout(state.timer);
      removeEventListener("pointermove", onMove);
      removeEventListener("pointerup", onUp);
      removeEventListener("pointercancel", onCancel);
      document.removeEventListener("touchmove", onTouch);
      pending.current = null;
      setTarget(undefined);
      setLifted("");
      if (commit && state.active) {
        // The click that follows a drag must not open the row.
        addEventListener("click", swallow, { capture: true, once: true });
        setTimeout(() => removeEventListener("click", swallow, true), 0);
        handlers.current.move(group, id, state.index);
      } else if (commit && state.touch && state.armed) {
        addEventListener("click", swallow, { capture: true, once: true });
        setTimeout(() => removeEventListener("click", swallow, true), 0);
        handlers.current.hold?.(id);
      }
      cleanup.current = () => {};
    }
    addEventListener("pointermove", onMove);
    addEventListener("pointerup", onUp);
    addEventListener("pointercancel", onCancel);
    document.addEventListener("touchmove", onTouch, { passive: false });
    cleanup.current = () => finish(false);
  }

  function row(group: string, id: string, label: string) {
    const list = target?.group === group ? siblings(group) : [];
    const others = list.filter((e) => e.dataset.reorderId !== target?.id);
    let drop: "before" | "after" | undefined;
    if (target && target.group === group && target.id !== id) {
      const position = others.findIndex((e) => e.dataset.reorderId === id);
      if (position === target.index) drop = "before";
      else if (position === others.length - 1 && target.index === others.length)
        drop = "after";
    }
    return {
      "data-reorder-group": group,
      "data-reorder-id": id,
      "data-lifted": lifted === id ? "true" : undefined,
      "data-drop": drop,
      onPointerDown: (e: PointerEvent<HTMLElement>) => start(e, group, id),
      onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
        if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
        e.preventDefault();
        const ids = siblings(group).map((x) => x.dataset.reorderId);
        const from = ids.indexOf(id);
        const to = from + (e.key === "ArrowUp" ? -1 : 1);
        if (from < 0 || to < 0 || to >= ids.length) return;
        handlers.current.move(group, id, to);
        setMessage(
          label + " moved to position " + (to + 1) + " of " + ids.length,
        );
        const focused = document.activeElement as HTMLElement | null;
        requestAnimationFrame(() => focused?.focus());
      },
    };
  }
  const announcer = (
    <span className="visually-hidden" role="status" aria-live="polite">
      {message}
    </span>
  );
  return { row, announcer, dragging: !!target };
}
