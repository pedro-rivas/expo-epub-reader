/**
 * Text statistics of a chapter, for book-wide progress and reading time. Positions are
 * measured in characters of the content model (what the reader shows), so progress is
 * stable across font sizes, themes, screen sizes and flows.
 */
import { blockText, type ChapterContent } from './htmlToBlocks';
import type { PagePosition } from '../layout/paginator';

export interface TextStats {
  /** Characters of text in the chapter. */
  chars: number;
  /** Words (whitespace-separated runs; CJK text counts each character). */
  words: number;
  /** Characters before each block (same length as `content.blocks`). */
  blockStarts: number[];
}

const CJK = /[぀-ヿ㐀-䶿一-鿿가-힯豈-﫿]/g;

export function countWords(text: string): number {
  const cjk = text.match(CJK)?.length ?? 0;
  const rest = cjk ? text.replace(CJK, ' ') : text;
  let words = 0;
  let inWord = false;
  for (let i = 0; i < rest.length; i++) {
    const space = rest.charCodeAt(i) <= 32 || rest[i] === ' ';
    if (!space && !inWord) words++;
    inWord = !space;
  }
  return words + cjk;
}

export function textStats(content: ChapterContent): TextStats {
  const blockStarts: number[] = [];
  let chars = 0;
  let words = 0;
  for (const block of content.blocks) {
    blockStarts.push(chars);
    if (block.kind !== 'text') continue;
    const text = blockText(block);
    chars += text.length;
    words += countWords(text);
  }
  return { chars, words, blockStarts };
}

/** Characters of the chapter before a position. */
export function charsBefore(stats: TextStats, pos: PagePosition): number {
  const start = stats.blockStarts[pos.block];
  if (start === undefined) return stats.chars;
  return Math.min(stats.chars, start + pos.index);
}
