import { blocksInRange, flowLayout } from '../flow';
import { paginate, pageForPosition, type MeasuredBlock, Paginator } from '../paginator';

/** A text block of `n` lines, each `lh` px tall and 10 chars wide. */
const text = (n: number, lh = 20, extra: Partial<MeasuredBlock> = {}): MeasuredBlock => ({
  kind: 'text',
  height: n * lh,
  marginTop: 0,
  marginBottom: 0,
  lines: Array.from({ length: n }, (_, i) => ({ top: i * lh, bottom: (i + 1) * lh, start: i * 10, end: (i + 1) * 10 })),
  ...extra,
});

describe('paginate', () => {
  it('puts short content on one page', () => {
    const pages = paginate([text(3), text(2)], 200);
    expect(pages).toHaveLength(1);
    expect(pages[0].slices.map((s) => [s.block, s.y, s.height])).toEqual([
      [0, 0, 60],
      [1, 60, 40],
    ]);
  });

  it('splits a long paragraph across pages at line boundaries', () => {
    const pages = paginate([text(12)], 100); // 5 lines per page
    expect(pages).toHaveLength(3);
    expect(pages[0].slices[0]).toMatchObject({ offsetY: 0, height: 100, startChar: 0, endChar: 50 });
    expect(pages[1].slices[0]).toMatchObject({ offsetY: 100, startChar: 50 });
    // widow control: last page gets at least 2 lines
    expect(pages[2].slices[0].endChar).toBe(120);
    expect(pages[2].slices[0].height).toBeGreaterThanOrEqual(40);
    // every char is covered exactly once
    const covered = pages.flatMap((p) => p.slices.map((s) => [s.startChar, s.endChar]));
    for (let i = 1; i < covered.length; i++) expect(covered[i][0]).toBe(covered[i - 1][1]);
  });

  it('applies collapsed margins between blocks but not at page top', () => {
    const pages = paginate([text(1, 20, { marginTop: 30, marginBottom: 10 }), text(1, 20, { marginTop: 5 })], 200);
    expect(pages[0].slices[0].y).toBe(0);
    expect(pages[0].slices[1].y).toBe(30); // max(10, 5) gap after a 20px line
  });

  it('adds the space of boxes around blocks without collapsing it, also at the top of a page', () => {
    // a box around blocks 1-2: 15px above block 1, 12px below block 2
    const pages = paginate([text(2, 20, { marginBottom: 10 }), text(2, 20, { marginTop: 8, insetTop: 15 }), text(1, 20, { insetBottom: 12, marginBottom: 6 }), text(1, 20, { marginTop: 4 })], 1000);
    expect(pages[0].slices.map((s) => s.y)).toEqual([0, 40 + 10 + 15, 105, 105 + 20 + 12 + 6]);
    // a box starting a page keeps its space above; a paragraph split across pages only at its start
    const split = paginate([text(4), text(6, 20, { insetTop: 15, insetBottom: 5 }), text(1)], 100);
    expect(split[1].slices[0]).toMatchObject({ block: 1, y: 15, startChar: 0 });
    expect(split[2].slices[0]).toMatchObject({ block: 1, y: 0 });
    const end = split[2].slices[0];
    expect(split[2].slices[1].y).toBe(end.y + end.height + 5);
  });

  it('keeps a heading with the next paragraph', () => {
    const pages = paginate([text(4), text(1, 20, { keepWithNext: true, marginTop: 0 }), text(5)], 110);
    // heading would sit on the last line of page 1 with no room for body lines → moved
    expect(pages[0].slices.map((s) => s.block)).toEqual([0]);
    expect(pages[1].slices[0].block).toBe(1);
  });

  it('keeps a heading with a following image that needs a new page', () => {
    const pages = paginate(
      [text(2), text(1, 20, { keepWithNext: true }), { kind: 'image', height: 70, marginTop: 0, marginBottom: 0 }],
      100,
    );
    expect(pages[0].slices.map((s) => s.block)).toEqual([0]);
    expect(pages[1].slices.map((s) => s.block)).toEqual([1, 2]);
  });

  it('avoids orphans', () => {
    const pages = paginate([text(4), text(6)], 100);
    // only 1 line of block 1 would fit on page 1 → move it to page 2
    expect(pages[0].slices.map((s) => s.block)).toEqual([0]);
  });

  it('gives full-page images their own page', () => {
    const pages = paginate(
      [text(1), { kind: 'image', height: 500, marginTop: 0, marginBottom: 0, fullPage: true }, text(1)],
      300,
    );
    expect(pages).toHaveLength(3);
    expect(pages[1].slices[0]).toMatchObject({ block: 1, height: 300 });
  });

  it('moves an image that does not fit to the next page', () => {
    const pages = paginate([text(4), { kind: 'image', height: 50, marginTop: 0, marginBottom: 0 }], 100);
    expect(pages).toHaveLength(2);
    expect(pages[1].slices[0].block).toBe(1);
  });

  it('fills two columns per page for spreads', () => {
    const one = paginate([text(12), text(3)], 100); // 5 lines per column
    const two = paginate([text(12), text(3)], 100, { columns: 2 });
    expect(two).toHaveLength(Math.ceil(one.length / 2));
    // the first page holds the first two single-column pages, side by side
    expect(two[0].slices.map((s) => [s.block, s.column ?? 0, s.y, s.startChar])).toEqual([
      ...one[0].slices.map((s) => [s.block, 0, s.y, s.startChar]),
      ...one[1].slices.map((s) => [s.block, 1, s.y, s.startChar]),
    ]);
    expect(two[0].start).toEqual(one[0].start);
    expect(two[0].end).toEqual(one[1].end);
    expect(two.map((p) => p.index)).toEqual(two.map((_, i) => i));
    // the same text, in the same order
    const flat = (pages: typeof one) => pages.flatMap((p) => p.slices.map((s) => [s.block, s.startChar, s.endChar]));
    expect(flat(two)).toEqual(flat(one));
  });

  it('starts a page break in the next column, and ends a spread with its left page', () => {
    const pages = paginate([text(2), text(2, 20, { pageBreakBefore: true }), text(2, 20, { pageBreakBefore: true })], 100, { columns: 2 });
    expect(pages.map((p) => p.slices.map((s) => [s.block, s.column ?? 0]))).toEqual([
      [
        [0, 0],
        [1, 1],
      ],
      [[2, 0]],
    ]);
  });

  it('incremental pagination gives the same spreads', () => {
    const blocks = [text(7), text(1, 20, { keepWithNext: true }), text(9), text(4, 20, { pageBreakBefore: true }), text(11)];
    const p = new Paginator(100, { columns: 2 });
    for (const b of blocks) p.push([b]);
    expect(p.finish()).toEqual(paginate(blocks, 100, { columns: 2 }));
  });

  it('honours page-break-before', () => {
    const pages = paginate([text(1), text(1, 20, { pageBreakBefore: true })], 500);
    expect(pages).toHaveLength(2);
  });

  it('finds the page for a position', () => {
    const pages = paginate([text(12)], 100);
    expect(pageForPosition(pages, { block: 0, index: 0 })).toBe(0);
    expect(pageForPosition(pages, { block: 0, index: 55 })).toBe(1);
    expect(pageForPosition(pages, { block: 0, index: 119 })).toBe(pages.length - 1);
  });

  it('returns one empty page for an empty chapter', () => {
    expect(paginate([], 100)).toHaveLength(1);
  });
});

