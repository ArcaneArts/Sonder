import test from "node:test";
import assert from "node:assert/strict";
import {
  folderKey,
  placeAmong,
  progress,
  readingOrder,
  sortChildren,
  tree,
} from "../src/chapters.ts";

const items = [
  { path: "Part 2", folder: true, id: "p2" },
  { path: "Part 2/Chapter 10.md", folder: false, id: "c10" },
  { path: "Part 2/Chapter 9.md", folder: false, id: "c9" },
  { path: "Part 2/map.png", folder: false, id: "map" },
  { path: "Prologue.md", folder: false, id: "pro" },
  { path: "Epilogue.md", folder: false, id: "epi" },
  { path: "Notes", folder: true, id: "notes" },
];

test("unordered folders sort folders first, then names with numbers in sequence", () => {
  assert.deepEqual(
    readingOrder(items).map((i) => i.id),
    ["c9", "c10", "epi", "pro"],
  );
});

test("a saved order wins, and files added outside Sonder follow at the end of their folder", () => {
  const order = {
    "": ["pro", "p2", "epi"],
    p2: ["c10", "c9"],
  };
  const withOutside = [
    ...items,
    { path: "Part 2/Chapter 11.md", folder: false, id: "c11" },
    { path: "Appendix.md", folder: false, id: "app" },
  ];
  assert.deepEqual(
    readingOrder(withOutside, order).map((i) => i.id),
    ["pro", "c10", "c9", "c11", "epi", "app"],
  );
  assert.deepEqual(
    tree(withOutside, order)
      .get("")!
      .map((i) => i.id),
    ["pro", "p2", "epi", "notes", "app"],
  );
});

test("order is keyed by folder ID, so renaming a folder keeps its order", () => {
  const renamed = items.map((i) => ({
    ...i,
    path: i.path.replace(/^Part 2/, "Act Two"),
  }));
  const order = { [folderKey(items, "Part 2")]: ["c10", "c9"] };
  assert.equal(folderKey(renamed, "Act Two"), "p2");
  assert.deepEqual(
    readingOrder(renamed, order).map((i) => i.id),
    ["c10", "c9", "epi", "pro"],
  );
});

test("moving among visible chapters keeps hidden siblings in place", () => {
  const all = ["a", "img", "b", "c", "folder"];
  const visible = ["a", "b", "c"];
  assert.deepEqual(placeAmong(all, visible, "c", 0), [
    "c",
    "a",
    "img",
    "b",
    "folder",
  ]);
  assert.deepEqual(placeAmong(all, visible, "a", 2), [
    "img",
    "b",
    "c",
    "a",
    "folder",
  ]);
  assert.deepEqual(placeAmong(all, visible, "a", 1), [
    "img",
    "b",
    "a",
    "c",
    "folder",
  ]);
  assert.deepEqual(placeAmong(all, all, "folder", -4), [
    "folder",
    "a",
    "img",
    "b",
    "c",
  ]);
});

test("sorting ignores IDs of items that moved to another folder", () => {
  const rows = [
    { path: "B.md", folder: false, id: "b" },
    { path: "A.md", folder: false, id: "a" },
  ];
  assert.deepEqual(
    sortChildren(rows, ["gone", "b"]).map((r) => r.id),
    ["b", "a"],
  );
});

test("book progress counts statuses including chapters without one", () => {
  const p = progress([{ id: "a" }, { id: "b" }, { id: "c" }], {
    a: { status: "Done" },
    b: { status: "Revising", synopsis: "x" },
  });
  assert.equal(p.done, 1);
  assert.equal(p.total, 3);
  assert.equal(p.counts.None, 1);
  assert.equal(p.counts.Revising, 1);
});
