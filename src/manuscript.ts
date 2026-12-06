import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { MarkdownManager } from "@tiptap/markdown";
import type { Node } from "@tiptap/pm/model";
const extensions = [StarterKit.configure({ link: { openOnClick: false } })];
const markdown = new MarkdownManager({ extensions });
const schema = getSchema(extensions);
export function manuscriptText(source: string) {
  const parsed = markdown.parse(source);
  return markdown.serialize(parsed).trim() === source.trim()
    ? projection(schema.nodeFromJSON(parsed)).text
    : source;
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
