import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { strFromU8, unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import {
  blocks,
  chapterHeading,
  compile,
  roundedWords,
  selection,
  spelled,
} from "../src/compile.ts";
import { exportBook } from "../src/exporter.ts";

const chapters = [
  {
    title: "Arrival",
    markdown:
      'The tide was *out* and the boat **sat** in mud.\n\n“Not yet,” she said. "Wait."\n\n* * *\n\nMorning came.\n\n- rope\n- salt *and* tar\n\n1. first\n2. second\n\n> A sign: Fish & Chips < 5',
  },
  {
    title: "file name ignored",
    markdown: "# The Harbour\n\nShe walked.\n\n***\n\n## Later\n\nIt rained.",
  },
  { title: "Third", markdown: "End of the line." },
];
const options = {
  id: "00000000-0000-4000-8000-000000000001",
  title: "Low Water",
  author: "Mara Quinn",
  headings: "number-title" as const,
  paper: "Letter" as const,
  modified: "2026-12-07T12:00:00Z",
};

// Paragraphs of a generated WordprocessingML document: style, text and whether any run is italic.
function docxParagraphs(xml: string) {
  return [...xml.matchAll(/<w:p>(.*?)<\/w:p>/g)].map((m) => {
    const runs = [...m[1].matchAll(/<w:r>(.*?)<\/w:r>/g)].map((r) => ({
      italic: r[1].includes("<w:i/>"),
      bold: r[1].includes("<w:b/>"),
      text: [...r[1].matchAll(/<w:t(?: [^>]*)?>(.*?)<\/w:t>|<w:tab\/>/g)]
        .map((t) => t[1] ?? "\t")
        .join("")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, "&"),
    }));
    return {
      style: m[1].match(/<w:pStyle w:val="(\w+)"/)?.[1],
      text: runs.map((r) => r.text).join(""),
      runs,
    };
  });
}
const wellFormed = (name: string, data: string) =>
  execFileSync("xmllint", ["--noout", "-"], {
    input: data,
    stdio: ["pipe", "pipe", "pipe"],
  });

test("chapter numbers can be spelled out", () => {
  assert.equal(spelled(1), "One");
  assert.equal(spelled(21), "Twenty-One");
  assert.equal(spelled(100), "One Hundred");
  assert.equal(spelled(342), "Three Hundred Forty-Two");
  assert.deepEqual(chapterHeading("words-title", 12, "Fog"), {
    label: "Chapter Twelve",
    title: "Fog",
  });
  assert.deepEqual(chapterHeading("number", 3, "Fog"), {
    label: "Chapter 3",
    title: "",
  });
  assert.deepEqual(chapterHeading("title", 3, "Fog"), {
    label: "",
    title: "Fog",
  });
});

test("Markdown becomes paragraphs, scene breaks, lists and quotes", () => {
  const parsed = blocks(chapters[0].markdown);
  assert.deepEqual(
    parsed.map((b) => b.kind),
    ["para", "para", "scene", "para", "item", "item", "item", "item", "quote"],
  );
  const first = parsed[0];
  assert.ok(first.kind === "para" && first.first);
  assert.ok(
    first.kind === "para" && first.runs.some((r) => r.em && r.text === "out"),
  );
  assert.ok(
    first.kind === "para" &&
      first.runs.some((r) => r.strong && r.text === "sat"),
  );
  const after = parsed[3];
  assert.ok(
    after.kind === "para" && after.first,
    "the paragraph after a scene break is marked first",
  );
  assert.deepEqual(
    parsed
      .filter((b) => b.kind === "item")
      .map((b) => b.kind === "item" && b.marker),
    ["•", "•", "1.", "2."],
  );
  // A lone # or a centred row of asterisks typed as text also marks a scene break.
  assert.deepEqual(
    blocks("One\n\n#\n\nTwo\n\n*  *  *\n\nThree").map((b) => b.kind),
    ["para", "scene", "para", "scene", "para"],
  );
});

test("a leading level-one heading becomes the chapter title", () => {
  const book = compile(chapters, options);
  assert.deepEqual(
    book.chapters.map((c) => [c.label, c.title]),
    [
      ["Chapter 1", "Arrival"],
      ["Chapter 2", "The Harbour"],
      ["Chapter 3", "Third"],
    ],
  );
  assert.equal(book.chapters[1].blocks[0].kind, "para");
  // 28 + 5 + 4 counted by hand; headings used as titles are not counted.
  assert.equal(book.words, 37);
});

