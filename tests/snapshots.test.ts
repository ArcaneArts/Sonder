import test from "node:test";
import assert from "node:assert/strict";
import {
  restoreEvent,
  sameSnapshot,
  snapshotFolder,
  versions,
  type Snapshot,
} from "../src/snapshots.ts";
import { anchor, recover } from "../src/anchors.ts";
import { dailyValues } from "../src/goals.ts";
import { notWritten } from "../src/activity.ts";

const snap = (over: Partial<Snapshot> = {}): Snapshot => ({
  version: 1,
  id: "s1",
  name: "Before the big rewrite",
  created: Date.UTC(2026, 11, 7, 12),
  automatic: false,
  scope: "chapter",
  chapters: [{ id: "c1", path: "Part One/Storm.md", digest: "aa" }],
  ...over,
});

test("a repeated snapshot of the same text under the same name is recognised", () => {
  const s = snap();
  assert.ok(
    sameSnapshot(s, "Before the big rewrite", "chapter", [
      { id: "c1", digest: "aa" },
    ]),
  );
  assert.ok(
    !sameSnapshot(s, "Before the big rewrite", "chapter", [
      { id: "c1", digest: "bb" },
    ]),
  );
  assert.ok(
    !sameSnapshot(s, "Another name", "chapter", [{ id: "c1", digest: "aa" }]),
  );
  assert.ok(
    !sameSnapshot(s, "Before the big rewrite", "project", [
      { id: "c1", digest: "aa" },
    ]),
  );
  assert.ok(
    !sameSnapshot(s, "Before the big rewrite", "chapter", [
      { id: "c1", digest: "aa" },
      { id: "c2", digest: "cc" },
    ]),
  );
  assert.equal(snapshotFolder(s), s.created + "-s1");
});

test("revisions and the snapshots that hold a chapter are listed newest first", () => {
  const t = (h: number) => Date.UTC(2026, 11, 7, h);
  const revisions = [
    t(14) + "-00000000-0000-4000-8000-000000000002.edit.json",
    t(10) + "-00000000-0000-4000-8000-000000000001.base.md",
  ];
  const list = versions(
    revisions,
    [
      snap({ created: t(12) }),
      snap({
        id: "s2",
        name: "Before restoring “x”",
        created: t(15),
        automatic: true,
      }),
      snap({
        id: "s3",
        created: t(16),
        chapters: [{ id: "other", path: "x.md", digest: "1" }],
      }),
      snap({ id: "s4", name: "Draft one", created: t(11), scope: "project" }),
    ],
    "c1",
  );
  assert.deepEqual(
    list.map((v) => v.value),
    [
      "snapshot:" + t(15) + "-s2",
      "revision:" + revisions[0],
      "snapshot:" + t(12) + "-s1",
      "snapshot:" + t(11) + "-s4",
      "revision:" + revisions[1],
    ],
  );
  assert.match(list[2].label, /^Snapshot · Before the big rewrite · /);
  assert.match(list[3].label, /^Snapshot · Draft one \(whole project\) · /);
  assert.match(list[0].label, /^Before restoring “x” · /);
  assert.match(list[4].label, /^1 · .* · Before editing$/);
  assert.equal(list[2].source, "“Before the big rewrite”");
  assert.match(list[0].source, /^the copy saved /);
  assert.match(list[1].source, /^the revision from /);
});

test("a restore is its own kind of activity with a stable id", async () => {
  const before = "The harbour lights came on. Gulls. A late addition.";
  const after = "The harbour lights came on. Gulls.";
  const a = await restoreEvent(
    "c1",
    "b1",
    before,
    after,
    Date.UTC(2026, 11, 7, 12),
  );
  const b = await restoreEvent(
    "c1",
    "b1",
    before,
    after,
    Date.UTC(2026, 11, 7, 13),
  );
  assert.equal(a.kind, "restore");
  assert.equal(
    a.id,
    b.id,
    "a retried restore, which finds the same backup, has the same id",
  );
  assert.notEqual(
    a.id,
    (await restoreEvent("c1", "b2", before, after)).id,
    "restoring the same version again later is a new restore",
  );
  assert.notEqual(a.id, (await restoreEvent("c1", "b1", after, before)).id);
  assert.equal(a.net, -3);
  assert.equal(a.removed, before.length - after.length);
  assert.equal(a.typed + a.typedWords + a.words + a.active, 0);
  assert.ok(
    notWritten("restore") && notWritten("import") && !notWritten("typing"),
  );
});

test("restores don't count toward daily goals", () => {
  const rows = [
    { day: "2026-12-07", net: 120, typedWords: 130, kind: "typing" },
    { day: "2026-12-07", net: -4000, typedWords: 0, kind: "restore" },
  ];
  assert.equal(dailyValues(rows, "net").get("2026-12-07"), 120);
});

test("notes follow their passage through a restore and keep the excerpt when it's gone", () => {
  const later = "The harbour lights came on.\nGulls. A late addition.";
  const earlier = "Morning.\nThe harbour lights came on.\nGulls.";
  const kept = anchor(later, 4, 18, "Keep", "motif");
  const gone = anchor(
    later,
    later.indexOf("late addition"),
    later.indexOf("late addition") + 13,
    "Cut?",
    "",
  );
  const restore = (text: string, n: typeof kept) =>
    n.quote ? recover({ ...n, detached: false }, text) : n;
  const a = restore(earlier, kept);
  assert.equal(a.detached, false);
  assert.equal(earlier.slice(a.from, a.to), "harbour lights");
  const b = restore(earlier, gone);
  assert.equal(b.detached, true);
  assert.equal(b.quote, "late addition");
  // Undoing the restore brings the passage back, and the note attaches to it again.
  const c = restore(later, b);
  assert.equal(c.detached, false);
  assert.equal(later.slice(c.from, c.to), "late addition");
});
