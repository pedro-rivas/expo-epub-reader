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
  kind: 'text' | 'image' | 'rule' | 'cell';
  /** For table cells: the whole row's height (cells of a row share it). */
  height: number;
  marginTop: number;
  marginBottom: number;
  /** For text blocks: line boxes. Other blocks are atomic. */
  lines?: MeasuredLine[];
  keepWithNext?: boolean;
  pageBreakBefore?: boolean;
  /** Atomic block that should occupy a page on its own (cover images). */
  fullPage?: boolean;
  /** Table cells: the row they belong to. A row is placed as a unit at its first cell. */
  row?: MeasuredRow;
  /** Characters in the block (a cell slice ends at its last character). */
  chars?: number;
  /**
   * A floated picture: placed level with the top of the block after it, without moving
   * the blocks down (they were laid out beside it).
   */
  float?: boolean;
  /** Start below the float placed before (the block was not laid out beside it). */
  clear?: boolean;
  /** A float with a caption: the picture and caption's height (`height` is the picture's). */
  floatHeight?: number;
  /** A floated picture's caption: placed `floatTop` below the float's top, beside the flow. */
  floatTop?: number;
  /**
   * Space above and below the block that doesn't collapse with margins (px): the border and
   * padding of boxes starting or ending at it. Above, it is kept at the top of a page too.
   */
  insetTop?: number;
  insetBottom?: number;
}

export interface MeasuredRow {
  table: number;
  /** First cell of the row (the others are placed beside it). */
  start: boolean;
  /** A header row repeated at the top of each page the table continues on. */
  repeat: boolean;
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
  /** A table header row repeated on this page (not part of the page's own text range). */
  repeated?: boolean;
  /** Column of the page the slice is in (two-column spreads); 0 when absent. */
  column?: number;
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
  /**
   * Columns per page (default 1). Text fills a column, then the next one, then the next
   * page: with 2, a page is a two-page spread.
   */
  columns?: number;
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
  private readonly columns: number;
  /** Column being filled on the current page. */
  private column = 0;
  private slices: PageSlice[] = [];
  private y = 0;
  private prevMarginBottom = 0;
  private next = 0;
  /** Top of the table row being placed (its other cells go beside the first). */
  private rowTop = 0;
  /** The current table's repeating header rows: their cells and height. */
  private header: { table: number; cells: number[]; height: number } | null = null;
  /** Bottom of the last float in this column, and its bottom margin. */
  private floatBottom = 0;
  private floatMarginBottom = 0;
  /** Top of the last float (its caption goes under it). */
  private floatTop = 0;

