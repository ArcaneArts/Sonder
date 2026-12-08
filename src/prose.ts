import type { LinkRange } from "./manuscript.ts";

/*
 * Prose statistics are plain counts with simple, stated rules. They describe the text; they
 * don't grade it. Every rule here is written out in the Stats view.
 */

const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });
// Words as the rest of Sonder counts them, with their offsets in the text.
function wordsIn(text: string) {
  const out: { word: string; from: number; to: number }[] = [];
  for (const s of segmenter.segment(text))
    if (s.isWordLike)
      out.push({
        word: s.segment,
        from: s.index,
        to: s.index + s.segment.length,
      });
  return out;
}
const lower = (w: string) => w.toLocaleLowerCase().replace(/’/g, "'");

// Common English words that say little on their own; left out of "most used" lists.
export const stopWords = new Set(
  (
    "a about above after again against all almost also am an and any are aren't as at be " +
    "because been before being below between both but by can can't cannot could couldn't did " +
    "didn't do does doesn't doing don't down during each even ever every few for from further " +
    "get got had hadn't has hasn't have haven't having he he'd he'll he's her here here's hers " +
    "herself him himself his how how's i i'd i'll i'm i've if in into is isn't it it's its " +
    "itself just let's like me more most much mustn't my myself no nor not now of off on once " +
    "one only or other ought our ours ourselves out over own really same shan't she she'd " +
    "she'll she's should shouldn't so some still such than that that's the their theirs them " +
    "themselves then there there's these they they'd they'll they're they've this those " +
    "though through to too under until up upon us very was wasn't we we'd we'll we're we've " +
    "were weren't what what's when when's where where's which while who who's whom why why's " +
    "will with won't would wouldn't yet you you'd you'll you're you've your yours yourself " +
    "yourselves said says say back went go going gone come came know knew thing things way " +
    "around away again ever"
  ).split(" "),
);

// Words ending in -ly that are usually not adverbs.
const notAdverbs = new Set(
  (
    "only family early reply holy ugly belly lily supply apply rely july italy fly ally bully " +
    "jelly silly friendly lovely lonely likely unlikely elderly costly deadly lively lowly " +
    "manly oily orderly chilly curly daily weekly monthly yearly hourly nightly homely smelly " +
    "wily burly surly sly ply rally tally folly holly jolly comply multiply imply anomaly " +
    "assembly butterfly dragonfly firefly monopoly melancholy ghastly cowardly beastly " +
    "brotherly sisterly motherly fatherly neighborly neighbourly heavenly scholarly saintly " +
    "worldly princely stately timely unruly wrinkly prickly bubbly cuddly wobbly sickly " +
    "measly gangly gnarly grizzly hilly frilly woolly wooly gully sully emily kelly sally " +
    "billy molly polly dolly"
  ).split(" "),
);
export const isAdverb = (w: string) => {
  const l = lower(w);
  return l.length > 4 && l.endsWith("ly") && !notAdverbs.has(l);
};

const abbreviations = new Set(
  "mr mrs ms dr st jr sr prof mt vs fig no e.g i.e cf ca approx".split(" "),
);

/*
 * Sentences in one line of text. A sentence ends at . ! ? or … (with any closing quotes or
 * brackets) followed by a space or the end of the line, unless the next word starts with a
 * lowercase letter (as in “Wait!” she said) or the period follows a common abbreviation such as
 * Mr. or a single capital initial. Each line ends a sentence.
 */
