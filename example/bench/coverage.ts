/**
 * Rendering QA: checks that no content is lost between the EPUB source and what the
 * reader paints, for every chapter of every book, using the real Skia layouts.
 *
 *  - lines:   block text → Skia line boxes (lines must cover the whole text, in order)
 *  - pages:   line boxes → page slices (every line on exactly one page, never clipped)
 *  - scroll:  blocks → continuous strip (monotonic, inside the strip)
 *
 * Parser coverage (source XHTML → blocks) doesn't depend on Skia and lives in
 * `example/qa/parserCoverage.test.ts`.
 *
 * Overlaps that only cover whitespace (Skia's line boxes share the newline char of a
 * hard line break) are not counted: no visible text is lost or repeated.
 *
 * Run with `epubbench://run?phases=coverage&iterations=1`.
 */
import { Book, ReaderEngine, blockText, lightTheme, mergeTheme, type ChapterLayout, type TextBlock } from 'expo-epub-reader';

import { BOOKS, bookBytes, type Metrics } from './compute';

export interface QaIssue {
  book: string;
  size: string;
  kind: 'lineGap' | 'pageGap' | 'pageDup' | 'clippedLine' | 'clippedBlock' | 'scroll';
  chapter: string;
  page?: number;
  block?: number;
  detail: string;
}

function checkLayout(layout: ChapterLayout, push: (i: Omit<QaIssue, 'book' | 'size' | 'chapter'>) => void) {
  const blocks = layout.blocks;
  const pageH = layout.contentHeight;

  // ---- lines cover the block text --------------------------------------------------
  blocks.forEach((lb, bi) => {
    if (lb.block.kind !== 'text') {
      if (lb.height > pageH + 0.5) push({ kind: 'clippedBlock', block: bi, detail: `${lb.block.kind} ${Math.round(lb.height)}px > page ${Math.round(pageH)}px` });
      return;
    }
    const text = blockText(lb.block as TextBlock);
    const lines = lb.lines;
    if (!lines.length) {
      if (text.trim()) push({ kind: 'lineGap', block: bi, detail: `no lines for "${text.slice(0, 60)}"` });
      return;
    }
    if (text.slice(0, lines[0].start).trim()) push({ kind: 'lineGap', block: bi, detail: `text before first line: "${text.slice(0, lines[0].start).slice(0, 60)}"` });
    for (let i = 1; i < lines.length; i++) {
      if (lines[i].start !== lines[i - 1].end) {
        const a = Math.min(lines[i].start, lines[i - 1].end);
        const lost = text.slice(a, Math.max(lines[i].start, lines[i - 1].end));
        if (lost.trim())
          push({ kind: 'lineGap', block: bi, detail: `line ${i}: ${lines[i - 1].end}→${lines[i].start} "${lost.slice(0, 40)}"` });
      }
    }
    const tail = text.slice(lines[lines.length - 1].end);
    if (tail.trim()) push({ kind: 'lineGap', block: bi, detail: `text after last line: "${tail.slice(0, 60)}"` });
  });

  // ---- page slices: every line exactly once, never clipped ---------------------------
  const seen = new Map<number, { page: number; s: (typeof layout.pages)[number]['slices'][number] }[]>();
  for (const page of layout.pages) {
    for (const s of page.slices) {
      const list = seen.get(s.block) ?? [];
      list.push({ page: page.index, s });
      seen.set(s.block, list);
      if (s.y + s.height > pageH + 0.5) push({ kind: 'clippedBlock', page: page.index, block: s.block, detail: `slice bottom ${Math.round(s.y + s.height)} > page ${Math.round(pageH)}` });
    }
  }
  blocks.forEach((lb, bi) => {
    const list = seen.get(bi) ?? [];
    const isText = lb.block.kind === 'text' && lb.lines.length > 0;
    if (!isText) {
      if (list.length !== 1) push({ kind: list.length ? 'pageDup' : 'pageGap', block: bi, detail: `${lb.block.kind} block on ${list.length} pages` });
      return;
    }
    const lines = lb.lines;
    if (!list.length) {
      push({ kind: 'pageGap', block: bi, detail: `text block on no page: "${blockText(lb.block as TextBlock).slice(0, 60)}"` });
      return;
    }
    if (list[0].s.startChar !== lines[0].start) push({ kind: 'pageGap', page: list[0].page, block: bi, detail: `first slice starts at ${list[0].s.startChar}, not ${lines[0].start}` });
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1];
      const b = list[i];
      const text = blockText(lb.block as TextBlock);
      const between = text.slice(Math.min(a.s.endChar, b.s.startChar), Math.max(a.s.endChar, b.s.startChar));
      if (b.s.startChar !== a.s.endChar && between.trim()) {
        push({
          kind: b.s.startChar > a.s.endChar ? 'pageGap' : 'pageDup',
          page: b.page,
          block: bi,
          detail: `p${a.page}→p${b.page}: ${a.s.endChar}→${b.s.startChar} "${between.slice(0, 60)}"`,
        });
      }
    }
    const last = list[list.length - 1].s;
    if (last.endChar !== lines[lines.length - 1].end) push({ kind: 'pageGap', page: list[list.length - 1].page, block: bi, detail: `last slice ends at ${last.endChar}, not ${lines[lines.length - 1].end}` });
    // lines inside each slice must fit in the slice (no half-visible line at a page bottom)
    const text = blockText(lb.block as TextBlock);
    for (const { page, s } of list) {
      for (const ln of lines) {
        if (ln.start < s.startChar || ln.end > s.endChar || !text.slice(ln.start, ln.end).trim()) continue;
        if (ln.top < s.offsetY - 0.5 || ln.bottom > s.offsetY + s.height + 0.5) {
          push({ kind: 'clippedLine', page, block: bi, detail: `line ${ln.start}-${ln.end} [${Math.round(ln.top)},${Math.round(ln.bottom)}] outside slice [${Math.round(s.offsetY)},${Math.round(s.offsetY + s.height)}]` });
          break;
        }
      }
    }
  });

  // ---- scrolled strip -----------------------------------------------------------------
  const flow = layout.flow;
  for (let i = 0; i < blocks.length; i++) {
    const top = flow.tops[i];
    if (!(top >= 0) || top + blocks[i].height > flow.height + 0.5 || (i > 0 && top < flow.tops[i - 1] + blocks[i - 1].height - 0.5)) {
      push({ kind: 'scroll', block: i, detail: `block top ${top} height ${blocks[i].height} (strip ${flow.height})` });
    }
  }
}

