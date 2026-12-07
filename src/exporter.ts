import { strToU8, zipSync, type Zippable } from "fflate";
import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFPage,
} from "pdf-lib";
import {
  compile,
  docxParts,
  epubParts,
  roundedWords,
  surname,
  toMarkdown,
  wordLine,
  type Block,
  type Book,
  type CompileOptions,
  type Format,
  type Run,
} from "./compile.ts";

export type ExportResult = { bytes: Uint8Array; book: Book; replaced: number };

function zip(parts: Record<string, string>, modified: string) {
  const mtime = new Date(modified);
  const files: Zippable = {};
  // EPUB readers expect the mimetype entry first and stored without compression.
  for (const [name, data] of Object.entries(parts))
    files[name] = [
      strToU8(data),
      { level: name === "mimetype" ? 0 : 6, mtime },
    ];
  return zipSync(files);
}

export async function exportBook(
  chapters: { title: string; markdown: string }[],
  format: Format,
  options: CompileOptions,
): Promise<ExportResult> {
  const book = compile(chapters, options);
  if (format === "md")
    return { bytes: strToU8(toMarkdown(book)), book, replaced: 0 };
  if (format === "docx")
    return {
      bytes: zip(docxParts(book, options.paper), options.modified),
      book,
      replaced: 0,
    };
  if (format === "epub")
    return {
      bytes: zip(epubParts(book, options.modified), options.modified),
      book,
      replaced: 0,
    };
  const pdf = await manuscriptPdf(book, options);
  return { ...pdf, book };
}

// ---------- PDF in the same manuscript layout as the DOCX ----------

type Fonts = {
  regular: PDFFont;
  italic: PDFFont;
  bold: PDFFont;
  boldItalic: PDFFont;
  code: PDFFont;
};
const size = 12;
const leading = 24;
const margin = 72;

