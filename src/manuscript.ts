import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { MarkdownManager } from "@tiptap/markdown";
import type { Node } from "@tiptap/pm/model";
const extensions = [
  StarterKit.configure({
    link: { openOnClick: false },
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
export function projection(doc: Node) {
  let text = "";
  const positions: number[] = [];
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
      text += value;
    }
    if (n.type.name === "hardBreak") {
      positions[text.length] = pos;
      text += "\n";
      positions[text.length] = pos + 1;
    }
  });
  return { text, positions };
}
