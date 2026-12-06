import { diffWordsWithSpace, diffLines } from "diff";

self.onmessage = ({
  data,
}: MessageEvent<{ before: string; after: string }>) => {
  const { before, after } = data;
  const parts = diffWordsWithSpace(before, after, { timeout: 350 }) ??
    diffLines(before, after, { timeout: 350 }) ?? [
      { value: before, removed: true },
      { value: after, added: true },
    ];
  self.postMessage(parts);
};
