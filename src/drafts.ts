import { z } from "zod";
import { activitySchema, type Activity } from "./activity";
import { entries, mkdir, read, write } from "./files";
import {
  noteSchema,
  putNotes,
  type Note,
  type Item,
  type Project,
} from "./projects";
const schema = z.object({
  batch: z.string(),
  path: z.string(),
  doc: z.string(),
  base: z.string(),
  body: z.string(),
  notes: z.array(noteSchema),
  events: z.array(activitySchema),
});
const key = (root: string, id: string) => "draft:" + root + "/" + id;
export async function history(p: Project): Promise<Activity[]> {
  const dir = p.root + "/.sonder/activity";
  await mkdir(dir);
  const batches = (await entries(dir)).filter((f) => f.name.endsWith(".json"));
  const rows = await Promise.all(
    batches.map(async (f) =>
      z.array(activitySchema).parse(JSON.parse(await read(dir + "/" + f.name))),
    ),
  );
  return [...new Map(rows.flat().map((a) => [a.id, a])).values()];
}
export class Draft {
  private base: string;
  private batch = crypto.randomUUID();
  private events: Activity[] = [];
  private revision = 0;
  private saved = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private saving: Promise<void> = Promise.resolve();
  body: string;
  notes: Note[];
  constructor(
    readonly project: Project,
    readonly item: Item,
    text: string,
    notes: Note[],
    private status: (s: string) => void,
  ) {
    this.base = this.body = text;
    this.notes = notes;
  }
  restore() {
    const raw = localStorage.getItem(key(this.project.root, this.item.id));
    if (!raw) return;
    const d = schema.parse(JSON.parse(raw));
    this.body = d.body;
    this.base = d.base;
    this.notes = d.notes;
    this.events = d.events;
    this.batch = d.batch as typeof this.batch;
    this.revision++;
  }
  edit(text: string, notes: Note[], event: Activity | null) {
    this.body = text;
    this.notes = notes;
    if (event) this.events.push(event);
    this.revision++;
    this.journal();
    this.status("Saving…");
    clearTimeout(this.timer);
    this.timer = setTimeout(
      () => void this.flush().catch((e) => this.status(String(e))),
      450,
    );
  }
  private journal() {
    localStorage.setItem(
      key(this.project.root, this.item.id),
      JSON.stringify({
        batch: this.batch,
        path: this.item.path,
        doc: this.item.id,
        base: this.base,
        body: this.body,
        notes: this.notes,
        events: this.events,
      }),
    );
  }
  flush() {
    clearTimeout(this.timer);
    const job = this.saving
      .catch(() => {})
      .then(async () => {
        if (this.saved === this.revision) return;
        const version = this.revision,
          body = this.body,
          notes = this.notes,
          events = this.events.slice(),
          batch = this.batch;
        const path = this.project.root + "/" + this.item.path;
        const disk = await read(path);
        if (disk !== body && disk !== this.base) {
          const conflict = path + "." + batch + ".conflict.md";
          await write(conflict, body);
          throw Error(
            "The file changed outside Sonder. Your draft is preserved in " +
              conflict +
              ". Reopen the project to review both versions.",
          );
        }
        const dir = this.project.root + "/.sonder/activity";
        if (events.length) {
          await mkdir(dir);
          await write(dir + "/" + batch + ".json", JSON.stringify(events));
        }
        await putNotes(this.project, this.item.id, notes);
        if (disk !== body) await write(path, body);
        this.saved = version;
        this.base = body;
        this.events.splice(0, events.length);
        this.batch = crypto.randomUUID();
        if (this.saved === this.revision) {
          localStorage.removeItem(key(this.project.root, this.item.id));
          this.status("Saved");
        } else this.journal();
      });
    this.saving = job;
    return job;
  }
}
