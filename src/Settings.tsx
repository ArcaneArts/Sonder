import { useState, type CSSProperties } from "react";
import { focusShortcut } from "./FocusMode";
import { authorKey } from "./ExportView";

function useChoice<T extends string>(
  key: string,
  choices: readonly T[],
  fallback: T,
) {
  const [value, setValue] = useState<T>(() => {
    const stored = localStorage.getItem(key);
    return choices.find((choice) => choice === stored) ?? fallback;
  });
  function change(next: string) {
    const choice = choices.find((option) => option === next);
    if (choice !== undefined) {
      localStorage.setItem(key, choice);
      setValue(choice);
    }
  }
  return { value, change, choices };
}

const fonts = {
  "System sans": "system-ui, sans-serif",
  Georgia: "Georgia, serif",
  Palatino: 'Palatino, "Palatino Linotype", serif',
  Helvetica: "Helvetica, Arial, sans-serif",
  Monospace: "ui-monospace, monospace",
};
const spacing = { Compact: 1.4, Standard: 1.65, Relaxed: 1.9 };
const widths = { Focused: "68ch", Wide: "96ch", Full: "100%" };

export function usePreferences() {
  const theme = useChoice(
    "theme",
    ["system", "light", "dark"] as const,
    "system",
  );
  const font = useChoice(
    "writing.font",
    Object.keys(fonts) as (keyof typeof fonts)[],
    "System sans",
  );
  const size = useChoice(
    "writing.size",
    ["14", "16", "18", "20", "22", "24", "28", "32"],
    "18",
  );
  const leading = useChoice(
    "writing.leading",
    Object.keys(spacing) as (keyof typeof spacing)[],
    "Standard",
  );
  const width = useChoice(
    "writing.width",
    Object.keys(widths) as (keyof typeof widths)[],
    "Wide",
  );
  const dim = useChoice("focus.dim", ["on", "off"] as const, "on");
  const typewriter = useChoice(
    "focus.typewriter",
    ["on", "off"] as const,
    "on",
  );
  const style = {
    "--writing-font": fonts[font.value],
    "--writing-size": size.value + "px",
    "--writing-leading": spacing[leading.value],
    "--writing-width": widths[width.value],
  } as CSSProperties;
  return { theme, font, size, leading, width, dim, typewriter, style };
}

export function Settings({
  prefs,
}: {
  prefs: ReturnType<typeof usePreferences>;
}) {
  function row(
    label: string,
    setting: ReturnType<typeof useChoice>,
    suffix = "",
  ) {
    return (
      <label className="preference">
        <span>{label}</span>
        <select
          value={setting.value}
          onChange={(event) => setting.change(event.target.value)}
        >
          {setting.choices.map((option) => (
            <option key={option} value={option}>
              {option.charAt(0).toUpperCase() + option.slice(1)}
              {suffix}
            </option>
          ))}
        </select>
      </label>
    );
  }
  const [author, setAuthor] = useState(() => {
    try {
      return localStorage.getItem(authorKey) ?? "";
    } catch {
      return "";
    }
  });
  return (
    <div className="settings view">
      <h1>Settings</h1>
      <section>
        <h2>Appearance</h2>
        {row("Theme", prefs.theme)}
      </section>
      <section>
        <h2>Manuscript</h2>
        {row("Font", prefs.font)}
        {row("Font size", prefs.size, " px")}
        {row("Line spacing", prefs.leading)}
        {row("Text width", prefs.width)}
      </section>
      <section>
        <h2>Focus mode</h2>
        <p className="setting-help">
          Turn it on from the chapter toolbar or with {focusShortcut}. Typing
          hides everything but the text; move the pointer or press Escape to
          bring it back.
        </p>
        {row("Dim other paragraphs", prefs.dim)}
        {row("Keep the line you're writing mid-screen", prefs.typewriter)}
      </section>
      <section>
        <h2>Export</h2>
        <label className="preference">
          <span>Author name</span>
          <input
            value={author}
            placeholder="For title pages"
            autoComplete="name"
            onChange={(e) => {
              setAuthor(e.target.value);
              localStorage.setItem(authorKey, e.target.value);
            }}
          />
        </label>
      </section>
      <section>
        <h2>Preview</h2>
        <p className="writing-preview">
          By morning the tide had turned. A single light was still burning in
          the house across the water.
        </p>
      </section>
    </div>
  );
}
