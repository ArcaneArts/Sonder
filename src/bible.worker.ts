import { appearances, type Entity } from "./bible";
import { readChapter } from "./manuscript";

// Counting mentions parses every chapter, so it runs here instead of on the typing path.
self.onmessage = ({
  data,
}: MessageEvent<{
  id: number;
  chapters: { id: string; body: string }[];
  entities: Pick<Entity, "id" | "name" | "aliases">[];
}>) => {
  try {
    const chapters = data.chapters.map((c) => ({
      id: c.id,
      ...readChapter(c.body),
    }));
    self.postMessage({
      id: data.id,
      result: Object.fromEntries(
        data.entities.map((e) => [e.id, appearances(chapters, e)]),
      ),
    });
  } catch (e) {
    self.postMessage({ id: data.id, error: String(e) });
  }
};
