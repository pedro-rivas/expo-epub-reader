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
  const p = new Paginator(pageHeight, options);
  p.push(blocks);
  return p.finish();
}

/**
 * Incremental paginator: feed measured blocks as they are typeset (`push`), then
 * `finish()`. Gives exactly the same pages as `paginate()` over all blocks at once.
 * Pages in `pages` are final as soon as they appear (the page being filled is not
 * listed yet). One block of look-ahead is kept back for keep-with-next, so the last
 * pushed block is only placed by the next `push` or by `finish`.
 */
export class Paginator {
  /** Final pages so far. */
  readonly pages: Page[] = [];
  readonly blocks: MeasuredBlock[] = [];
  done = false;
  private readonly orphans: number;
  private readonly widows: number;
  private slices: PageSlice[] = [];
  private y = 0;
  private prevMarginBottom = 0;
  private next = 0;

  constructor(
    private readonly pageHeight: number,
    options: PaginateOptions = {},
  ) {
    this.orphans = options.orphans ?? 2;
    this.widows = options.widows ?? 2;
  }

  push(blocks: MeasuredBlock[]): void {
    if (this.done) throw new Error('Paginator already finished');
    for (const b of blocks) this.blocks.push(b);
    // keep the last block back: placing block i may look at block i+1
    while (this.next < this.blocks.length - 1) this.place(this.next++);
  }

  finish(): Page[] {
    if (!this.done) {
      while (this.next < this.blocks.length) this.place(this.next++);
      this.newPage();
      if (!this.pages.length) this.pages.push({ index: 0, slices: [], start: { block: 0, index: 0 }, end: { block: 0, index: 0 } });
      this.done = true;
    }
    return this.pages;
  }

  private newPage(): void {
    if (this.slices.length) {
      this.pages.push(makePage(this.pages.length, this.slices));
      this.slices = [];
    }
    this.y = 0;
    this.prevMarginBottom = 0;
  }

  /** Height the first lines of block i need, used for keep-with-next. */
  private leadHeight(i: number): number {
    const b = this.blocks[i];
    if (!b) return 0;
    if (b.kind === 'text' && b.lines?.length) {
      const n = Math.min(b.lines.length, this.orphans);
      return b.marginTop + b.lines[n - 1].bottom;
    }
    return b.marginTop + Math.min(b.height, this.pageHeight);
  }

  private place(i: number): void {
    const { pageHeight, orphans, widows } = this;
    const b = this.blocks[i];
    if ((b.pageBreakBefore || b.fullPage) && this.y > 0) this.newPage();

    const gap = this.y === 0 ? 0 : Math.max(this.prevMarginBottom, b.marginTop);

    // ---- atomic blocks -------------------------------------------------------
    if (b.kind !== 'text' || !b.lines || b.lines.length === 0) {
      let h = Math.min(b.height, pageHeight);
      if (this.y > 0 && this.y + gap + h > pageHeight) {
        this.newPage();
      }
      const top = this.y === 0 ? 0 : this.y + gap;
      if (b.fullPage) h = Math.min(b.height, pageHeight);
      this.slices.push({ block: i, y: top, offsetY: 0, height: h, startChar: 0, endChar: 0 });
      this.y = top + h;
      this.prevMarginBottom = b.marginBottom;
      if (b.fullPage) this.newPage();
      return;
    }

    // ---- keep headings with the following paragraph ---------------------------
    if (b.keepWithNext && this.y > 0) {
      const need = gap + b.height + this.leadHeight(i + 1);
      if (this.y + need > pageHeight && need <= pageHeight) this.newPage();
    }

    // ---- text blocks, split at line boundaries --------------------------------
    const lines = b.lines;
    let s = 0;
    while (s < lines.length) {
      const g = this.y === 0 ? 0 : s === 0 ? gap : 0;
      const avail = pageHeight - this.y - g;
      const startTop = lines[s].top;
      // last line e that fits
      let e = s - 1;
      while (e + 1 < lines.length && lines[e + 1].bottom - startTop <= avail + 0.5) e++;

      if (e < s) {
        if (this.y > 0) {
          this.newPage();
          continue;
        }
        e = s; // a single line taller than the page: force it
      }

      // orphan control: don't leave fewer than `orphans` lines at the page bottom
      const fitsAll = e === lines.length - 1;
      if (!fitsAll && s === 0 && this.y > 0 && e + 1 < orphans && lines.length > e + 1) {
        this.newPage();
        continue;
      }
      // widow control: don't carry fewer than `widows` lines to the next page
      if (!fitsAll) {
        const remaining = lines.length - 1 - e;
        if (remaining < widows) {
          const pulled = e - (widows - remaining);
          if (pulled >= s && (pulled - s + 1 >= orphans || this.y === 0 || s > 0)) e = pulled;
        }
      }

      const top = this.y + g;
      const height = lines[e].bottom - startTop;
      this.slices.push({
        block: i,
        y: top,
        offsetY: startTop,
        height,
        startChar: lines[s].start,
        endChar: lines[e].end,
      });
      this.y = top + height;
      s = e + 1;
      if (s < lines.length) this.newPage();
    }
    this.prevMarginBottom = b.marginBottom;
  }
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
