import { revisionDirectory, RevisionWriter } from "./revisions";
import { z } from "zod";
import {
  activitySchema,
  digest,
  outsideEdit,
  snapshot,
  uniqueEvents,
  type Activity,
} from "./activity";
import { manuscriptText } from "./manuscript";
import { entries, mkdir, read, write, saveChapter } from "./files";
import {
  noteSchema,
  openProject,
  putNotes,
  type Note,
  type Item,
  type Project,
} from "./projects";
const schema = z.object({
  batch: z.string(),
  savedAt: z.number().optional(),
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
  const rows: Activity[] = [];
  for (let i = 0; i < batches.length; i += 16) {
    const chunk = await Promise.all(
      batches
        .slice(i, i + 16)
        .map(async (f) =>
          z
            .array(activitySchema)
            .parse(JSON.parse(await read(dir + "/" + f.name))),
        ),
    );
    for (const batch of chunk) for (const event of batch) rows.push(event);
  }
  return uniqueEvents(rows);
}
async function persistEvents(p: Project, events: Activity[]) {
  const dir = p.root + "/.sonder/activity";
  await mkdir(dir);
  const groups = new Map<string, Activity[]>();
  for (const e of events) {
    const file = e.day + "-" + e.session + ".json";
    groups.set(file, [...(groups.get(file) || []), e]);
  }
  const files = new Set((await entries(dir)).map((e) => e.name));
  for (const [file, batch] of groups) {
    const prior = files.has(file)
      ? z.array(activitySchema).parse(JSON.parse(await read(dir + "/" + file)))
      : [];
    await write(
      dir + "/" + file,
      JSON.stringify(uniqueEvents([...prior, ...batch])),
    );
  }
}
const receipt = z.object({
  digest: z.string(),
  revision: z.string(),
  chars: z.number(),
  words: z.number(),
  paragraphs: z.number(),
});
async function receiptPath(p: Project, id: string) {
  const dir = p.root + "/.sonder/state";
  await mkdir(dir);
  return { dir, name: id + ".json" };
}
async function rememberText(
  p: Project,
  id: string,
  body: string,
  revision: string,
) {
  const { dir, name } = await receiptPath(p, id);
  await write(
    dir + "/" + name,
    JSON.stringify(await snapshot(body, manuscriptText(body), revision)),
  );
}
export async function observeText(p: Project, id: string, body: string) {
  const { dir, name } = await receiptPath(p, id);
  const prior = (await entries(dir)).some((f) => f.name === name)
    ? receipt.parse(JSON.parse(await read(dir + "/" + name)))
    : undefined;
  const next = await snapshot(body, manuscriptText(body), crypto.randomUUID());
  if (prior?.digest === next.digest) return;
  // A retry between the activity and receipt writes uses the same event identity.
  next.revision = await digest((prior?.revision || id) + ":" + next.digest);
  const event = outsideEdit(id, prior, next);
  if (event) await persistEvents(p, [event]);
  await write(dir + "/" + name, JSON.stringify(next));
}
export class Draft {
  private base: string;
  private versions = new RevisionWriter();
  private savedAt = 0;
  private batch: string = crypto.randomUUID();
  private events: Activity[] = [];
  private revision = 0;
  private saved = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private saving: Promise<void> = Promise.resolve();
  body: string;
  notes: Note[];
  constructor(
    public project: Project,
    public item: Item,
    text: string,
    notes: Note[],
    private status: (s: string) => void,
    private fork: (p: Project, message: string) => void,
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
    this.batch = d.batch;
    this.savedAt = d.savedAt ?? Date.now();
    this.revision++;
  }
  edit(text: string, notes: Note[], event: Activity | null) {
    if (!this.savedAt) this.savedAt = Date.now();
    this.body = text;
    this.notes = notes;
    if (event) this.events.push(event);
    this.revision++;
    try {
      this.journal();
    } catch {
      void this.flush().catch((e) => this.status(String(e)));
      return;
    }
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
        savedAt: this.savedAt,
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
        const applied = await saveChapter(path, this.base, body);
        const oldKey = key(this.project.root, this.item.id);
        if (!applied) {
          const conflict = this.item.path + "." + batch + ".conflict.md";
          await write(this.project.root + "/" + conflict, body);
          const project = await openProject(this.project.root);
          const item = project.items.find((i) => i.path === conflict);
          if (!item) throw Error("Could not reopen the recovered draft.");
          this.project = project;
          this.item = item;
          for (const event of this.events) event.doc = item.id;
          this.fork(
            project,
            "The original changed outside Sonder. Your edits are saved in " +
              conflict +
              ".",
          );
        }
        await this.versions.record(
          revisionDirectory(this.project.root, this.item.id),
          this.base,
          body,
          this.savedAt + "-" + batch,
        );
        if (events.length) await persistEvents(this.project, events);
        await putNotes(this.project, this.item.id, notes);
        await rememberText(this.project, this.item.id, body, batch);
        localStorage.removeItem(oldKey);
        this.saved = version;
        this.base = body;
        this.events.splice(0, events.length);
        this.batch = crypto.randomUUID();
        this.savedAt = this.saved === this.revision ? 0 : Date.now();
        if (this.saved === this.revision) {
          localStorage.removeItem(key(this.project.root, this.item.id));
          this.status("Saved");
        } else this.journal();
      });
    this.saving = job;
    return job;
  }
}
