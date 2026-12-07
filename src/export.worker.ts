import { compile, type CompileOptions, type Format } from "./compile";
import { exportBook } from "./exporter";

// Compiling and packaging happen here so a long book never blocks typing.
type Request = {
  id: number;
  kind: "preview" | "export";
  chapters: { title: string; markdown: string }[];
  format: Format;
  options: CompileOptions;
};
self.onmessage = async (e: MessageEvent<Request>) => {
  const { id, kind, chapters, format, options } = e.data;
  try {
    if (kind === "preview") {
      const book = compile(chapters, options);
      self.postMessage({
        id,
        words: book.words,
        headings: book.chapters.map((c) => ({
          label: c.label,
          title: c.title,
        })),
      });
      return;
    }
    const result = await exportBook(chapters, format, options);
    self.postMessage(
      {
        id,
        bytes: result.bytes,
        words: result.book.words,
        replaced: result.replaced,
      },
      { transfer: [result.bytes.buffer] },
    );
  } catch (error) {
    self.postMessage({ id, error: String(error) });
  }
};