describe('floats', () => {
  const float = (h: number, extra: Partial<MeasuredBlock> = {}): MeasuredBlock => ({ kind: 'image', height: h, marginTop: 5, marginBottom: 8, float: true, ...extra });

  it('places a float level with the next block without moving it down, and clears a picture below it', () => {
    const blocks = [text(2, 20, { marginBottom: 10 }), float(100), text(2, 20, { marginTop: 4 }), { kind: 'image' as const, height: 50, marginTop: 6, marginBottom: 0, clear: true }];
    const [page] = paginate(blocks, 500);
    expect(page.slices.map((s) => [s.block, s.y])).toEqual([
      [0, 0],
      [1, 50], // level with the paragraph after it (40 + its collapsed gap of 10)
      [2, 50],
      [3, 158], // below the float (50 + 100), after the float's bottom margin
    ]);
  });

  it('places a caption under its float, and moves both to a new page when they do not fit', () => {
    const caption = (h: number, top: number): MeasuredBlock => ({ ...text(h / 20), floatTop: top });
    const group = [float(100, { floatHeight: 150 }), caption(40, 110), text(3)];
    const [page] = paginate([text(2), ...group], 500);
    expect(page.slices.map((s) => [s.block, s.y, s.height])).toEqual([
      [0, 0, 40],
      [1, 40, 100], // the picture alone
      [2, 150, 40], // its caption, under it
      [3, 40, 60], // the text beside both, level with the picture
    ]);
    // 140 of 200 used: picture and caption (150) go to the next page together
    const pages = paginate([text(7), ...group], 200);
    expect(pages[1].slices.map((s) => [s.block, s.y])).toEqual([
      [1, 0],
      [2, 110],
      [3, 0],
    ]);
    const f = flowLayout([text(2), ...group]);
    expect(f.tops).toEqual([0, 40, 150, 40]);
    expect(f.height).toBe(190);
    // the caption is found in its range, though it comes before the paragraph in order
    expect(blocksInRange(f, [text(2), ...group], 160, 170)).toEqual([2]);
    expect(blocksInRange(f, [text(2), ...group], 50, 60)).toEqual([1, 3]);
  });

  it('places a left and a right float side by side, ending the floats at the lower one', () => {
    const blocks = [text(1, 20, { marginBottom: 10 }), float(100), float(60), text(2, 20, { marginTop: 4 }), { kind: 'image' as const, height: 30, marginTop: 0, marginBottom: 0, clear: true }];
    const [page] = paginate(blocks, 500);
    expect(page.slices.map((s) => [s.block, s.y])).toEqual([
      [0, 0],
      [1, 30], // both level with the paragraph after them
      [2, 30],
      [3, 30],
      [4, 138], // below the taller one (30 + 100) and its margin
    ]);
    expect(flowLayout(blocks).tops).toEqual([0, 30, 30, 30, 138]);
  });

  it('starts a float that comes while another is beside the text below that one', () => {
    const blocks = [float(100), text(1), float(50, { clear: true }), text(1)];
    const [page] = paginate(blocks, 500);
    expect(page.slices.map((s) => [s.block, s.y])).toEqual([
      [0, 0],
      [1, 0],
      [2, 108], // below the first float and its bottom margin
      [3, 108],
    ]);
    expect(flowLayout(blocks).tops).toEqual([0, 0, 108, 108]);
  });

  it('moves a float that does not fit to a new page, with the text after it', () => {
    const pages = paginate([text(8), float(100), text(2)], 200);
    expect(pages).toHaveLength(2);
    expect(pages[1].slices.map((s) => [s.block, s.y])).toEqual([
      [1, 0],
      [2, 0],
    ]);
  });

  it('places floats the same way in the scrolled flow', () => {
    const blocks = [text(2, 20, { marginBottom: 10 }), float(100), text(2, 20, { marginTop: 4 }), { kind: 'image' as const, height: 50, marginTop: 6, marginBottom: 0, clear: true }];
    const f = flowLayout(blocks);
    expect(f.tops).toEqual([0, 50, 50, 158]);
    expect(f.floats).toEqual([1]);
    // a float taller than what follows still ends the strip
    expect(flowLayout([float(100), text(1)]).height).toBe(100);
  });
});