test("word counts on the title page are rounded the way submissions expect", () => {
  assert.equal(roundedWords(42), 42);
  assert.equal(roundedWords(1249), 1200);
  assert.equal(roundedWords(9960), 10000);
  assert.equal(roundedWords(84_412), 84_000);
});

test("chapters can be limited to a folder and to statuses", () => {
  const items = [
    { path: "Part 1", folder: true, id: "p1" },
    { path: "Part 1/b.md", folder: false, id: "b" },
    { path: "Part 1/a.md", folder: false, id: "a" },
    { path: "Part 2", folder: true, id: "p2" },
    { path: "Part 2/c.md", folder: false, id: "c" },
    { path: "notes.txt", folder: false, id: "n" },
  ];
  const order = { p1: ["b", "a"] };
  const outline = {
    a: { status: "Done" as const },
    c: { status: "Idea" as const },
  };
  const ids = (folder: string, include: ("Done" | "Idea" | "None")[]) =>
    selection(items, order, outline, folder, include).map((i) => i.id);
  assert.deepEqual(ids("", ["Done", "Idea", "None"]), ["b", "a", "c", "n"]);
  assert.deepEqual(ids("Part 1", ["Done", "Idea", "None"]), ["b", "a"]);
  assert.deepEqual(ids("", ["Done"]), ["a"]);
  assert.deepEqual(ids("", ["None"]), ["b", "n"]);
});

test("the DOCX opens as a standard manuscript with chapters in order", async () => {
  const { bytes } = await exportBook(chapters, "docx", options);
  const files = unzipSync(bytes);
  for (const [name, data] of Object.entries(files))
    wellFormed(name, strFromU8(data));
  assert.ok(files["[Content_Types].xml"] && files["word/styles.xml"]);
  const styles = strFromU8(files["word/styles.xml"]);
  assert.match(styles, /Times New Roman/);
  assert.match(styles, /<w:sz w:val="24"\/>/, "12 point");
  assert.match(styles, /w:line="480"/, "double spaced");
  assert.match(
    styles,
    /w:styleId="ChapterLabel".*?<w:pageBreakBefore\/>/,
    "chapters start new pages",
  );
  const header = strFromU8(files["word/header1.xml"]);
  assert.match(header, /Quinn \/ LOW WATER \/ /);
  assert.match(header, /PAGE/);
  const doc = docxParagraphs(strFromU8(files["word/document.xml"]));
  const of = (style: string) =>
    doc.filter((p) => p.style === style).map((p) => p.text);
  assert.deepEqual(of("Contact"), ["Mara Quinn\t37 words"]);
  assert.deepEqual(of("Title"), ["Low Water"]);
  assert.deepEqual(of("Byline"), ["by Mara Quinn"]);
  assert.deepEqual(of("ChapterLabel"), ["Chapter 1", "Chapter 2", "Chapter 3"]);
  assert.deepEqual(of("ChapterTitle"), ["Arrival", "The Harbour", "Third"]);
  assert.deepEqual(of("SceneBreak"), ["#", "#", "END"]);
  assert.deepEqual(of("ListItem"), [
    "•\trope",
    "•\tsalt and tar",
    "1.\tfirst",
    "2.\tsecond",
  ]);
  assert.deepEqual(of("BlockQuote"), ["A sign: Fish & Chips < 5"]);
  assert.deepEqual(of("Subheading"), ["Later"]);
  const body = doc.filter((p) => p.style === "Body");
  assert.equal(body[1].text, '“Not yet,” she said. "Wait."');
  assert.ok(body[0].runs.some((r) => r.italic && r.text === "out"));
  assert.ok(body[0].runs.some((r) => r.bold && r.text === "sat"));
  assert.ok(
    doc
      .find((p) => p.text === "•\tsalt and tar")!
      .runs.some((r) => r.italic && r.text === "and"),
  );
  // The title page is its own section without a header; numbering restarts at the first chapter.
  const xml = strFromU8(files["word/document.xml"]);
  assert.equal((xml.match(/<w:sectPr>/g) ?? []).length, 2);
  assert.match(xml, /<w:pgNumType w:start="1"\/><\/w:sectPr><\/w:body>/);
});

