import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { MarkdownManager } from "@tiptap/markdown";
import type { Node } from "@tiptap/pm/model";
const extensions = [
  StarterKit.configure({
    link: { openOnClick: false, protocols: ["sonder"] },
    trailingNode: false,
  }),
];
const markdown = new MarkdownManager({ extensions });
const schema = getSchema(extensions);
// The rich-text document for a chapter, when Markdown survives a round trip through it unchanged.
export function richDocument(source: string) {
  const parsed = markdown.parse(source);
  return markdown.serialize(parsed).trim() === source.trim()
    ? schema.nodeFromJSON(parsed)
    : undefined;
}
export const serializeDocument = (doc: Node) =>
  markdown.serialize(doc.toJSON());
export function manuscriptText(source: string) {
  const doc = richDocument(source);
  return doc ? projection(doc).text : source;
}
export type LinkRange = { from: number; to: number; href: string };
export function projection(doc: Node) {
  let text = "";
  const positions: number[] = [];
  // Links in plain-text offsets; adjacent pieces of one link are joined.
  const links: LinkRange[] = [];
  let blocks = 0;
  doc.descendants((n, pos) => {
    if (n.isTextblock) {
      if (blocks++) text += "\n";
      positions[text.length] = pos + 1;
    }
    if (n.isText) {
      const value = n.text || "";
      for (let i = 0; i <= value.length; i++)
        positions[text.length + i] = pos + i;
      const href = n.marks.find((m) => m.type.name === "link")?.attrs.href;
      if (href) {
        const last = links[links.length - 1];
        if (last && last.href === href && last.to === text.length)
          last.to += value.length;
        else
          links.push({
            from: text.length,
            to: text.length + value.length,
            href,
          });
      }
      text += value;
    }
    if (n.type.name === "hardBreak") {
      positions[text.length] = pos;
      text += "\n";
      positions[text.length] = pos + 1;
    }
  });
  return { text, positions, links };
}

// A chapter's plain text and its links. In a chapter shown as source, links are found in the Markdown.
export function readChapter(source: string): {
  text: string;
  links: LinkRange[];
} {
  const doc = richDocument(source);
  if (doc) {
    const { text, links } = projection(doc);
    return { text, links };
  }
  const links = Array.from(
    source.matchAll(/\[[^\]\n]*\]\(([a-z]+:[^)\s]+)\)/g),
    (m) => ({ from: m.index, to: m.index + m[0].length, href: m[1] }),
  );
  return { text: source, links };
}
