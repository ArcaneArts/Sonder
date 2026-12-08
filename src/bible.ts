import { findMatches } from "./replace.ts";
import type { LinkRange } from "./manuscript.ts";
import { bibleFolder, inBible } from "./chapters.ts";

/*
 * The story bible is a visible folder of Markdown files, one per character, place or other
 * entry, each opening with front matter:
 *
 *   ---
 *   id: 6f1c…
 *   type: Character
 *   name: Ann Hale
 *   aliases: Ann, Annie
 *   summary: The harbourmaster's daughter.
 *   ---
 *
 *   Notes in Markdown.
 *
 * The id never changes, so a mention written as [Ann](sonder:entity/<id>) keeps pointing at
 * the entry after a rename. Keys Sonder doesn't know are kept as they are.
 */
export { bibleFolder, inBible };
export const kinds = ["Character", "Place", "Object", "Other"] as const;
export type Kind = (typeof kinds)[number];
export type Entity = {
  id: string;
  kind: Kind;
  name: string;
  aliases: string[];
  summary: string;
  body: string;
  path: string;
  // Front-matter lines Sonder doesn't use, kept in their order.
  extra: string[];
};

const known = ["id", "type", "name", "aliases", "summary"];
const decode = (raw: string) => {
  const v = raw.trim();
  if (v.startsWith('"')) {
    try {
      return String(JSON.parse(v));
    } catch {
      return v;
    }
  }
  return v;
};
// Plain values stay readable; anything a front-matter reader could misread is quoted.
const encode = (v: string) =>
  /^\s|\s$|^["'[{>|&*!%@`#]|: | #|^$/.test(v) ? JSON.stringify(v) : v;
const titleOf = (path: string) =>
  (path.split("/").pop() ?? path).replace(/\.(md|markdown|txt)$/i, "");

export function parseEntity(text: string, path: string, fallbackId: string) {
  const fields = new Map<string, string>();
  const extra: string[] = [];
  let body = text;
  const head = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (head) {
    body = text.slice(head[0].length).replace(/^\r?\n/, "");
    for (const line of head[1].split(/\r?\n/)) {
      const m = /^([A-Za-z][\w-]*):(.*)$/.exec(line);
      if (m && known.includes(m[1].toLowerCase()))
        fields.set(m[1].toLowerCase(), m[2]);
      else extra.push(line);
    }
  }
  const aliasesRaw = fields.get("aliases")?.trim() ?? "";
  let aliases: string[] = [];
  if (aliasesRaw.startsWith("[")) {
    try {
      aliases = (JSON.parse(aliasesRaw) as unknown[]).map(String);
    } catch {
      aliases = aliasesRaw.slice(1, -1).split(",").map(decode);
    }
  } else aliases = aliasesRaw.split(",").map(decode);
  const type = decode(fields.get("type") ?? "");
  return {
    id: decode(fields.get("id") ?? "") || fallbackId,
    kind: (kinds as readonly string[]).includes(type)
      ? (type as Kind)
      : "Other",
    name: decode(fields.get("name") ?? "") || titleOf(path),
    aliases: aliases.map((a) => a.trim()).filter(Boolean),
    summary: decode(fields.get("summary") ?? ""),
    body,
    path,
    extra,
  } satisfies Entity;
}

export function serializeEntity(e: Entity) {
  const aliases = e.aliases.some((a) => a.includes(","))
    ? JSON.stringify(e.aliases)
    : e.aliases.map(encode).join(", ");
  const lines = [
    "id: " + encode(e.id),
    "type: " + e.kind,
    "name: " + encode(e.name),
    ...(e.aliases.length ? ["aliases: " + aliases] : []),
    ...(e.summary ? ["summary: " + encode(e.summary)] : []),
    ...e.extra,
  ];
  return "---\n" + lines.join("\n") + "\n---\n" + (e.body ? "\n" + e.body : "");
}

export const entityHref = (id: string) => "sonder:entity/" + id;
export const entityFromHref = (href: string | null | undefined) =>
  href?.startsWith("sonder:entity/") ? href.slice(14) : undefined;

// A file name for a new entry that doesn't collide with another in the folder.
export function entityPath(name: string, taken: Set<string>) {
  const base =
    name
      .trim()
      .replace(/[/\\:\x00-\x1f]/g, "-")
      .replace(/^\.+/, "") || "Entry";
  for (let n = 1; ; n++) {
    const path = bibleFolder + "/" + base + (n > 1 ? " " + n : "") + ".md";
    if (!taken.has(path.toLowerCase())) return path;
  }
}

/*
 * Mentions of an entry in a chapter: links to it, plus its name or an alias written as a
 * whole word with the same capitals. Overlaps count once, so a linked "Ann" is one mention.
 */
export function mentions(
  text: string,
  links: LinkRange[],
  e: Pick<Entity, "id" | "name" | "aliases">,
) {
  const spans = [
    ...links.filter((l) => entityFromHref(l.href) === e.id),
    ...[e.name, ...e.aliases]
      .filter(Boolean)
      .flatMap((n) =>
        findMatches(text, n, { caseSensitive: true, wholeWord: true }),
      ),
  ].sort((a, b) => a.from - b.from || b.to - a.to);
  let count = 0,
    end = -1;
  for (const s of spans) {
    if (s.from < end) {
      end = Math.max(end, s.to);
      continue;
    }
    count++;
    end = s.to;
  }
  return count;
}

export type Appearance = {
  chapters: { id: string; count: number }[];
  total: number;
  first?: string;
  last?: string;
};
// Chapters arrive in reading order, so the first and last with a mention are the first and last appearance.
export function appearances(
  chapters: { id: string; text: string; links: LinkRange[] }[],
  e: Pick<Entity, "id" | "name" | "aliases">,
): Appearance {
  const rows = chapters
    .map((c) => ({ id: c.id, count: mentions(c.text, c.links, e) }))
    .filter((r) => r.count);
  return {
    chapters: rows,
    total: rows.reduce((n, r) => n + r.count, 0),
    first: rows[0]?.id,
    last: rows[rows.length - 1]?.id,
  };
}

// Entries for an @ query: names and aliases that start with it, then ones that contain it.
export function suggest(entities: Entity[], query: string, limit = 6) {
  const q = query.toLocaleLowerCase();
  const score = (e: Entity) => {
    const names = [e.name, ...e.aliases].map((n) => n.toLocaleLowerCase());
    if (names.some((n) => n.startsWith(q))) return 0;
    if (names.some((n) => n.split(/\s+/).some((w) => w.startsWith(q))))
      return 1;
    if (names.some((n) => n.includes(q))) return 2;
    return 3;
  };
  return entities
    .map((e) => ({ e, s: score(e) }))
    .filter((r) => r.s < 3)
    .sort((a, b) => a.s - b.s || a.e.name.localeCompare(b.e.name))
    .slice(0, limit)
    .map((r) => r.e);
}

// The @ query just before the caret, if the writer is typing one.
export function mentionQuery(before: string) {
  const m = /(?:^|[\s(“"‘'—-])@([\p{L}\p{N}'’.-]{0,40})$/u.exec(before);
  return m ? m[1] : undefined;
}
