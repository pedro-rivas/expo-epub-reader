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
});