  constructor(
    private readonly pageHeight: number,
    options: PaginateOptions = {},
  ) {
    this.orphans = options.orphans ?? 2;
    this.widows = options.widows ?? 2;
    this.columns = Math.max(1, Math.floor(options.columns ?? 1));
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
      this.endPage();
      if (!this.pages.length) this.pages.push({ index: 0, slices: [], start: { block: 0, index: 0 }, end: { block: 0, index: 0 } });
      this.done = true;
    }
    return this.pages;
  }

  /** Start a new column: the next one on this page, or the first of a new page. */
  private newPage(): void {
    if (this.column + 1 < this.columns && this.slices.some((s) => (s.column ?? 0) === this.column)) {
      this.column++;
      this.y = 0;
      this.prevMarginBottom = 0;
      this.floatBottom = 0;
      return;
    }
    this.endPage();
  }

  /** Close the current page (whatever columns it has filled). */
  private endPage(): void {
    if (this.slices.length) {
      this.pages.push(makePage(this.pages.length, this.slices));
      this.slices = [];
    }
    this.column = 0;
    this.y = 0;
    this.prevMarginBottom = 0;
    this.floatBottom = 0;
  }

  /** Add a slice to the column being filled. */
  private addSlice(slice: PageSlice): void {
    if (this.column) slice.column = this.column;
    this.slices.push(slice);
  }

  /** Height the first lines of block i need, used for keep-with-next. */
  private leadHeight(i: number): number {
    const b = this.blocks[i];
    if (!b) return 0;
    if (b.kind === 'text' && b.lines?.length) {
      const n = Math.min(b.lines.length, this.orphans);
      return b.marginTop + (b.insetTop ?? 0) + b.lines[n - 1].bottom;
    }
    return b.marginTop + (b.insetTop ?? 0) + Math.min(b.height, this.pageHeight);
  }

  private place(i: number): void {
    const { pageHeight, orphans, widows } = this;
    const b = this.blocks[i];
    if (b.row) {
      this.placeCell(i, b, b.row);
      return;
    }
    this.header = null;
    if (b.floatTop !== undefined) {
      this.placeCaption(i, b, b.floatTop);
      return;
    }
    // (a float after another one that is still beside the text starts below it too)
    if (b.clear && this.floatBottom > this.y) {
      this.y = this.floatBottom;
      this.prevMarginBottom = this.floatMarginBottom;
    }
    if (b.float && !b.fullPage) {
      this.placeFloat(i, b);
      return;
    }
    if ((b.pageBreakBefore || b.fullPage) && this.y > 0) this.newPage();

    const inset = b.insetTop ?? 0;
    const gap = this.y === 0 ? 0 : Math.max(this.prevMarginBottom, b.marginTop);

    // ---- atomic blocks -------------------------------------------------------
    if (b.kind !== 'text' || !b.lines || b.lines.length === 0) {
      let h = Math.min(b.height, pageHeight);
      if (this.y > 0 && this.y + gap + inset + h > pageHeight) {
        this.newPage();
      }
      const top = (this.y === 0 ? 0 : this.y + gap) + (b.fullPage ? 0 : inset);
      if (b.fullPage) h = Math.min(b.height, pageHeight);
      this.addSlice({ block: i, y: top, offsetY: 0, height: h, startChar: 0, endChar: 0 });
      this.y = top + h + (b.insetBottom ?? 0);
      this.prevMarginBottom = b.marginBottom;
      if (b.fullPage) this.newPage();
      return;
    }

    // ---- keep headings with the following paragraph ---------------------------
    if (b.keepWithNext && this.y > 0) {
      const need = gap + inset + b.height + (b.insetBottom ?? 0) + this.leadHeight(i + 1);
      if (this.y + need > pageHeight && need <= pageHeight) this.newPage();
    }

    // ---- text blocks, split at line boundaries --------------------------------
    const lines = b.lines;
    let s = 0;
    while (s < lines.length) {
      const g = s > 0 ? 0 : (this.y === 0 ? 0 : gap) + inset;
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
      this.addSlice({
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
    this.y += b.insetBottom ?? 0;
    this.prevMarginBottom = b.marginBottom;
  }

  /**
   * A float sits level with the top of the next block (which was laid out beside it), on a
   * new page if it doesn't fit. The column's `y` doesn't move.
   */
  private placeFloat(i: number, b: MeasuredBlock): void {
    // (the first block beside it is the next in the flow: not a caption, nor another float)
    let n = i + 1;
    while (this.blocks[n] && (this.blocks[n].floatTop !== undefined || (this.blocks[n].float && !this.blocks[n].clear))) n++;
    const next = this.blocks[n];
    const h = Math.min(b.floatHeight ?? b.height, this.pageHeight);
    const beside = next && !next.clear && !next.float;
    const marginTop = beside ? next.marginTop : b.marginTop;
    const inset = (beside ? next.insetTop : b.insetTop) ?? 0;
    let gap = this.y === 0 ? 0 : Math.max(this.prevMarginBottom, marginTop);
    if (this.y > 0 && this.y + gap + inset + h > this.pageHeight) {
      this.newPage();
      gap = 0;
    }
    const top = (this.y === 0 ? 0 : this.y + gap) + inset;
    this.addSlice({ block: i, y: top, offsetY: 0, height: Math.min(b.height, this.pageHeight), startChar: 0, endChar: 0 });
    this.floatTop = top;
    // (a float on the other side may still be beside the text: the lower one ends the floats)
    if (top + h >= this.floatBottom) {
      this.floatBottom = top + h;
      this.floatMarginBottom = b.marginBottom;
    }
  }

  /** A floated picture's caption, under the picture (whole; cut at the page bottom). */
  private placeCaption(i: number, b: MeasuredBlock, offset: number): void {
    const lines = b.lines ?? [];
    const top = this.floatTop + offset;
    const height = Math.max(0, Math.min(b.height, this.pageHeight - top));
    this.addSlice({ block: i, y: top, offsetY: 0, height, startChar: lines[0]?.start ?? 0, endChar: lines[lines.length - 1]?.end ?? 0 });
    this.floatBottom = Math.max(this.floatBottom, top + height);
  }

  /**
   * A table cell. The first cell of a row places the whole row (rows aren't split; a row
   * taller than the page is cut), the others go beside it. A row that moves to a new page
   * brings the table's repeating header rows with it.
   */
  private placeCell(i: number, b: MeasuredBlock, row: MeasuredRow): void {
    const slice = (block: number, y: number, height: number, repeated = false): PageSlice => ({
      block,
      y,
      offsetY: 0,
      height,
      startChar: 0,
      endChar: this.blocks[block].chars ?? 0,
      repeated: repeated || undefined,
    });
    if (this.header && this.header.table !== row.table) this.header = null;
    const h = Math.min(b.height, this.pageHeight);
    if (row.start) {
      if (b.pageBreakBefore && this.y > 0) this.newPage();
      const gap = this.y === 0 ? 0 : Math.max(this.prevMarginBottom, b.marginTop);
      if (this.y > 0 && this.y + gap + h > this.pageHeight) {
        this.newPage();
        // continue the table under its header (unless this row is part of the header)
        if (this.header && !row.repeat && this.header.height + h <= this.pageHeight) {
          const top = this.y;
          for (const c of this.header.cells) this.addSlice(slice(c, top, Math.min(this.blocks[c].height, this.pageHeight), true));
          this.y = top + this.header.height;
        }
      }
      this.rowTop = (this.y === 0 ? 0 : this.y + (this.y > 0 && this.slices.length && !this.slices[this.slices.length - 1].repeated ? gap : 0)) + (b.insetTop ?? 0);
      this.y = this.rowTop + h;
      if (row.repeat) {
        if (!this.header) this.header = { table: row.table, cells: [], height: 0 };
        this.header.height += h;
      }
    }
    this.addSlice(slice(i, this.rowTop, h));
    if (row.repeat && this.header) this.header.cells.push(i);
    // (the table's last cell ends a box around it)
    if (b.insetBottom) this.y = Math.max(this.y, this.rowTop + h + b.insetBottom);
    this.prevMarginBottom = b.marginBottom;
  }
}

function makePage(index: number, slices: PageSlice[]): Page {
  // repeated table headers are not part of the page's own range
  const own = slices.filter((s) => !s.repeated);
  const first = own[0] ?? slices[0];
  const last = own[own.length - 1] ?? slices[slices.length - 1];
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
