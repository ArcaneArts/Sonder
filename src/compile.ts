import { Lexer, type Token, type Tokens } from "marked";
import { words } from "./activity.ts";
import {
  readingOrder,
  type ChapterMeta,
  type Order,
  type Status,
} from "./chapters.ts";

/*
 * Compiling turns ordered chapter Markdown into one book model, then into each export format.
 * Everything here is pure so tests can open the output the same way the app produces it.
 */
export type Run = {
  text: string;
  em?: boolean;
  strong?: boolean;
  code?: boolean;
  strike?: boolean;
  br?: boolean;
};
export type Block =
  | { kind: "para"; runs: Run[]; first: boolean }
  | { kind: "heading"; level: number; runs: Run[] }
  | { kind: "quote"; runs: Run[] }
  | { kind: "item"; runs: Run[]; marker: string; depth: number }
  | { kind: "code"; text: string }
  | { kind: "scene" };
export type CompiledChapter = {
  label: string;
  title: string;
  blocks: Block[];
  markdown: string;
};
export type Book = {
  id: string;
  title: string;
  author: string;
  words: number;
  chapters: CompiledChapter[];
};

export const headingStyles = {
  "number-title": "Chapter 1, then its title",
  "words-title": "Chapter One, then its title",
  number: "Chapter 1",
  words: "Chapter One",
  title: "Title only",
} as const;
export type HeadingStyle = keyof typeof headingStyles;
export const formats = {
  docx: { label: "Word (DOCX)", extension: "docx", mime: wordMime() },
  pdf: { label: "PDF", extension: "pdf", mime: "application/pdf" },
  epub: { label: "EPUB", extension: "epub", mime: "application/epub+zip" },
  md: { label: "Markdown", extension: "md", mime: "text/markdown" },
} as const;
function wordMime() {
  return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
}
export type Format = keyof typeof formats;
export type Paper = "Letter" | "A4";
export type CompileOptions = {
  id: string;
  title: string;
  author: string;
  headings: HeadingStyle;
  paper: Paper;
  // Fixed by the caller so the same input always produces the same file.
  modified: string;
};

const ones = [
  "Zero",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];
const tens = [
  "",
  "",
  "Twenty",
  "Thirty",
  "Forty",
  "Fifty",
  "Sixty",
  "Seventy",
  "Eighty",
  "Ninety",
];
export function spelled(n: number): string {
  if (n < 20) return ones[n];
  if (n < 100)
    return tens[Math.floor(n / 10)] + (n % 10 ? "-" + ones[n % 10] : "");
  if (n < 1000)
    return (
      ones[Math.floor(n / 100)] +
      " Hundred" +
      (n % 100 ? " " + spelled(n % 100) : "")
    );
  return String(n);
}

export function chapterHeading(style: HeadingStyle, n: number, title: string) {
  const label =
    style === "title"
      ? ""
      : "Chapter " + (style.startsWith("words") ? spelled(n) : String(n));
  return { label, title: style.endsWith("title") ? title : "" };
}

const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};
const decode = (s: string) =>
  s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === "#")
      return String.fromCodePoint(
        e[1] === "x" || e[1] === "X"
          ? parseInt(e.slice(2), 16)
          : Number(e.slice(1)),
      );
    return entities[e.toLowerCase()] ?? m;
  });