export async function runCoverage(
  width: number,
  height: number,
): Promise<{ metrics: Metrics; issues: QaIssue[] }> {
  const metrics: Metrics = {};
  const issues: QaIssue[] = [];
  const configs = [
    { label: `${Math.round(width)}x${Math.round(height)}@18`, fontSize: 18 },
    { label: `${Math.round(width)}x${Math.round(height)}@24`, fontSize: 24 },
  ];
  for (const b of BOOKS) {
    const book = await Book.open(await bookBytes(b.id));
    for (const cfg of configs) {
      const engine = new ReaderEngine(book, { theme: mergeTheme({ ...lightTheme, fontSize: cfg.fontSize }), width, height });
      let pages = 0;
      const counts: Record<string, number> = {};
      for (const section of book.spine.spineItems) {
        const layout = await engine.layout(section.index);
        pages += layout.pageCount;
        const chapter = section.href;
        checkLayout(layout, (i) => {
          counts[i.kind] = (counts[i.kind] ?? 0) + 1;
          issues.push({ book: b.id, size: cfg.label, chapter, ...i });
        });
        await new Promise((r) => setTimeout(r, 0));
      }
      engine.dispose();
      const p = `qa.${b.id}.${cfg.fontSize}pt`;
      metrics[`${p}.pages`] = pages;
      for (const k of ['pageGap', 'pageDup', 'clippedLine', 'clippedBlock', 'lineGap', 'scroll']) metrics[`${p}.${k}`] = counts[k] ?? 0;
    }
    book.destroy();
  }
  return { metrics, issues };
}
