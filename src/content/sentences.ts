/**
 * Sentences of a chapter, for reading aloud: each sentence keeps its position in the
 * content model (so it can be highlighted and turned into a CFI) and the text to speak,
 * with a map from spoken characters back to content positions (for word boundaries).
 *
 * Sentences never span blocks: a paragraph, heading or list item ends one. Note reference
 * markers (the "1" of a footnote link) are left out of the spoken text.
 */
import { type ChapterContent, type TextBlock } from './htmlToBlocks';
import { comparePositions, type ContentRange } from './ranges';
import type { PagePosition } from '../layout/paginator';

export interface Sentence {
  /** Where the sentence is, trimmed of surrounding whitespace. */
  range: ContentRange;
  /** What to speak. */
  text: string;
  /** For each character of `text`, its character index in the block (`range.start.block`). */
  offsets: number[];
  /** The sentence is (part of) a heading. */
  heading: boolean;
}

export interface SentenceOptions {
  /**
   * Longer sentences are split, at a clause or word boundary (speech engines limit the
   * length of one utterance; Android allows 4000 characters). Default 1000.
   */
  maxLength?: number;
}

/**
 * Abbreviations that come before what they qualify ("Dr. Watson", "No. 5"), so their
 * period never ends a sentence (lowercase, without the period). Others ("etc.", "p.m.",
 * "U.S.") end one when a capitalised word follows.
 */
