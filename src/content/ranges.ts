/**
 * Text ranges inside a chapter's content model, and their CFI form
 * (`epubcfi(/6/4!/4/10,/1:5,/1:12)`). A range is half-open: [start, end).
 */
import { blockText, locateStepPosition, stepPositionAt, type ChapterContent } from './htmlToBlocks';
import { EpubCFI } from '../core/epubcfi';
import type { PagePosition } from '../layout/paginator';

export interface ContentRange {
  start: PagePosition;
  /** Exclusive. */
  end: PagePosition;
}

/** Range CFI for [start, end) (both inside text blocks of `content`). */
export function cfiForRange(content: ChapterContent, range: ContentRange, cfiBase: string): string | undefined {
  const startBlock = content.blocks[range.start.block];
  const endBlock = content.blocks[range.end.block];
  if (!startBlock || !endBlock) return undefined;
  const a = stepPositionAt(startBlock, range.start.index);
  // the end is the position just after the last character of the range
  const lastIndex = Math.max(0, range.end.index - 1);
  const b = stepPositionAt(endBlock, lastIndex);
  if (!a || !b) return undefined;
  const endOffset = b.offset != null ? b.offset + (range.end.index > 0 ? 1 : 0) : null;
  return EpubCFI.fromStepRange({ steps: a.steps, offset: a.offset ?? null }, { steps: b.steps, offset: endOffset }, cfiBase).toString();
}

/**
 * Positions of a range CFI in `content` (or of a point CFI, as an empty range).
 * Undefined when the CFI doesn't point into this chapter's text.
 */
export function locateRange(content: ChapterContent, cfi: string | EpubCFI): ContentRange | undefined {
  const c = typeof cfi === 'string' ? new EpubCFI(cfi) : cfi;
  if (!c.range || !c.start || !c.end) {
    const at = locateStepPosition(content, c.path.steps, c.path.terminal.offset ?? 0);
    return at ? { start: at, end: at } : undefined;
  }
  const start = locateStepPosition(content, [...c.path.steps, ...c.start.steps], c.start.terminal.offset ?? 0);
  const endOffset = c.end.terminal.offset;
  const last =
    endOffset != null && endOffset > 0
      ? locateStepPosition(content, [...c.path.steps, ...c.end.steps], endOffset - 1)
      : locateStepPosition(content, [...c.path.steps, ...c.end.steps], 0);
  if (!start || !last) return undefined;
  const end = endOffset != null && endOffset > 0 ? { block: last.block, index: last.index + 1 } : last;
  if (end.block < start.block || (end.block === start.block && end.index < start.index)) return undefined;
  return { start, end };
}

/** Plain text of a range (for excerpts, copy, notes). */
export function rangeText(content: ChapterContent, range: ContentRange): string {
  const parts: string[] = [];
  for (let b = range.start.block; b <= range.end.block; b++) {
    const block = content.blocks[b];
    if (!block || block.kind !== 'text') continue;
    const text = blockText(block);
    const from = b === range.start.block ? range.start.index : 0;
    const to = b === range.end.block ? range.end.index : text.length;
    parts.push(text.slice(from, to));
  }
  return parts.join('\n');
}

const WORD = /[\p{L}\p{N}\p{M}_]/u;
const JOINER = /['’-]/;

/**
 * The word around a caret position (letters, digits and apostrophes/hyphens inside a
 * word), or undefined when the position isn't next to a word.
 */
export function wordRangeAt(content: ChapterContent, pos: PagePosition): ContentRange | undefined {
  const block = content.blocks[pos.block];
  if (!block || block.kind !== 'text') return undefined;
  const text = blockText(block);
  const isWord = (i: number) =>
    i >= 0 && i < text.length && (WORD.test(text[i]) || (JOINER.test(text[i]) && WORD.test(text[i - 1] ?? '') && WORD.test(text[i + 1] ?? '')));
  // the caret is between chars: prefer the char after it, then the one before
  let at = isWord(pos.index) ? pos.index : isWord(pos.index - 1) ? pos.index - 1 : -1;
  if (at === -1) return undefined;
  let start = at;
  while (isWord(start - 1)) start--;
  while (isWord(at + 1)) at++;
  return { start: { block: pos.block, index: start }, end: { block: pos.block, index: at + 1 } };
}

/** -1 / 0 / 1: document order of two positions. */
export function comparePositions(a: PagePosition, b: PagePosition): number {
  return a.block !== b.block ? Math.sign(a.block - b.block) : Math.sign(a.index - b.index);
}

/** The smallest range containing both. */
export function unionRanges(a: ContentRange, b: ContentRange): ContentRange {
  return {
    start: comparePositions(a.start, b.start) <= 0 ? a.start : b.start,
    end: comparePositions(a.end, b.end) >= 0 ? a.end : b.end,
  };
}
