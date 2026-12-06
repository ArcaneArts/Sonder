import { entries, mkdir, read, write } from "./files";
import { z } from "zod";

const revisionName = /^\d{13}-[\da-f-]{36}\.(?:base\.md|edit\.json)$/;
const patchSchema = z.object({
  base: z.string().regex(/^\d{13}-[\da-f-]{36}\.base\.md$/),
  start: z.number().int().nonnegative(),
  end: z.number().int().nonnegative(),
  text: z.string(),
});

export const revisionDirectory = (root: string, id: string) =>
  root + "/.sonder/revisions/" + id;

export async function listRevisions(dir: string) {
  await mkdir(dir);
  return (await entries(dir))
    .filter((row) => revisionName.test(row.name))
    .map((row) => row.name)
    .sort()
    .reverse();
}

export async function readRevision(dir: string, name: string) {
  const data = await read(dir + "/" + name);
  if (name.endsWith(".md")) return data;
  const patch = patchSchema.parse(JSON.parse(data));
  const base = await read(dir + "/" + patch.base);
  if (patch.start > patch.end || patch.end > base.length)
    throw Error("Invalid revision range.");
  return base.slice(0, patch.start) + patch.text + base.slice(patch.end);
}

// Each edit can be read independently using one session baseline.
export class RevisionWriter {
  private baseline?: { dir: string; name: string; body: string };

  async record(dir: string, before: string, after: string, save: string) {
    if (before === after) return;
    if (this.baseline?.dir !== dir) {
      const name = save + ".base.md";
      await mkdir(dir);
      await write(dir + "/" + name, before);
      this.baseline = { dir, name, body: before };
    }
    const { body, name } = this.baseline;
    let start = 0;
    const limit = Math.min(body.length, after.length);
    while (start < limit && body[start] === after[start]) start++;
    let tail = 0;
    while (
      tail < limit - start &&
      body[body.length - 1 - tail] === after[after.length - 1 - tail]
    )
      tail++;
    await write(
      dir + "/" + save + ".edit.json",
      JSON.stringify({
        base: name,
        start,
        end: body.length - tail,
        text: after.slice(start, after.length - tail),
      }),
    );
  }
}