export function sentencesIn(line: string) {
  const out: { from: number; to: number }[] = [];
  let start = 0;
  for (const m of line.matchAll(/[.!?…]+["”’')\]]*(?=\s|$)/g)) {
    const end = m.index + m[0].length;
    const before = /([\p{L}.]+)$/u.exec(line.slice(start, m.index))?.[1] ?? "";
    const next = /^\s*["“‘(]*(\S)/u.exec(line.slice(end))?.[1] ?? "";
    if (m[0][0] === "." && m[0].length === 1) {
      if (abbreviations.has(before.toLocaleLowerCase())) continue;
      if (/^\p{Lu}$/u.test(before)) continue;
    }
    if (next && /\p{Ll}/u.test(next)) continue;
    out.push({ from: start, to: end });
    start = end;
  }
  if (line.slice(start).trim()) out.push({ from: start, to: line.length });
  return out;
}

/*
 * Dialogue in one paragraph: text inside double quotation marks (“ ” or "). A quote left open
 * at the end of a paragraph closes there, following the convention for speech that runs over
 * several paragraphs. Single quotation marks aren't counted, since they double as apostrophes.
 */
export function quotesIn(line: string) {
  const out: { from: number; to: number }[] = [];
  let open = -1;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "“" && open < 0) open = i;
    else if (c === "”" && open >= 0) {
      out.push({ from: open, to: i + 1 });
      open = -1;
    } else if (c === '"') {
      if (open < 0) open = i;
      else {
        out.push({ from: open, to: i + 1 });
        open = -1;
      }
    }
  }
  if (open >= 0) out.push({ from: open, to: line.length });
  return out;
}

// Syllables by spelling: groups of vowels, less a silent final e. Meant for English only.
export function syllables(word: string) {
  const w = lower(word).replace(/[^a-z]/g, "");
  if (!w) return 0;
  if (w.length <= 3) return 1;
  // Drop a silent ending: "makes", "jumped", "time" (but not "wanted" or "table").
  const core = w
    .replace(/(?:[^laeiouy]es|[^td]ed|[^laeiouy]e)$/, "")
    .replace(/^y/, "");
  return Math.max(1, core.match(/[aeiouy]+/g)?.length ?? 0);
}

export type Speaker = { id: string; name: string; aliases: string[] };
export type ProseChapter = {
  id: string;
  text: string;
  links: LinkRange[];
  // Story bible characters of the chapter's project, for crediting dialogue.
  characters: Speaker[];
};

// Raw counts that add up across chapters; the view derives rates and shares from them.
export type ProseCounts = {
  words: number;
  sentences: number[];
  dialogueWords: number;
  syllables: number;
  englishWords: number;
  adverbs: Record<string, number>;
  vocabulary: Record<string, number>;
  phrases: Record<string, number>;
  speakers: Record<string, { name: string; words: number }>;
  credited: number;
};

const empty = (): ProseCounts => ({
  words: 0,
  sentences: [],
  dialogueWords: 0,
  syllables: 0,
  englishWords: 0,
  adverbs: {},
  vocabulary: {},
  phrases: {},
  speakers: {},
  credited: 0,
});
const bump = (m: Record<string, number>, k: string, n = 1) => {
  m[k] = (m[k] ?? 0) + n;
};
const entityId = (href: string) =>
  href.startsWith("sonder:entity/") ? href.slice(14) : undefined;

export function countChapter(c: ProseChapter): ProseCounts {
  const r = empty();
  const names = new Set(
    c.characters.flatMap((s) => [s.name, ...s.aliases]).map(lower),
  );
  let offset = 0;
  for (const line of c.text.split("\n")) {
    const lineStart = offset;
    offset += line.length + 1;
    const tokens = wordsIn(line);
    if (!tokens.length) continue;
    r.words += tokens.length;
    const quotes = quotesIn(line);
    const inQuote = (t: { from: number }) =>
      quotes.some((q) => t.from >= q.from && t.from < q.to);
    const spoken = tokens.filter(inQuote).length;
    r.dialogueWords += spoken;
    for (const t of tokens) {
      const l = lower(t.word);
      if (isAdverb(t.word)) bump(r.adverbs, l);
      if (/^[a-z']+$/.test(l)) {
        r.englishWords++;
        r.syllables += syllables(l);
      }
      if (
        !stopWords.has(l) &&
        !names.has(l) &&
        /\p{L}/u.test(l) &&
        l.length > 2
      )
        bump(r.vocabulary, l);
    }
    for (const s of sentencesIn(line)) {
      const inside = tokens.filter((t) => t.from >= s.from && t.from < s.to);
      if (inside.length) r.sentences.push(inside.length);
      // Phrases stay within a clause: punctuation between words breaks them.
      let clause: string[] = [];
      let last = s.from;
      const flush = () => {
        for (let n = 2; n <= 4; n++)
          for (let i = 0; i + n <= clause.length; i++) {
            const words = clause.slice(i, i + n);
            if (stopWords.has(words[0]) || stopWords.has(words[n - 1]))
              continue;
            bump(r.phrases, words.join(" "));
          }
        clause = [];
      };
      for (const t of inside) {
        if (/[,;:—–()“”"!?.…]/.test(line.slice(last, t.from))) flush();
        clause.push(lower(t.word));
        last = t.to;
      }
      flush();
    }
    // Dialogue is credited when the paragraph names exactly one character outside the quotes.
    if (!spoken || !c.characters.length) continue;
    const outside = (from: number, to: number) =>
      !quotes.some((q) => from < q.to && to > q.from);
    const named = new Set<string>();
    for (const l of c.links) {
      const id = entityId(l.href);
      if (
        id &&
        l.from >= lineStart &&
        l.to <= lineStart + line.length &&
        outside(l.from - lineStart, l.to - lineStart) &&
        c.characters.some((s) => s.id === id)
      )
        named.add(id);
    }
    for (const s of c.characters)
      for (const n of [s.name, ...s.aliases].filter(Boolean)) {
        const parts = wordsIn(n).length;
        for (let i = 0; i + parts <= tokens.length; i++) {
          const from = tokens[i].from,
            to = tokens[i + parts - 1].to;
          if (line.slice(from, to) === n && outside(from, to)) named.add(s.id);
        }
      }
    if (named.size !== 1) continue;
    const [id] = named;
    const who = c.characters.find((s) => s.id === id)!;
    r.speakers[id] ??= { name: who.name, words: 0 };
    r.speakers[id].words += spoken;
    r.credited += spoken;
  }
  return r;
}

export function addCounts(a: ProseCounts, b: ProseCounts): ProseCounts {
  const sum = (x: Record<string, number>, y: Record<string, number>) => {
    const out = { ...x };
    for (const [k, v] of Object.entries(y)) bump(out, k, v);
    return out;
  };
  const speakers = { ...a.speakers };
  for (const [k, v] of Object.entries(b.speakers))
    speakers[k] = {
      name: v.name,
      words: (speakers[k]?.words ?? 0) + v.words,
    };
  return {
    words: a.words + b.words,
    sentences: [...a.sentences, ...b.sentences],
    dialogueWords: a.dialogueWords + b.dialogueWords,
    syllables: a.syllables + b.syllables,
    englishWords: a.englishWords + b.englishWords,
    adverbs: sum(a.adverbs, b.adverbs),
    vocabulary: sum(a.vocabulary, b.vocabulary),
    phrases: sum(a.phrases, b.phrases),
    speakers,
    credited: a.credited + b.credited,
  };
}

export const buckets = [
  { label: "1–5", max: 5 },
  { label: "6–10", max: 10 },
  { label: "11–15", max: 15 },
  { label: "16–20", max: 20 },
  { label: "21–30", max: 30 },
  { label: "31 or more", max: Infinity },
];

const percentile = (sorted: number[], p: number) =>
  sorted.length
    ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]
    : 0;
const top = (m: Record<string, number>, min: number, limit: number) =>
  Object.entries(m)
    .filter(([, n]) => n >= min)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit);

const easeBands: [number, string][] = [
  [90, "very easy"],
  [80, "easy"],
  [70, "fairly easy"],
  [60, "plain English"],
  [50, "fairly hard"],
  [30, "hard"],
  [-Infinity, "very hard"],
];

// What the view shows, rounded so it doesn't claim more precision than the rules have.
export function summarize(c: ProseCounts) {
  const sorted = [...c.sentences].sort((a, b) => a - b);
  const sentences = sorted.length;
  const average = sentences ? c.words / sentences : 0;
  const histogram = buckets.map((b, i) => ({
    label: b.label,
    count: sorted.filter(
      (n) => n <= b.max && (i === 0 || n > buckets[i - 1].max),
    ).length,
  }));
  // Readability needs enough English words to mean anything.
  const readable = sentences >= 3 && c.englishWords >= 50;
  const perWord = c.englishWords ? c.syllables / c.englishWords : 0;
  const perSentence = sentences ? c.englishWords / sentences : 0;
  const ease = 206.835 - 1.015 * perSentence - 84.6 * perWord;
  const grade = 0.39 * perSentence + 11.8 * perWord - 15.59;
  const adverbs = Object.values(c.adverbs).reduce((a, b) => a + b, 0);
  // Phrases: drop a shorter phrase that only ever appears inside a longer one.
  const repeated = top(c.phrases, 2, 60);
  const phrases = repeated
    .filter(
      ([p, n]) =>
        !repeated.some(
          ([q, m]) =>
            q !== p && m === n && (" " + q + " ").includes(" " + p + " "),
        ),
    )
    .slice(0, 10);
  return {
    words: c.words,
    sentences,
    average: Math.round(average),
    middle: [percentile(sorted, 0.25), percentile(sorted, 0.75)] as const,
    shortest: sorted[0] ?? 0,
    longest: sorted[sentences - 1] ?? 0,
    histogram,
    dialogue: c.words ? Math.round((c.dialogueWords / c.words) * 100) : 0,
    dialogueWords: c.dialogueWords,
    adverbs,
    adverbRate: c.words ? Math.round((adverbs / c.words) * 1000) : 0,
    topAdverbs: top(c.adverbs, 1, 8),
    readability: readable
      ? {
          grade: Math.max(0, Math.round(grade)),
          ease: Math.round(ease / 5) * 5,
          band: easeBands.find(([min]) => ease >= min)![1],
        }
      : undefined,
    vocabulary: top(c.vocabulary, 3, 12),
    phrases,
    speakers: Object.entries(c.speakers)
      .map(([id, s]) => ({ id, name: s.name, words: s.words }))
      .sort((a, b) => b.words - a.words || a.name.localeCompare(b.name)),
    credited: c.dialogueWords
      ? Math.round((c.credited / c.dialogueWords) * 100)
      : 0,
  };
}
export type ProseSummary = ReturnType<typeof summarize>;
