import { replaceChapter, scanChapter, type ReplaceOptions } from "./replace";
import type { Note } from "./projects";

/*
 * Project-wide scans and replacements parse every chapter's Markdown, so they run here instead
 * of on the typing path.
 */
type Request =
  | {
      kind: "scan";
      id: number;
      term: string;
      options: ReplaceOptions;
      chapters: { id: string; body: string }[];
    }
  | {
      kind: "apply";
      id: number;
      term: string;
      replacement: string;
      options: ReplaceOptions;
      chapters: { id: string; body: string; notes: Note[]; chosen: number[] }[];
    };

self.onmessage = ({ data }: MessageEvent<Request>) => {
  try {
    if (data.kind === "scan")
      self.postMessage({
        id: data.id,
        chapters: data.chapters
          .map((c) => {
            const { matches } = scanChapter(
              c.id,
              c.body,
              data.term,
              data.options,
            );
            return { id: c.id, matches };
          })
          .filter((c) => c.matches.length),
      });
    else
      self.postMessage({
        id: data.id,
        chapters: data.chapters.map((c) => ({
          id: c.id,
          // The match positions the replacement used, to compare with the preview.
          matches: scanChapter(
            c.id,
            c.body,
            data.term,
            data.options,
          ).matches.map((m) => m.from + ":" + m.to),
          ...replaceChapter(
            c.body,
            c.notes,
            data.term,
            data.replacement,
            data.options,
            c.chosen,
          ),
        })),
      });
  } catch (e) {
    self.postMessage({ id: data.id, error: String(e) });
  }
};
