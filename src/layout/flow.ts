/**
 * Continuous (scrolled) arrangement of measured blocks: one tall strip per chapter.
 * Pure — the counterpart of `paginate()` for scroll mode. Offsets are relative to the
 * top of the chapter's content area (theme margins are added by ChapterLayout).
 */
import type { MeasuredBlock, PagePosition } from './paginator';

export interface Flow {
  /** Top of each block in the strip. */
  tops: number[];
  /** Total strip height. */
  height: number;
  /** Floated blocks and their captions (they reach below the blocks after them). */
  floats?: number[];
  /**
   * Tops in block order for searching (floats and captions take the top of their group, so
   * the list stays sorted); absent when there are no floats.
   */
  keys?: number[];
}

/** Stack blocks with the same collapsed-margin rule as the paginator. */
export function flowLayout(blocks: MeasuredBlock[]): Flow {
  const tops: number[] = [];
  const keys: number[] = [];
  const floats: number[] = [];
  let groupTop = 0;
  let y = 0;
  let placed = false;
  let prevMarginBottom = 0;
  let rowTop = 0;
  let floatBottom = 0;
  let floatMarginBottom = 0;
  blocks.forEach((b, i) => {
    if (b.row && !b.row.start) {
      // a table cell beside the first cell of its row
      tops.push(rowTop);
      keys.push(rowTop);
      if (b.insetBottom) y = Math.max(y, rowTop + b.height + b.insetBottom);
      prevMarginBottom = b.marginBottom;
      return;
    }
    if (b.floatTop !== undefined) {
      // a floated picture's caption, under it
      tops.push(groupTop + b.floatTop);
      keys.push(groupTop);
      floats.push(i);
      floatBottom = Math.max(floatBottom, groupTop + b.floatTop + b.height);
      return;
    }
    if (b.clear && floatBottom > y) {
      y = floatBottom;
      prevMarginBottom = floatMarginBottom;
      placed = true;
    }
    if (b.float && !b.fullPage) {
      // level with the next block's top; the blocks after it don't move down
      let n = i + 1;
      while (blocks[n] && (blocks[n].floatTop !== undefined || (blocks[n].float && !blocks[n].clear))) n++;
      const next = blocks[n];
      const beside = next && !next.clear && !next.float;
      const marginTop = beside ? next.marginTop : b.marginTop;
      const top = (placed ? y + Math.max(prevMarginBottom, marginTop) : 0) + ((beside ? next.insetTop : b.insetTop) ?? 0);
      tops.push(top);
      keys.push(top);
      floats.push(i);
      groupTop = top;
      if (top + (b.floatHeight ?? b.height) >= floatBottom) {
        floatBottom = top + (b.floatHeight ?? b.height);
        floatMarginBottom = b.marginBottom;
      }
      return;
    }
    const gap = placed ? Math.max(prevMarginBottom, b.marginTop) : 0;
    const top = y + gap + (b.insetTop ?? 0);
    tops.push(top);
    keys.push(top);
    rowTop = top;
    y = top + b.height + (b.insetBottom ?? 0);
    prevMarginBottom = b.marginBottom;
    placed = true;
  });
  const flow: Flow = { tops, height: Math.max(y, floatBottom) };
  if (floats.length) {
    flow.floats = floats;
    flow.keys = keys;
  }
  return flow;
}

/** Index of the last block whose top is <= y (binary search). */
function blockAtY(flow: Flow, y: number): number {
  const tops = flow.keys ?? flow.tops;
  let lo = 0;
  let hi = tops.length - 1;
  if (hi < 0) return -1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (tops[mid] <= y) lo = mid;
    else hi = mid - 1;
  }
  // table cells of a row (and a float with what follows it) share their top: start from the first
  while (lo > 0 && tops[lo - 1] === tops[lo]) lo--;
  return lo;
}

const EPS = 0.5;

/**
 * The first line that starts at or below `y` (a line cut off at the top of the viewport
 * is skipped, so the anchor is the first fully visible line).
 */
export function positionAtY(flow: Flow, blocks: MeasuredBlock[], y: number): PagePosition {
  if (!blocks.length) return { block: 0, index: 0 };
  if (y <= 0) return { block: 0, index: 0 };
  let b = Math.max(0, blockAtY(flow, y));
  for (; b < blocks.length; b++) {
    const block = blocks[b];
    const top = flow.tops[b];
    if (block.floatTop !== undefined) continue; // a caption is no reading anchor
    if (block.lines && block.lines.length) {
      for (const line of block.lines) {
        if (top + line.top >= y - EPS) return { block: b, index: line.start };
      }
    } else if (top >= y - EPS) {
      return { block: b, index: 0 };
    }
  }
  // past the last line: anchor to the last line of the chapter
  const last = blocks.length - 1;
  const lines = blocks[last].lines;
  return { block: last, index: lines && lines.length ? lines[lines.length - 1].start : 0 };
}

/** Top of the line containing `pos` (or of the block, for atomic blocks). */
export function yForPosition(flow: Flow, blocks: MeasuredBlock[], pos: PagePosition): number {
  const b = Math.min(Math.max(0, pos.block), blocks.length - 1);
  if (b < 0) return 0;
  const top = flow.tops[b];
  const lines = blocks[b].lines;
  if (!lines || !lines.length) return top;
  let line = lines[0];
  for (const l of lines) {
    if (l.start <= pos.index) line = l;
    else break;
  }
  return top + line.top;
}

/** Number of fixed-height tiles needed to cover `height`. */
export function tileCount(height: number, tileHeight: number): number {
  return Math.max(1, Math.ceil(height / Math.max(1, tileHeight)));
}

/** Blocks whose box intersects [y0, y1). */
export function blocksInRange(flow: Flow, blocks: MeasuredBlock[], y0: number, y1: number): number[] {
  const out: number[] = [];
  let b = Math.max(0, blockAtY(flow, y0));
  const floats = flow.floats ? new Set(flow.floats) : null;
  for (; b < blocks.length; b++) {
    if (floats?.has(b)) continue; // (below)
    const top = flow.tops[b];
    if (top >= y1) break;
    if (top + blocks[b].height > y0) out.push(b);
  }
  // a float that starts above reaches down beside the blocks after it
  for (const f of flow.floats ?? []) {
    const top = flow.tops[f];
    if (top < y1 && top + blocks[f].height > y0 && !out.includes(f)) out.push(f);
  }
  return out.length > 1 && flow.floats ? out.sort((a, c) => a - c) : out;
}