describe('Paginator (incremental)', () => {
  // small deterministic PRNG so failures are reproducible
  const rng = (seed: number) => () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };

  const randomBlocks = (r: () => number, n: number): MeasuredBlock[] =>
    Array.from({ length: n }, () => {
      const kind = r();
      if (kind < 0.1) {
        const h = 40 + r() * 700;
        return { kind: 'image' as const, height: h, marginTop: 8, marginBottom: 8, fullPage: r() < 0.2 };
      }
      if (kind < 0.13) return { kind: 'rule' as const, height: 18, marginTop: 10, marginBottom: 10 };
      const lineH = 16 + Math.floor(r() * 12);
      const count = 1 + Math.floor(r() * 30);
      const lines = Array.from({ length: count }, (_, i) => ({ top: i * lineH, bottom: (i + 1) * lineH, start: i * 40, end: (i + 1) * 40 }));
      return {
        kind: 'text' as const,
        height: count * lineH,
        marginTop: r() * 12,
        marginBottom: r() * 12,
        lines,
        keepWithNext: r() < 0.15,
        pageBreakBefore: r() < 0.03,
      };
    });

  it('gives the same pages as paginate() for any batch split', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const r = rng(seed);
      const blocks = randomBlocks(r, 5 + Math.floor(r() * 80));
      const pageHeight = 300 + Math.floor(r() * 500);
      const expected = paginate(blocks, pageHeight);
      const p = new Paginator(pageHeight);
      let i = 0;
      while (i < blocks.length) {
        const n = 1 + Math.floor(r() * 6);
        p.push(blocks.slice(i, i + n));
        i += n;
        // pages already listed never change
        for (let k = 0; k < p.pages.length; k++) expect(p.pages[k]).toEqual(expected[k]);
      }
      expect(p.finish()).toEqual(expected);
    }
  });

  it('keeps the last block back for keep-with-next look-ahead', () => {
    const heading: MeasuredBlock = { kind: 'text', height: 20, marginTop: 0, marginBottom: 0, keepWithNext: true, lines: [{ top: 0, bottom: 20, start: 0, end: 5 }] };
    const p = new Paginator(100);
    p.push([heading]);
    expect(p.pages).toHaveLength(0);
    expect(p.finish()).toHaveLength(1);
    expect(() => p.push([heading])).toThrow();
  });

  describe('table rows', () => {
    /** A row of `n` cells, `h` px tall; the first cell starts the row. */
    const row = (n: number, h: number, extra: { repeat?: boolean; table?: number } = {}): MeasuredBlock[] =>
      Array.from({ length: n }, (_, i) => ({
        kind: 'cell' as const,
        height: h,
        marginTop: 0,
        marginBottom: 0,
        chars: 5,
        row: { table: extra.table ?? 0, start: i === 0, repeat: !!extra.repeat },
      }));

    it('places the cells of a row side by side and keeps rows whole', () => {
      const blocks = [text(2), ...row(3, 35), ...row(3, 35), text(1)];
      const pages = paginate(blocks, 100);
      // page 1: text (40) + row (35); the second row (35) doesn't fit
      expect(pages[0].slices.map((s) => [s.block, s.y, s.height])).toEqual([
        [0, 0, 40],
        [1, 40, 35],
        [2, 40, 35],
        [3, 40, 35],
      ]);
      expect(pages[1].slices.map((s) => [s.block, s.y])).toEqual([
        [4, 0],
        [5, 0],
        [6, 0],
        [7, 35],
      ]);
      // a cell slice ends at its last character
      expect(pages[0].end).toEqual({ block: 3, index: 5 });
    });

    it('repeats header rows at the top of each page the table continues on', () => {
      const blocks = [...row(2, 30, { repeat: true }), ...row(2, 40), ...row(2, 40), ...row(2, 40)];
      const pages = paginate(blocks, 120); // header + two rows fit; the third moves on
      expect(pages).toHaveLength(2);
      // page 2: the header again (marked), then the third body row under it
      expect(pages[1].slices.map((s) => [s.block, s.y, !!s.repeated])).toEqual([
        [0, 0, true],
        [1, 0, true],
        [6, 30, false],
        [7, 30, false],
      ]);
      // the page's own range starts after the repeated header
      expect(pages[1].start).toEqual({ block: 6, index: 0 });
      expect(pageForPosition(pages, { block: 1, index: 2 })).toBe(0);
      expect(pageForPosition(pages, { block: 7, index: 0 })).toBe(1);
    });

    it('stops repeating a header after its table ends', () => {
      const blocks = [...row(1, 30, { repeat: true }), ...row(1, 60), text(4)];
      const pages = paginate(blocks, 100);
      expect(pages[1].slices.some((s) => s.repeated)).toBe(false);
    });
  });
});
