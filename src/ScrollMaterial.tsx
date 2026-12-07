import { useLayoutEffect, useState, type ReactNode } from "react";

// Each progressively smaller radius reaches a little farther into the text.
const layers = Array.from({ length: 8 }, (_, index) => {
  const fraction = (index + 1) / 8;
  const radius = 16 * fraction * fraction;
  const mask =
    "linear-gradient(var(--fade-direction), black calc(100% - var(--feather) * " +
    fraction +
    "), transparent calc(100% - var(--feather) * " +
    index / 8 +
    "))";
  return {
    backdropFilter: "blur(" + radius + "px)",
    WebkitBackdropFilter: "blur(" + radius + "px)",
    maskImage: mask,
    WebkitMaskImage: mask,
  };
});
export function ScrollMaterial({ edge = "top" }: { edge?: "top" | "bottom" }) {
  return (
    <span aria-hidden="true" className={"scroll-material " + edge}>
      {layers.map((style, i) => (
        <i key={i} style={style} />
      ))}
      <i className="material-tint" />
    </span>
  );
}
export function SheetFooter({ children }: { children: ReactNode }) {
  return (
    <footer className="sheet-actions">
      <ScrollMaterial edge="bottom" />
      {children}
    </footer>
  );
}
export function useScrollSurface<T extends HTMLElement>() {
  const [el, ref] = useState<T | null>(null);
  useLayoutEffect(() => {
    if (!el) return;
    const measure = () => {
      const top = el.scrollTop > 1,
        bottom = el.scrollHeight - el.clientHeight - el.scrollTop > 1;
      el.dataset.top = String(top);
      el.dataset.bottom = String(bottom);
      const header = el.querySelector<HTMLElement>(".workspace-bar");
      if (header) {
        const height = header.offsetHeight;
        el.style.setProperty("--workspace-bar-height", height + "px");
        const tools = el.querySelector<HTMLElement>(".tools");
        if (tools)
          el.style.setProperty("--tools-height", tools.offsetHeight + "px");
        if (tools)
          tools.dataset.pinned = String(
            top &&
              tools.getBoundingClientRect().top <=
                el.getBoundingClientRect().top + height + 1,
          );
      }
    };
    const resize = new ResizeObserver(measure);
    resize.observe(el);
    for (const child of el.children) resize.observe(child);
    const header = el.querySelector(".workspace-bar");
    if (header) resize.observe(header);
    const mutations = new MutationObserver(measure);
    mutations.observe(el, { subtree: true, childList: true });
    el.addEventListener("scroll", measure, { passive: true });
    measure();
    return () => {
      el.removeEventListener("scroll", measure);
      resize.disconnect();
      mutations.disconnect();
    };
  }, [el]);
  return { ref, element: el };
}