function inline(tokens: Token[] = [], style: Omit<Run, "text"> = {}): Run[] {
  const runs: Run[] = [];
  for (const t of tokens) {
    switch (t.type) {
      case "strong":
        runs.push(
          ...inline((t as Tokens.Strong).tokens, { ...style, strong: true }),
        );
        break;
      case "em":
        runs.push(...inline((t as Tokens.Em).tokens, { ...style, em: true }));
        break;
      case "del":
        runs.push(
          ...inline((t as Tokens.Del).tokens, { ...style, strike: true }),
        );
        break;
      case "codespan":
        runs.push({
          ...style,
          code: true,
          text: decode((t as Tokens.Codespan).text),
        });
        break;
      case "br":
        runs.push({ ...style, text: "", br: true });
        break;
      case "link":
        runs.push(...inline((t as Tokens.Link).tokens, style));
        break;
      case "image":
        break;
      case "html":
        runs.push({ ...style, text: decode(t.raw.replace(/<[^>]*>/g, "")) });
        break;
      case "text":
        if ("tokens" in t && t.tokens?.length)
          runs.push(...inline(t.tokens, style));
        else runs.push({ ...style, text: decode((t as Tokens.Text).text) });
        break;
      default:
        runs.push({
          ...style,
          text: decode("text" in t ? String(t.text) : t.raw),
        });
    }
  }
  // Join neighbours with the same styling so formats emit fewer runs.
  return runs.reduce<Run[]>((all, r) => {
    const last = all[all.length - 1];
    const same =
      last &&
      !last.br &&
      !r.br &&
      !!last.em === !!r.em &&
      !!last.strong === !!r.strong &&
      !!last.code === !!r.code &&
      !!last.strike === !!r.strike;
    if (same) last.text += r.text;
    else if (r.text || r.br) all.push({ ...r });
    return all;
  }, []);
}

