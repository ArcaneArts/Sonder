import {
  ScrollMaterial,
  SheetFooter,
  useScrollSurface,
} from "./ScrollMaterial";
import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";

export function Sheet({
  title,
  close,
  children,
  deliberate = false,
}: {
  deliberate?: boolean;
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const surface = useScrollSurface<HTMLDivElement>();
  const start = useRef<number | null>(null);
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    function resize() {
      // The iOS shell reports where the keyboard (with its accessory bar) starts, because
      // WKWebView keeps the visual viewport full height underneath it.
      const top = (window as { sonderKeyboardTop?: number | null })
        .sonderKeyboardTop;
      if (typeof top === "number") {
        setInset(Math.max(0, innerHeight - top));
        return;
      }
      setInset(
        viewport
          ? Math.max(0, innerHeight - viewport.height - viewport.offsetTop)
          : 0,
      );
    }
    resize();
    // iOS scrolls the visual viewport after the keyboard opens, which changes the inset again.
    viewport?.addEventListener("resize", resize);
    viewport?.addEventListener("scroll", resize);
    window.addEventListener("sonder-keyboard", resize);
    return () => {
      viewport?.removeEventListener("resize", resize);
      viewport?.removeEventListener("scroll", resize);
      window.removeEventListener("sonder-keyboard", resize);
    };
  }, []);
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="backdrop" />
        <Dialog.Content
          ref={surface.ref}
          onPointerDownOutside={(e) => {
            if (deliberate) e.preventDefault();
          }}
          aria-describedby={undefined}
          className="dialog"
          style={{ "--keyboard": inset + "px" } as React.CSSProperties}
          onTouchStart={(e) => {
            start.current =
              e.currentTarget.scrollTop === 0 ? e.touches[0].clientY : null;
          }}
          onTouchEnd={(e) => {
            if (
              !deliberate &&
              innerWidth < 640 &&
              start.current !== null &&
              e.changedTouches[0].clientY - start.current > 90
            )
              close();
          }}
        >
          <div className="sheet-inner">
            <header className="sheet-heading">
              <ScrollMaterial />
              <Dialog.Title>{title}</Dialog.Title>
              <Dialog.Close aria-label="Close">
                <X size={18} />
              </Dialog.Close>
            </header>
            {children}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function NameDialog({
  title,
  label,
  initial = "",
  action,
  submit,
  close,
}: {
  title: string;
  label: string;
  initial?: string;
  action: string;
  submit: (value: string) => Promise<void>;
  close: () => void;
}) {
  const [value, setValue] = useState(initial),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <Sheet title={title} close={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          try {
            await submit(value);
            close();
          } catch (e) {
            setError(String(e));
            setBusy(false);
          }
        }}
      >
        <label>
          {label}
          <input
            autoFocus
            onFocus={(e) => {
              if (initial) e.currentTarget.select();
            }}
            required
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <SheetFooter>
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            {action}
          </button>
        </SheetFooter>
      </form>
    </Sheet>
  );
}
