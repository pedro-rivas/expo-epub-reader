import { blocksInRange, flowLayout, positionAtY, tileCount, yForPosition } from '../flow';
import type { MeasuredBlock } from '../paginator';

const text = (n: number, lh = 20, extra: Partial<MeasuredBlock> = {}): MeasuredBlock => ({
  kind: 'text',
  height: n * lh,
  marginTop: 0,
  marginBottom: 0,
  lines: Array.from({ length: n }, (_, i) => ({ top: i * lh, bottom: (i + 1) * lh, start: i * 10, end: (i + 1) * 10 })),
  ...extra,
});
const image = (h: number): MeasuredBlock => ({ kind: 'image', height: h, marginTop: 10, marginBottom: 10, fullPage: true });

describe('flowLayout', () => {
  it('stacks blocks with collapsed margins and no page breaks', () => {
    const blocks = [text(2, 20, { marginBottom: 10 }), text(1, 20, { marginTop: 4, pageBreakBefore: true }), image(300)];
    const f = flowLayout(blocks);
    expect(f.tops).toEqual([0, 50, 80]);
    expect(f.height).toBe(380);
  });
});

describe('flowLayout with boxes', () => {
  it('adds box space above and below blocks without collapsing it', () => {
    const f = flowLayout([text(1, 20, { insetTop: 10 }), text(1, 20, { marginBottom: 6, insetBottom: 5 }), text(1, 20, { marginTop: 4 })]);
    expect(f.tops).toEqual([10, 30, 30 + 20 + 5 + 6]);
    expect(f.height).toBe(81);
  });
});

describe('positionAtY / yForPosition', () => {
  const blocks = [text(3), text(2, 20, { marginTop: 15 }), image(100), text(2)];
  const flow = flowLayout(blocks);

  it('returns the first line starting at or below y', () => {
    expect(positionAtY(flow, blocks, 0)).toEqual({ block: 0, index: 0 });
    expect(positionAtY(flow, blocks, 5)).toEqual({ block: 0, index: 10 }); // line 0 is cut off → line 1
    expect(positionAtY(flow, blocks, 20)).toEqual({ block: 0, index: 10 });
    expect(positionAtY(flow, blocks, 61)).toEqual({ block: 1, index: 0 }); // in the gap → next block
    expect(positionAtY(flow, blocks, flow.tops[2])).toEqual({ block: 2, index: 0 });
  });

  it('anchors past the end to the last line', () => {
    expect(positionAtY(flow, blocks, flow.height + 100)).toEqual({ block: 3, index: 10 });
  });

  it('round-trips line tops exactly', () => {
    blocks.forEach((b, bi) => {
      const lines = b.lines ?? [{ top: 0, bottom: b.height, start: 0, end: 0 }];
      for (const line of lines) {
        const pos = { block: bi, index: line.start };
        const y = yForPosition(flow, blocks, pos);
        expect(positionAtY(flow, blocks, y)).toEqual(pos);
      }
    });
  });

  it('maps a mid-line character to the top of its line', () => {
    expect(yForPosition(flow, blocks, { block: 0, index: 15 })).toBe(20);
    expect(yForPosition(flow, blocks, { block: 1, index: 12 })).toBe(flow.tops[1] + 20);
  });
});

describe('tiles', () => {
  it('covers the strip without gaps', () => {
    const blocks = [text(30), image(500), text(10)];
    const flow = flowLayout(blocks);
    const h = 233;
    const n = tileCount(flow.height, h);
    expect(n * h).toBeGreaterThanOrEqual(flow.height);
    expect((n - 1) * h).toBeLessThan(flow.height);
    const seen = new Set<number>();
    for (let k = 0; k < n; k++) for (const b of blocksInRange(flow, blocks, k * h, (k + 1) * h)) seen.add(b);
    expect([...seen].sort()).toEqual([0, 1, 2]);
  });

  it('includes a block straddling a tile edge in both tiles', () => {
    const blocks = [text(10)]; // 0..200
    const flow = flowLayout(blocks);
    expect(blocksInRange(flow, blocks, 0, 150)).toEqual([0]);
    expect(blocksInRange(flow, blocks, 150, 300)).toEqual([0]);
    expect(blocksInRange(flow, blocks, 200, 300)).toEqual([]);
  });

  it('puts the cells of a table row at the same top and finds them all by position', () => {
    const cell = (start: boolean, h: number): MeasuredBlock => ({ kind: 'cell', height: h, marginTop: 0, marginBottom: 0, row: { table: 0, start, repeat: false } });
    const blocks = [text(2), cell(true, 30), cell(false, 30), cell(false, 30), cell(true, 25), cell(false, 25), text(1)];
    const f = flowLayout(blocks);
    expect(f.tops).toEqual([0, 40, 40, 40, 70, 70, 95]);
    expect(f.height).toBe(115);
    // a point inside the first row reaches every cell of it
    expect(blocksInRange(f, blocks, 50, 51)).toEqual([1, 2, 3]);
    expect(blocksInRange(f, blocks, 72, 100)).toEqual([4, 5, 6]);
  });
});