const plain = (runs: Run[]) => runs.map((r) => (r.br ? "\n" : r.text)).join("");
// A paragraph of only #, * or ~ marks is a scene break, the way many writers type one.
const sceneMark = /^\s*(?:[#*~]\s*){1,5}$/;

export function blocks(markdown: string): Block[] {
  const result: Block[] = [];
  let afterBreak = true;
  const push = (b: Block) => {
    result.push(b);
    afterBreak = b.kind === "heading" || b.kind === "scene";
  };
  const walk = (tokens: Token[], quote: boolean, depth: number) => {
    for (const t of tokens) {
      if (t.type === "space") continue;
      if (t.type === "hr") push({ kind: "scene" });
      else if (t.type === "heading") {
        const h = t as Tokens.Heading;
        if (!h.text.trim() || sceneMark.test(h.raw.trim()))
          push({ kind: "scene" });
        else push({ kind: "heading", level: h.depth, runs: inline(h.tokens) });
      } else if (
        t.type === "paragraph" ||
        (t.type === "text" && "tokens" in t)
      ) {
        const runs = inline((t as Tokens.Paragraph).tokens);
        if (sceneMark.test(plain(runs)) && !quote) push({ kind: "scene" });
        else if (quote) push({ kind: "quote", runs });
        else push({ kind: "para", runs, first: afterBreak });
      } else if (t.type === "blockquote")
        walk((t as Tokens.Blockquote).tokens, true, depth);
      else if (t.type === "list") {
        const list = t as Tokens.List;
        const start = typeof list.start === "number" ? list.start : 1;
        list.items.forEach((item, i) => {
          const [lead, ...rest] = item.tokens;
          const runs =
            lead && (lead.type === "text" || lead.type === "paragraph")
              ? inline((lead as Tokens.Text).tokens ?? [lead])
              : [];
          push({
            kind: "item",
            runs,
            marker: list.ordered ? start + i + "." : "•",
            depth,
          });
          walk(lead && runs.length ? rest : item.tokens, quote, depth + 1);
        });
      } else if (t.type === "code")
        push({ kind: "code", text: (t as Tokens.Code).text });
      else if (t.type === "html") {
        const text = decode(t.raw.replace(/<[^>]*>/g, "")).trim();
        if (text) push({ kind: "para", runs: [{ text }], first: afterBreak });
      } else if (t.type === "table") {
        const table = t as Tokens.Table;
        for (const row of [table.header, ...table.rows])
          push({
            kind: "para",
            runs: [
              { text: row.map((c) => plain(inline(c.tokens))).join(" | ") },
            ],
            first: afterBreak,
          });
      }
    }
  };
  walk(new Lexer().lex(markdown.replace(/\r\n?/g, "\n")), false, 0);
  return result;
}

/*
 * A chapter that opens with a level-one heading uses that heading as its title instead of the
 * file name, and the heading is not repeated in the body.
 */
export function compile(
  chapters: { title: string; markdown: string }[],
  options: Pick<CompileOptions, "id" | "title" | "author" | "headings">,
): Book {
  let total = 0;
  const compiled = chapters.map((c, i) => {
    const parsed = blocks(c.markdown);
    let title = c.title;
    let markdown = c.markdown;
    const lead = parsed[0];
    if (lead?.kind === "heading" && lead.level === 1) {
      title = plain(lead.runs);
      parsed.shift();
      markdown = markdown.replace(/^\s*#[^\n]*\n*/, "");
    }
    if (parsed[0]?.kind === "para") parsed[0].first = true;
    total += words(
      parsed
        .map((b) =>
          b.kind === "code" ? b.text : "runs" in b ? plain(b.runs) : "",
        )
        .join("\n"),
    );
    return {
      ...chapterHeading(options.headings, i + 1, title),
      blocks: parsed,
      markdown,
    };
  });
  return {
    id: options.id,
    title: options.title,
    author: options.author,
    words: total,
    chapters: compiled,
  };
}

// Submission manuscripts round the count: to the nearest hundred below 10,000 words, else thousand.
export function roundedWords(n: number) {
  if (n < 100) return n;
  const step = n < 10000 ? 100 : 1000;
  return Math.max(step, Math.round(n / step) * step);
}
export const wordLine = (n: number) =>
  (n < 100 ? "" : "about ") +
  n.toLocaleString("en-US") +
  (n === 1 ? " word" : " words");
export const surname = (author: string) =>
  author.trim().split(/\s+/).pop() ?? "";

// Chapters in reading order, limited to one folder (and its subfolders) and the chosen statuses.
export function selection<
  T extends { path: string; folder: boolean; id: string },
>(
  items: T[],
  order: Order,
  outline: Record<string, ChapterMeta>,
  folder: string,
  include: readonly (Status | "None")[],
) {
  return readingOrder(items, order).filter(
    (i) =>
      (!folder || i.path.startsWith(folder + "/")) &&
      include.includes(outline[i.id]?.status ?? "None"),
  );
}

// ---------- Markdown ----------

export function toMarkdown(book: Book) {
  const yaml = (s: string) => JSON.stringify(s);
  const head = ["---", "title: " + yaml(book.title)]
    .concat(book.author ? ["author: " + yaml(book.author)] : [])
    .concat(["---", ""]);
  const body = book.chapters.map((c) => {
    const heading = [c.label, c.title].filter(Boolean).join(": ") || " ";
    // Headings inside a chapter move down a level so each chapter is the only level-one heading.
    const text = new Lexer()
      .lex(c.markdown)
      .map((t) =>
        t.type === "heading"
          ? "#".repeat(Math.min(6, (t as Tokens.Heading).depth + 1)) +
            t.raw.replace(/^#+/, "")
          : t.raw,
      )
      .join("")
      .trim();
    return "# " + heading + "\n\n" + text + "\n";
  });
  return head.join("\n") + "\n" + body.join("\n");
}

// ---------- XML helpers shared by DOCX and EPUB ----------

export const xml = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    // Characters XML 1.0 forbids would make the whole file unreadable.
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f￾￿]/g, "");

// ---------- DOCX in standard manuscript format ----------

const twip = (inches: number) => Math.round(inches * 1440);
const pages = { Letter: [8.5, 11], A4: [8.27, 11.69] } as const;

function docxRuns(runs: Run[]) {
  return runs
    .map((r) => {
      if (r.br) return "<w:r><w:br/></w:r>";
      const props = [
        r.strong && "<w:b/>",
        r.em && "<w:i/>",
        r.strike && "<w:strike/>",
        r.code && '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/>',
      ]
        .filter(Boolean)
        .join("");
      return (
        "<w:r>" +
        (props ? "<w:rPr>" + props + "</w:rPr>" : "") +
        r.text
          .split("\t")
          .map((t) =>
            t ? '<w:t xml:space="preserve">' + xml(t) + "</w:t>" : "",
          )
          .join("<w:tab/>") +
        "</w:r>"
      );
    })
    .join("");
}
const para = (style: string, body: string, extra = "") =>
  `<w:p><w:pPr><w:pStyle w:val="${style}"/>${extra}</w:pPr>${body}</w:p>`;
const text = (s: string) => docxRuns([{ text: s }]);

export function docxParts(book: Book, paper: Paper): Record<string, string> {
  const [w, h] = pages[paper];
  const section = (titlePage: boolean) =>
    `<w:sectPr>${titlePage ? "" : '<w:headerReference w:type="default" r:id="rIdHeader"/>'}` +
    `<w:pgSz w:w="${twip(w)}" w:h="${twip(h)}"/>` +
    `<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>` +
    (titlePage ? "" : '<w:pgNumType w:start="1"/>') +
    "</w:sectPr>";
  const body: string[] = [];
  // Title page: contact block top left, rounded count top right, title and byline mid-page.
  body.push(
    para(
      "Contact",
      text(book.author + "\t" + wordLine(roundedWords(book.words))),
      `<w:tabs><w:tab w:val="right" w:pos="${twip(w - 2)}"/></w:tabs>`,
    ),
  );
  body.push(para("Title", text(book.title)));
  body.push(
    `<w:p><w:pPr><w:pStyle w:val="Byline"/>${section(true)}</w:pPr>${book.author ? text("by " + book.author) : ""}</w:p>`,
  );
  book.chapters.forEach((c) => {
    body.push(para("ChapterLabel", text(c.label || c.title || " ")));
    if (c.label && c.title) body.push(para("ChapterTitle", text(c.title)));
    for (const b of c.blocks) {
      if (b.kind === "scene") body.push(para("SceneBreak", text("#")));
      else if (b.kind === "heading")
        body.push(para("Subheading", docxRuns(b.runs)));
      else if (b.kind === "quote")
        body.push(para("BlockQuote", docxRuns(b.runs)));
      else if (b.kind === "item")
        body.push(
          para(
            "ListItem",
            text(b.marker + "\t") + docxRuns(b.runs),
            `<w:ind w:left="${720 + 360 * b.depth}" w:hanging="360"/>`,
          ),
        );
      else if (b.kind === "code")
        body.push(
          para(
            "Code",
            docxRuns(
              b.text
                .split("\n")
                .flatMap((line, i) =>
                  i
                    ? [{ text: "", br: true }, { text: line }]
                    : [{ text: line }],
                ),
            ),
          ),
        );
      else body.push(para("Body", docxRuns(b.runs)));
    }
  });
  body.push(para("SceneBreak", text("END")));
  const ns =
    'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const header = [surname(book.author), book.title.toUpperCase()]
    .filter(Boolean)
    .join(" / ");
  const style = (
    id: string,
    name: string,
    p: string,
    r = "",
    basedOn = "Normal",
  ) =>
    `<w:style w:type="paragraph" w:customStyle="1" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="${basedOn}"/><w:qFormat/><w:pPr>${p}</w:pPr>${r ? "<w:rPr>" + r + "</w:rPr>" : ""}</w:style>`;
  return {
    "[Content_Types].xml":
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      "</Types>",
    "_rels/.rels":
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      "</Relationships>",
    "docProps/core.xml":
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">' +
      `<dc:title>${xml(book.title)}</dc:title><dc:creator>${xml(book.author)}</dc:creator>` +
      "</cp:coreProperties>",
    "word/_rels/document.xml.rels":
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '<Relationship Id="rIdHeader" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>' +
      "</Relationships>",
    "word/header1.xml":
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${ns}>` +
      `<w:p><w:pPr><w:pStyle w:val="Header"/><w:jc w:val="right"/></w:pPr>${text(header + (header ? " / " : ""))}` +
      '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>' +
      "</w:p></w:hdr>",
    "word/styles.xml":
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${ns}>` +
      '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault>' +
      '<w:pPrDefault><w:pPr><w:spacing w:before="0" w:after="0" w:line="480" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
      style("Body", "Manuscript Body", '<w:ind w:firstLine="720"/>') +
      style(
        "Contact",
        "Contact Block",
        '<w:spacing w:line="240" w:lineRule="auto"/>',
      ) +
      style(
        "Title",
        "Title",
        '<w:spacing w:before="4320"/><w:jc w:val="center"/>',
      ) +
      style("Byline", "Byline", '<w:jc w:val="center"/>') +
      style(
        "ChapterLabel",
        "Chapter Heading",
        '<w:pageBreakBefore/><w:keepNext/><w:spacing w:before="2880"/><w:jc w:val="center"/><w:outlineLvl w:val="0"/>',
      ) +
      style(
        "ChapterTitle",
        "Chapter Title",
        '<w:keepNext/><w:spacing w:after="480"/><w:jc w:val="center"/>',
      ) +
      style(
        "Subheading",
        "Subheading",
        '<w:keepNext/><w:jc w:val="center"/>',
        "<w:b/>",
      ) +
      style("SceneBreak", "Scene Break", '<w:jc w:val="center"/>') +
      style(
        "BlockQuote",
        "Block Quote",
        '<w:ind w:left="1440" w:right="1440"/>',
      ) +
      style("ListItem", "List Item", '<w:ind w:left="720" w:hanging="360"/>') +
      style(
        "Code",
        "Code",
        '<w:spacing w:line="240" w:lineRule="auto"/><w:ind w:left="720"/>',
        '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/>',
      ) +
      style("Header", "Header", '<w:spacing w:line="240" w:lineRule="auto"/>') +
      "</w:styles>",
    "word/document.xml":
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${ns}><w:body>` +
      body.join("") +
      section(false) +
      "</w:body></w:document>",
  };
}

// ---------- EPUB 3 ----------

function htmlRuns(runs: Run[]) {
  return runs
    .map((r) => {
      if (r.br) return "<br/>";
      let s = xml(r.text);
      if (r.code) s = "<code>" + s + "</code>";
      if (r.strike) s = "<del>" + s + "</del>";
      if (r.em) s = "<em>" + s + "</em>";
      if (r.strong) s = "<strong>" + s + "</strong>";
      return s;
    })
    .join("");
}
function htmlBlocks(list: Block[]) {
  const out: string[] = [];
  let open: { ordered: boolean; depth: number }[] = [];
  const close = (depth: number) => {
    while (open.length > depth)
      out.push(open.pop()!.ordered ? "</ol>" : "</ul>");
  };
  for (const b of list) {
    if (b.kind !== "item") close(0);
    if (b.kind === "item") {
      const ordered = b.marker !== "•";
      close(b.depth + 1);
      if (open.length === b.depth + 1 && open[b.depth].ordered !== ordered)
        close(b.depth);
      while (open.length <= b.depth) {
        open.push({ ordered, depth: open.length });
        out.push(ordered ? `<ol start="${parseInt(b.marker)}">` : "<ul>");
      }
      out.push("<li>" + htmlRuns(b.runs) + "</li>");
    } else if (b.kind === "scene")
      out.push(
        '<p class="scene" role="separator" aria-label="Scene break">#</p>',
      );
    else if (b.kind === "heading")
      out.push(
        `<h${Math.min(6, b.level + 1)}>${htmlRuns(b.runs)}</h${Math.min(6, b.level + 1)}>`,
      );
    else if (b.kind === "quote")
      out.push("<blockquote><p>" + htmlRuns(b.runs) + "</p></blockquote>");
    else if (b.kind === "code")
      out.push("<pre><code>" + xml(b.text) + "</code></pre>");
    else
      out.push(`<p${b.first ? ' class="first"' : ""}>${htmlRuns(b.runs)}</p>`);
  }
  close(0);
  return out.join("\n");
}
const page = (title: string, body: string, lang: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${lang}" lang="${lang}">\n<head><meta charset="UTF-8"/><title>${xml(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>\n<body>\n${body}\n</body>\n</html>\n`;
const css = `body { font-family: Georgia, "Times New Roman", serif; line-height: 1.5; margin: 0 5%; }
h1 { text-align: center; margin: 3em 0 0.4em; font-weight: normal; font-size: 1.5em; }
h1 .separator { display: none; }
h1 .label { display: block; font-size: 0.75em; letter-spacing: 0.08em; text-transform: uppercase; }
p { margin: 0; text-indent: 1.5em; }
p.first, blockquote p { text-indent: 0; }
p.scene { text-align: center; text-indent: 0; margin: 1em 0; }
blockquote { margin: 1em 2em; }
.title-page { text-align: center; margin-top: 30%; }
.title-page h1 { margin-top: 0; font-size: 2em; }
`;
const chapterFile = (i: number) =>
  "chapter-" + String(i + 1).padStart(3, "0") + ".xhtml";

export function epubParts(
  book: Book,
  modified: string,
  lang = "en",
): Record<string, string> {
  const name = (c: CompiledChapter) =>
    [c.label, c.title].filter(Boolean).join(": ") || "Untitled";
  const chapters = book.chapters.map((c, i) => ({
    file: chapterFile(i),
    name: name(c),
    html: page(
      name(c),
      `<section epub:type="chapter" aria-label="${xml(name(c))}">\n<h1>${c.label && c.title ? `<span class="label">${xml(c.label)}</span><span class="separator">: </span>${xml(c.title)}` : xml(c.label || c.title)}</h1>\n${htmlBlocks(c.blocks)}\n</section>`,
      lang,
    ),
  }));
  const titleHtml = page(
    book.title,
    `<section class="title-page" epub:type="titlepage"><h1>${xml(book.title)}</h1>${book.author ? `<p>${xml(book.author)}</p>` : ""}</section>`,
    lang,
  );
  const nav = page(
    book.title,
    `<nav epub:type="toc" id="toc"><h1>Contents</h1><ol>\n${chapters.map((c) => `<li><a href="${c.file}">${xml(c.name)}</a></li>`).join("\n")}\n</ol></nav>`,
    lang,
  );
  const opf =
    `<?xml version="1.0" encoding="UTF-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id" xml:lang="${lang}">\n` +
    `<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n<dc:identifier id="book-id">urn:uuid:${xml(book.id)}</dc:identifier>\n<dc:title>${xml(book.title)}</dc:title>\n` +
    (book.author ? `<dc:creator>${xml(book.author)}</dc:creator>\n` : "") +
    `<dc:language>${lang}</dc:language>\n<meta property="dcterms:modified">${modified}</meta>\n</metadata>\n<manifest>\n` +
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>\n' +
    '<item id="css" href="style.css" media-type="text/css"/>\n' +
    '<item id="title" href="title.xhtml" media-type="application/xhtml+xml"/>\n' +
    chapters
      .map(
        (c, i) =>
          `<item id="c${i + 1}" href="${c.file}" media-type="application/xhtml+xml"/>`,
      )
      .join("\n") +
    '\n</manifest>\n<spine>\n<itemref idref="title"/>\n' +
    chapters.map((_, i) => `<itemref idref="c${i + 1}"/>`).join("\n") +
    "\n</spine>\n</package>\n";
  return {
    mimetype: "application/epub+zip",
    "META-INF/container.xml":
      '<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>\n',
    "OEBPS/content.opf": opf,
    "OEBPS/nav.xhtml": nav,
    "OEBPS/style.css": css,
    "OEBPS/title.xhtml": titleHtml,
    ...Object.fromEntries(chapters.map((c) => ["OEBPS/" + c.file, c.html])),
  };
}
