/**
 * Full-text search over a chapter's content model. Matching ignores case and accents
 * ("cafe" finds "Café") and treats any run of whitespace as one space. Matches never
 * span two blocks (paragraphs, headings, list items).
 */
import { blockText, type ChapterContent } from './htmlToBlocks';
import type { ContentRange } from './ranges';

export interface SearchOptions {
  /** Match case and accents exactly (default false). */
  exact?: boolean;
  /** Only whole words (default false). */
  wholeWords?: boolean;
  /** Characters of context on each side of a match in `excerpt` (default 40). */
  context?: number;
}

export interface ContentMatch extends ContentRange {
  /** The match with some surrounding text; `…` marks cut text. */
  excerpt: string;
  /** Where the match is inside `excerpt` (for bolding it in a result list). */
  excerptMatch: { start: number; end: number };
}

const MARKS = /[̀-ͯ]/g;
const SPACE = /\s/;

/**
 * Text folded for matching, with `map[i]` = index in the original text of folded char i
 * (and a final entry for the end). Folding never maps one char to several positions in a
 * way that breaks ranges: expansions (ß → ss) point at the same source char.
 */
export function foldText(text: string, exact = false): { folded: string; map: number[] } {
  let folded = '';
  const map: number[] = [];
  let prevSpace = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (SPACE.test(ch)) {
      if (prevSpace) continue;
      prevSpace = true;
      folded += ' ';
      map.push(i);
      continue;
    }
    prevSpace = false;
    const f = exact ? ch : ch.normalize('NFD').replace(MARKS, '').toLowerCase();
    for (const c of f) {
      folded += c;
      map.push(i);
    }
  }
  map.push(text.length);
  return { folded, map };
}

const isWordChar = (c: string | undefined) => !!c && /[\p{L}\p{N}_]/u.test(c);

/** Every match of `query` in `content`, in reading order. */
export function searchContent(content: ChapterContent, query: string, options: SearchOptions = {}): ContentMatch[] {
  const needle = foldText(query.trim(), options.exact).folded;
  if (!needle) return [];
  const context = options.context ?? 40;
  const out: ContentMatch[] = [];
  for (const block of content.blocks) {
    if (block.kind !== 'text') continue;
    const text = blockText(block);
    const { folded, map } = foldText(text, options.exact);
    let from = 0;
    for (;;) {
      const at = folded.indexOf(needle, from);
      if (at === -1) break;
      from = at + Math.max(1, needle.length);
      if (options.wholeWords && (isWordChar(folded[at - 1]) || isWordChar(folded[at + needle.length]))) continue;
      const start = map[at];
      const end = map[at + needle.length - 1] + 1;
      const cutStart = Math.max(0, start - context);
      const cutEnd = Math.min(text.length, end + context);
      // cut excerpts at word boundaries where possible
      let s = cutStart;
      if (s > 0) {
        const sp = text.indexOf(' ', s);
        if (sp !== -1 && sp < start) s = sp + 1;
      }
      let e = cutEnd;
      if (e < text.length) {
        const sp = text.lastIndexOf(' ', e);
        if (sp > end) e = sp;
      }
      const lead = s > 0 ? '…' : '';
      const body = text.slice(s, e).replace(/\s+/g, ' ');
      const excerpt = lead + body + (e < text.length ? '…' : '');
      const matchStart = lead.length + text.slice(s, start).replace(/\s+/g, ' ').length;
      const matchEnd = matchStart + text.slice(start, end).replace(/\s+/g, ' ').length;
      out.push({
        start: { block: block.index, index: start },
        end: { block: block.index, index: end },
        excerpt,
        excerptMatch: { start: matchStart, end: matchEnd },
      });
    }
  }
  return out;
}
