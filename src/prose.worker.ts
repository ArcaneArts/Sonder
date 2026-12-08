import { readChapter } from "./manuscript";
import {
  addCounts,
  countChapter,
  summarize,
  type ProseCounts,
  type Speaker,
} from "./prose";

// Prose statistics parse and count every chapter, so they run here instead of on the page.
self.onmessage = ({
  data,
}: MessageEvent<{
  id: number;
  projects: {
    root: string;
    characters: Speaker[];
    chapters: { id: string; body: string }[];
  }[];
}>) => {
  try {
    let total: ProseCounts | undefined;
    const chapters = data.projects.flatMap((p) =>
      p.chapters.map((c) => {
        const counts = countChapter({
          id: c.id,
          ...readChapter(c.body),
          // Speaker ids are scoped to their project, since two projects can share an id.
          characters: p.characters.map((s) => ({
            ...s,
            id: p.root + "\n" + s.id,
          })),
        });
        total = total ? addCounts(total, counts) : counts;
        return { root: p.root, id: c.id, summary: summarize(counts) };
      }),
    );
    self.postMessage({
      id: data.id,
      total: total ? summarize(total) : undefined,
      chapters,
    });
  } catch (e) {
    self.postMessage({ id: data.id, error: String(e) });
  }
};
