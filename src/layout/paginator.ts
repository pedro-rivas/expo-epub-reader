/**
 * Splits measured blocks into pages. Pure (no Skia) so it can be unit tested.
 *
 * A text block that crosses a page boundary is split between lines: the same laid-out
 * paragraph is painted on both pages, shifted by `offsetY` and clipped to `height`.
 */

export interface MeasuredLine {
  /** Top of the line box relative to the block's top (px). */
  top: number;
  /** Bottom of the line box (px). */
  bottom: number;
  /** First char index of the line in the block's text. */
  start: number;
  /** End char index (exclusive). */
  end: number;
}

export interface MeasuredBlock {
  kind: 'text' | 'image' | 'rule';
  height: number;
  marginTop: number;
  marginBottom: number;
  /** For text blocks: line boxes. Other blocks are atomic. */
  lines?: MeasuredLine[];
  keepWithNext?: boolean;
  pageBreakBefore?: boolean;
  /** Atomic block that should occupy a page on its own (cover images). */
  fullPage?: boolean;
}

export interface PageSlice {
  block: number;
  /** Where the slice starts on the page (px from the content-area top). */
  y: number;
  /** Offset into the block where the slice starts (px). */
  offsetY: number;
  /** Visible height of the slice. */
  height: number;
  startChar: number;
  endChar: number;
}

export interface PagePosition {
  block: number;
  /** Char index inside the block (0 for atomic blocks). */
  index: number;
}

export interface Page {
  index: number;
  slices: PageSlice[];
  start: PagePosition;
  end: PagePosition;
}

export interface PaginateOptions {
  /** Minimum lines of a paragraph left at the bottom of a page. */
  orphans?: number;
  /** Minimum lines of a paragraph carried to the top of the next page. */
  widows?: number;
}

export function paginate(blocks: MeasuredBlock[], pageHeight: number, options: PaginateOptions = {}): Page[] {
  const orphans = options.orphans ?? 2;
  const widows = options.widows ?? 2;
  const pages: Page[] = [];
  let slices: PageSlice[] = [];
  let y = 0;
  let prevMarginBottom = 0;

  const newPage = () => {
    if (slices.length) {
      pages.push(makePage(pages.length, slices));
      slices = [];
    }
    y = 0;
    prevMarginBottom = 0;
  };

  /** Height the first lines of block i need, used for keep-with-next. */
  const leadHeight = (i: number): number => {
    const b = blocks[i];
    if (!b) return 0;
    if (b.kind === 'text' && b.lines?.length) {
      const n = Math.min(b.lines.length, orphans);
      return b.marginTop + b.lines[n - 1].bottom;
    }
    return b.marginTop + Math.min(b.height, pageHeight);
  };

  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if ((b.pageBreakBefore || b.fullPage) && y > 0) newPage();

    const gap = y === 0 ? 0 : Math.max(prevMarginBottom, b.marginTop);

    // ---- atomic blocks -------------------------------------------------------
    if (b.kind !== 'text' || !b.lines || b.lines.length === 0) {
      let h = Math.min(b.height, pageHeight);
      if (y > 0 && y + gap + h > pageHeight) {
        newPage();
      }
      const top = y === 0 ? 0 : y + gap;
      if (b.fullPage) h = Math.min(b.height, pageHeight);
      slices.push({ block: i, y: top, offsetY: 0, height: h, startChar: 0, endChar: 0 });
      y = top + h;
      prevMarginBottom = b.marginBottom;
      if (b.fullPage) newPage();
      continue;
    }

    // ---- keep headings with the following paragraph ---------------------------
    if (b.keepWithNext && y > 0) {
      const need = gap + b.height + leadHeight(i + 1);
      if (y + need > pageHeight && need <= pageHeight) newPage();
    }

    // ---- text blocks, split at line boundaries --------------------------------
    const lines = b.lines;
    let s = 0;
    while (s < lines.length) {
      const g = y === 0 ? 0 : s === 0 ? gap : 0;
      const avail = pageHeight - y - g;
      const startTop = lines[s].top;
      // last line e that fits
      let e = s - 1;
      while (e + 1 < lines.length && lines[e + 1].bottom - startTop <= avail + 0.5) e++;

      if (e < s) {
        if (y > 0) {
          newPage();
          continue;
        }
        e = s; // a single line taller than the page: force it
      }

      // orphan control: don't leave fewer than `orphans` lines at the page bottom
      const fitsAll = e === lines.length - 1;
      if (!fitsAll && s === 0 && y > 0 && e + 1 < orphans && lines.length > e + 1) {
        newPage();
        continue;
      }
      // widow control: don't carry fewer than `widows` lines to the next page
      if (!fitsAll) {
        const remaining = lines.length - 1 - e;
        if (remaining < widows) {
          const pulled = e - (widows - remaining);
          if (pulled >= s && (pulled - s + 1 >= orphans || y === 0 || s > 0)) e = pulled;
        }
      }

      const top = y + g;
      const height = lines[e].bottom - startTop;
      slices.push({
        block: i,
        y: top,
        offsetY: startTop,
        height,
        startChar: lines[s].start,
        endChar: lines[e].end,
      });
      y = top + height;
      s = e + 1;
      if (s < lines.length) newPage();
    }
    prevMarginBottom = b.marginBottom;
  }
  newPage();
  if (!pages.length) pages.push({ index: 0, slices: [], start: { block: 0, index: 0 }, end: { block: 0, index: 0 } });
  return pages;
}

function makePage(index: number, slices: PageSlice[]): Page {
  const first = slices[0];
  const last = slices[slices.length - 1];
  return {
    index,
    slices,
    start: { block: first.block, index: first.startChar },
    end: { block: last.block, index: last.endChar },
  };
}

/** Page containing a block/char position (last page whose start <= pos). */
export function pageForPosition(pages: Page[], pos: PagePosition): number {
  let found = 0;
  for (let i = 0; i < pages.length; i++) {
    const s = pages[i].start;
    if (s.block < pos.block || (s.block === pos.block && s.index <= pos.index)) found = i;
    else break;
  }
  return found;
}