async function manuscriptPdf(book: Book, options: CompileOptions) {
  const doc = await PDFDocument.create();
  const when = new Date(options.modified);
  doc.setTitle(book.title);
  if (book.author) doc.setAuthor(book.author);
  doc.setCreator("Sonder");
  doc.setProducer("Sonder");
  doc.setCreationDate(when);
  doc.setModificationDate(when);
  const fonts: Fonts = {
    regular: await doc.embedFont(StandardFonts.TimesRoman),
    italic: await doc.embedFont(StandardFonts.TimesRomanItalic),
    bold: await doc.embedFont(StandardFonts.TimesRomanBold),
    boldItalic: await doc.embedFont(StandardFonts.TimesRomanBoldItalic),
    code: await doc.embedFont(StandardFonts.Courier),
  };
  // The built-in PDF fonts cover Western European text. Anything else becomes "?" and is counted.
  const supported = new Set(fonts.regular.getCharacterSet());
  let replaced = 0;
  const safe = (s: string) =>
    Array.from(s.replace(/[   ]/g, " "))
      .map((ch) => {
        if (supported.has(ch.codePointAt(0)!)) return ch;
        const base = ch.normalize("NFKD").replace(/[̀-ͯ]/g, "");
        if (
          base &&
          Array.from(base).every((c) => supported.has(c.codePointAt(0)!))
        )
          return base;
        replaced++;
        return "?";
      })
      .join("");
  const [W, H] = options.paper === "A4" ? [595.28, 841.89] : [612, 792];
  const width = W - margin * 2;
  const header = [surname(book.author), book.title.toUpperCase()]
    .filter(Boolean)
    .join(" / ");
  let pageNumber = 0;
  let current!: PDFPage;
  let y = 0;
  const newPage = () => {
    current = doc.addPage([W, H]);
    pageNumber++;
    const label = safe((header ? header + " / " : "") + pageNumber);
    current.drawText(label, {
      x: W - margin - fonts.regular.widthOfTextAtSize(label, size),
      y: H - 36 - size,
      size,
      font: fonts.regular,
    });
    y = H - margin - size;
  };
  const fontOf = (r: Run) =>
    r.code
      ? fonts.code
      : r.strong && r.em
        ? fonts.boldItalic
        : r.strong
          ? fonts.bold
          : r.em
            ? fonts.italic
            : fonts.regular;

  // Title page has no running header and does not count as page one.
  const title = doc.addPage([W, H]);
  const top = H - margin - size;
  title.drawText(safe(book.author), {
    x: margin,
    y: top,
    size,
    font: fonts.regular,
  });
  const count = safe(wordLine(roundedWords(book.words)));
  title.drawText(count, {
    x: W - margin - fonts.regular.widthOfTextAtSize(count, size),
    y: top,
    size,
    font: fonts.regular,
  });
  const centre = (
    page: PDFPage,
    s: string,
    at: number,
    font = fonts.regular,
  ) => {
    const t = safe(s);
    page.drawText(t, {
      x: (W - font.widthOfTextAtSize(t, size)) / 2,
      y: at,
      size,
      font,
    });
  };
  centre(title, book.title, H / 2);
  if (book.author) centre(title, "by " + book.author, H / 2 - leading);

  type Piece = {
    text: string;
    font: PDFFont;
    strike?: boolean;
    space: boolean;
  };
  const pieces = (runs: Run[]) => {
    const out: (Piece | "break")[] = [];
    for (const r of runs) {
      if (r.br) {
        out.push("break");
        continue;
      }
      const font = fontOf(r);
      for (const part of safe(r.text).split(/(\s+)/))
        if (part)
          out.push({
            text: part,
            font,
            strike: r.strike,
            space: /^\s+$/.test(part),
          });
    }
    return out;
  };
  const ensure = () => {
    if (y < margin) newPage();
  };
  // Greedy line filling with a first-line indent. Spaces at a wrap are dropped.
  const paragraph = (
    runs: Run[],
    o: {
      left?: number;
      right?: number;
      indent?: number;
      align?: "center";
    } = {},
  ) => {
    const left = margin + (o.left ?? 0);
    const room = width - (o.left ?? 0) - (o.right ?? 0);
    let line: Piece[] = [];
    let used = 0;
    let first = true;
    const measure = (p: Piece) => p.font.widthOfTextAtSize(p.text, size);
    const flush = () => {
      while (line.length && line[line.length - 1].space) line.pop();
      ensure();
      const indent = first ? (o.indent ?? 0) : 0;
      const total = line.reduce((n, p) => n + measure(p), 0);
      let x = o.align === "center" ? left + (room - total) / 2 : left + indent;
      for (const p of line) {
        const w = measure(p);
        current.drawText(p.text, { x, y, size, font: p.font });
        if (p.strike)
          current.drawLine({
            start: { x, y: y + 4 },
            end: { x: x + w, y: y + 4 },
            thickness: 0.6,
            color: rgb(0, 0, 0),
          });
        x += w;
      }
      y -= leading;
      line = [];
      used = 0;
      first = false;
    };
    for (const p of pieces(runs)) {
      if (p === "break") {
        flush();
        continue;
      }
      const w = measure(p);
      const limit = room - (first ? (o.indent ?? 0) : 0);
      if (p.space && !line.length) continue;
      if (used + w > limit && line.length) {
        flush();
        if (p.space) continue;
      }
      // A single word longer than the line is split by characters.
      if (w > limit) {
        let chunk = "";
        for (const ch of p.text) {
          if (p.font.widthOfTextAtSize(chunk + ch, size) > limit && chunk) {
            line.push({ ...p, text: chunk });
            flush();
            chunk = "";
          }
          chunk += ch;
        }
        p.text = chunk;
      }
      line.push(p);
      used += measure(p);
    }
    if (line.length || first) flush();
  };
  const block = (b: Block) => {
    if (b.kind === "scene") paragraph([{ text: "#" }], { align: "center" });
    else if (b.kind === "heading")
      paragraph(
        b.runs.map((r) => ({ ...r, strong: true })),
        { align: "center" },
      );
    else if (b.kind === "quote") paragraph(b.runs, { left: 72, right: 72 });
    else if (b.kind === "item")
      paragraph([{ text: b.marker + " " }, ...b.runs], {
        left: 36 + 18 * b.depth,
      });
    else if (b.kind === "code")
      for (const l of b.text.split("\n"))
        paragraph([{ text: l || " ", code: true }], { left: 36 });
    else paragraph(b.runs, { indent: 36 });
  };
  for (const c of book.chapters) {
    newPage();
    // Chapters open a third of the way down the page.
    y = H - margin - 144 - size;
    paragraph([{ text: c.label || c.title || " " }], { align: "center" });
    if (c.label && c.title) paragraph([{ text: c.title }], { align: "center" });
    y -= leading;
    c.blocks.forEach(block);
  }
  if (!book.chapters.length) newPage();
  paragraph([{ text: "END" }], { align: "center" });
  return { bytes: await doc.save(), replaced };
}