const ABBREVIATIONS = new Set(
  (
    'mr mrs ms mx dr st prof rev hon gen col capt cpt lt sgt maj cmdr adm gov sen rep pres ' +
    'mt ft no nos vol vols ch chap fig figs pp p para sec art approx cf vs'
  ).split(' '),
);

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const UPPER = /\p{Lu}/u;
const CLOSERS = /["'”’»)\]}]/;
const OPENERS = /["'“‘«([{¿¡—–-]/;
/** Ends a sentence wherever it appears (CJK full stops need no following space). */
const HARD_END = /[。！？]/;
const END = /[.!?…‼⁇⁈⁉]/;

/** The chapter's sentences in reading order. */
export function sentencesOf(content: ChapterContent, options: SentenceOptions = {}): Sentence[] {
  const maxLength = Math.max(40, options.maxLength ?? 1000);
  const out: Sentence[] = [];
  for (const block of content.blocks) {
    if (block.kind !== 'text') continue;
    const { text, offsets } = spokenText(block);
    const heading = block.headingLevel != null;
    for (const [from, to] of sentenceSpans(text)) {
      for (const [a, b] of splitLong(text, from, to, maxLength)) {
        const t = text.slice(a, b);
        if (!LETTER_OR_DIGIT.test(t)) continue; // "* * *", lone punctuation
        const o = offsets.slice(a, b);
        out.push({
          range: { start: { block: block.index, index: o[0] }, end: { block: block.index, index: o[o.length - 1] + 1 } },
          text: t,
          offsets: o,
          heading,
        });
      }
    }
  }
  return out;
}

/** Index of the sentence at `pos` (the one containing it, or the first after it); -1 if none. */
export function sentenceIndexAt(sentences: readonly Sentence[], pos: PagePosition): number {
  let lo = 0;
  let hi = sentences.length;
  // first sentence whose end is after pos
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (comparePositions(sentences[mid].range.end, pos) <= 0) lo = mid + 1;
    else hi = mid;
  }
  return lo < sentences.length ? lo : -1;
}

/**
 * Content range of the spoken characters [from, to) of a sentence (e.g. a word reported
 * by the speech engine). Undefined when the span is empty or outside the sentence.
 */
export function sentenceSubrange(sentence: Sentence, from: number, to: number): ContentRange | undefined {
  const a = Math.max(0, from);
  const b = Math.min(sentence.offsets.length, to);
  if (b <= a) return undefined;
  const block = sentence.range.start.block;
  return { start: { block, index: sentence.offsets[a] }, end: { block, index: sentence.offsets[b - 1] + 1 } };
}

const WORD_CHAR = /[\p{L}\p{N}\p{M}'’]/u;

/**
 * Snap a word reported by a speech engine to a word of `text`: engines can report
 * positions that drift from the text they were given (iOS does after a URL), while the
 * lengths stay right. Returns `index` when a word starts there, else the nearest word
 * start (within `maxShift`) whose length fits, else the start of the word containing
 * `index`.
 */
export function alignSpokenWord(text: string, index: number, length: number, maxShift = 16): number {
  const isWord = (p: number) => p >= 0 && p < text.length && WORD_CHAR.test(text[p]);
  const startsWord = (p: number) => isWord(p) && !isWord(p - 1);
  const wordLength = (p: number) => {
    let q = p;
    while (isWord(q)) q++;
    return q - p;
  };
  // the reported length may include trailing punctuation ("date:")
  const fits = (p: number) => {
    const n = wordLength(p);
    return n <= length && length - n <= 2;
  };
  if (startsWord(index) && fits(index)) return index;
  for (let d = 1; d <= maxShift; d++) {
    if (startsWord(index - d) && fits(index - d)) return index - d;
    if (startsWord(index + d) && fits(index + d)) return index + d;
  }
  if (startsWord(index)) return index;
  let p = Math.max(0, Math.min(index, text.length - 1));
  while (p > 0 && isWord(p - 1)) p--;
  return p;
}

/** A block's text without note reference markers; line breaks become spaces. */
function spokenText(block: TextBlock): { text: string; offsets: number[] } {
  let text = '';
  const offsets: number[] = [];
  let pos = 0;
  for (const run of block.runs) {
    if (!run.noteref) {
      for (let i = 0; i < run.text.length; i++) {
        const c = run.text[i];
        text += c === '\n' || c === '­' ? (c === '\n' ? ' ' : '') : c;
        if (c !== '­') offsets.push(pos + i);
      }
    }
    pos += run.text.length;
  }
  return { text, offsets };
}

/** [start, end) of each sentence in `text`, trimmed. */
function sentenceSpans(text: string): [number, number][] {
  const spans: [number, number][] = [];
  let start = 0;
  const push = (end: number) => {
    let a = start;
    let b = end;
    while (a < b && /\s/.test(text[a])) a++;
    while (b > a && /\s/.test(text[b - 1])) b--;
    if (b > a) spans.push([a, b]);
    start = end;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (HARD_END.test(c)) {
      let j = i + 1;
      while (j < text.length && (HARD_END.test(text[j]) || CLOSERS.test(text[j]) || /[」』）]/.test(text[j]))) j++;
      push(j);
      i = j - 1;
      continue;
    }
    if (!END.test(c)) continue;
    // the run of terminal punctuation and closing quotes/brackets
    let j = i + 1;
    while (j < text.length && (END.test(text[j]) || CLOSERS.test(text[j]))) j++;
    if (j < text.length && !/\s/.test(text[j])) {
      i = j - 1; // "3.14", "e.g.x", "Yahoo!Mail": not an end
      continue;
    }
    if (c === '.' && j === i + 1 && !endsSentenceAfterPeriod(text, i)) {
      i = j - 1;
      continue;
    }
    // what follows the space: a lowercase word continues the sentence ("… he said? no")
    let k = j;
    while (k < text.length && /\s/.test(text[k])) k++;
    if (k < text.length && !UPPER.test(text[k]) && !/\p{N}/u.test(text[k]) && !OPENERS.test(text[k]) && /\p{Ll}/u.test(text[k])) {
      i = j - 1;
      continue;
    }
    push(j);
    i = j - 1;
  }
  push(text.length);
  return spans;
}

/** A single period after a word: does it end the sentence? */
function endsSentenceAfterPeriod(text: string, dot: number): boolean {
  // the token before the period (letters and inner periods: "e.g", "U.S")
  let a = dot;
  while (a > 0 && /[\p{L}.]/u.test(text[a - 1])) a--;
  const token = text.slice(a, dot);
  if (!token) return true;
  if (ABBREVIATIONS.has(token.toLowerCase())) return false;
  // an initial: "J. R. R. Tolkien" (dotted groups like "U.S." follow the general rule)
  if (/^\p{Lu}$/u.test(token)) return false;
  return true;
}

/** Split [from, to) into pieces of at most `max` chars, preferring clause then word breaks. */
function splitLong(text: string, from: number, to: number, max: number): [number, number][] {
  const out: [number, number][] = [];
  let a = from;
  while (to - a > max) {
    const window = text.slice(a, a + max);
    let cut = -1;
    for (const re of [/[;:,—–]\s/g, /\s/g]) {
      let m: RegExpExecArray | null;
      let last = -1;
      while ((m = re.exec(window))) if (m.index > max / 3) last = m.index + m[0].length;
      if (last > 0) {
        cut = last;
        break;
      }
    }
    if (cut <= 0) cut = max; // one enormous word
    let b = a + cut;
    let e = b;
    while (e > a && /\s/.test(text[e - 1])) e--;
    out.push([a, e]);
    while (b < to && /\s/.test(text[b])) b++;
    a = b;
  }
  if (to > a) out.push([a, to]);
  return out;
}