test("the EPUB has its mimetype first, a contents page and chapters in reading order", async () => {
  const { bytes } = await exportBook(chapters, "epub", options);
  // Local file header: method 0 (stored) and the name "mimetype" at offset 30.
  assert.equal(bytes[8] | (bytes[9] << 8), 0);
  assert.equal(strFromU8(bytes.slice(30, 38)), "mimetype");
  const files = unzipSync(bytes);
  assert.equal(strFromU8(files.mimetype), "application/epub+zip");
  for (const [name, data] of Object.entries(files))
    if (/\.(xml|xhtml|opf)$/.test(name)) wellFormed(name, strFromU8(data));
  const opf = strFromU8(files["OEBPS/content.opf"]);
  assert.match(opf, /urn:uuid:00000000-0000-4000-8000-000000000001/);
  assert.match(opf, /<dc:creator>Mara Quinn<\/dc:creator>/);
  assert.match(
    opf,
    /<meta property="dcterms:modified">2026-12-07T12:00:00Z<\/meta>/,
  );
  assert.deepEqual(
    [...opf.matchAll(/<itemref idref="(\w+)"/g)].map((m) => m[1]),
    ["title", "c1", "c2", "c3"],
  );
  const nav = strFromU8(files["OEBPS/nav.xhtml"]);
  assert.deepEqual(
    [...nav.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)].map((m) => [
      m[1],
      m[2],
    ]),
    [
      ["chapter-001.xhtml", "Chapter 1: Arrival"],
      ["chapter-002.xhtml", "Chapter 2: The Harbour"],
      ["chapter-003.xhtml", "Chapter 3: Third"],
    ],
  );
  const one = strFromU8(files["OEBPS/chapter-001.xhtml"]);
  assert.match(
    one,
    /<h1><span class="label">Chapter 1<\/span><span class="separator">: <\/span>Arrival<\/h1>/,
  );
  assert.match(one, /<em>out<\/em>/);
  assert.match(one, /<strong>sat<\/strong>/);
  assert.match(one, /“Not yet,” she said. &quot;Wait.&quot;/);
  assert.match(
    one,
    /<ul>\n<li>rope<\/li>\n<li>salt <em>and<\/em> tar<\/li>\n<\/ul>\n<ol start="1">\n<li>first<\/li>/,
  );
  assert.match(
    one,
    /<blockquote><p>A sign: Fish &amp; Chips &lt; 5<\/p><\/blockquote>/,
  );
  assert.match(one, /class="scene"/);
  assert.match(strFromU8(files["OEBPS/chapter-002.xhtml"]), /<h3>Later<\/h3>/);
});

test("the PDF has a title page, a page per chapter start, and counts characters it can't show", async () => {
  const { bytes, replaced } = await exportBook(
    [...chapters, { title: "Elsewhere", markdown: "Café in 東京." }],
    "pdf",
    options,
  );
  assert.equal(replaced, 2);
  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getTitle(), "Low Water");
  assert.equal(pdf.getAuthor(), "Mara Quinn");
  assert.equal(pdf.getPageCount(), 5);
  const [w, h] = [pdf.getPage(0).getWidth(), pdf.getPage(0).getHeight()];
  assert.deepEqual([w, h], [612, 792]);
  const a4 = await PDFDocument.load(
    (await exportBook(chapters, "pdf", { ...options, paper: "A4" })).bytes,
  );
  assert.equal(Math.round(a4.getPage(0).getHeight()), 842);
});

test("long chapters flow onto more pages at 27 double-spaced lines a page", async () => {
  const long = Array.from(
    { length: 60 },
    (_, i) => "Paragraph " + (i + 1) + " is short.",
  ).join("\n\n");
  const pdf = await PDFDocument.load(
    (await exportBook([{ title: "Long", markdown: long }], "pdf", options))
      .bytes,
  );
  // Title page, then 60 one-line paragraphs plus the heading and END: 19 lines on the opening page, 27 after.
  assert.equal(pdf.getPageCount(), 1 + 3);
});

test("combined Markdown keeps each chapter as the only top-level heading", async () => {
  const { bytes } = await exportBook(chapters, "md", options);
  const text = strFromU8(bytes);
  assert.ok(
    text.startsWith('---\ntitle: "Low Water"\nauthor: "Mara Quinn"\n---\n'),
  );
  assert.deepEqual(
    [...text.matchAll(/^# (.+)$/gm)].map((m) => m[1]),
    ["Chapter 1: Arrival", "Chapter 2: The Harbour", "Chapter 3: Third"],
  );
  assert.match(text, /^### Later$/m);
  assert.match(text, /The tide was \*out\* and the boat \*\*sat\*\* in mud\./);
  assert.equal(
    text.match(/^# The Harbour/m),
    null,
    "the title heading is not repeated",
  );
});

test("the same input always produces the same bytes", async () => {
  for (const format of ["docx", "epub", "md"] as const) {
    const a = await exportBook(chapters, format, options);
    const b = await exportBook(chapters, format, options);
    assert.deepEqual(a.bytes, b.bytes, format);
  }
});
