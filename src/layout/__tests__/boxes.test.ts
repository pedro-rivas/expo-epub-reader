/**
 * Boxes (CSS borders and backgrounds) with real Skia (CanvasKit) layout: the text inside is
 * inset by the box's border and padding, pages leave room for them, and the box is drawn
 * behind its blocks, open where a page break cuts it.
 *
 * @jest-environment ./internal/jest/skia-env.js
 */

import { strToU8, unzipSync, zipSync, zlibSync } from 'fflate';
import * as fs from 'fs';

import { chapterXhtml, makeEpub } from '../../core/__fixtures__/makeEpub';
import { Book } from '../../core/book';
import { memoryContentStore } from '../../react/contentStore';
import type { EngineOptions } from '../../react/engine';
import { darkTheme, lightTheme } from '../theme';

jest.mock('react-native', () => ({
  View: () => null,
  PixelRatio: { get: () => 1 },
  Platform: { OS: 'web', select: (o: Record<string, unknown>) => o.default },
}));
jest.mock('react-native-web/dist/exports/PixelRatio', () => ({ __esModule: true, default: { get: () => 1 } }), { virtual: true });
require('react-native-skia/jestSetup.js');

const { Skia } = require('react-native-skia') as typeof import('react-native-skia');
const { ReaderEngine } = require('../../react/engine') as typeof import('../../react/engine');

const FONT = ['/System/Library/Fonts/Supplemental/Georgia.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'].find((f) =>
  fs.existsSync(f),
);

const TEXT =
  'It was a bright cold day in April, and the clocks were striking thirteen. The hallway smelt of boiled cabbage and old rag mats, ' +
  'and at one end of it a coloured poster, too large for indoor display, had been tacked to the wall.';

/** A solid-colour PNG of the given size (CanvasKit can't encode one under Node). */
function png(width: number, height: number): Uint8Array {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (bytes: Uint8Array) => {
    let c = 0xffffffff;
    for (const b of bytes) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const chunk = (type: string, data: Uint8Array) => {
    const body = new Uint8Array([...strToU8(type), ...data]);
    return [...u32(data.length), ...body, ...u32(crc(body))];
  };
  const rows = new Uint8Array(height * (1 + width * 3));
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rows.set([200, 136, 68], y * (1 + width * 3) + 1 + x * 3);
  const ihdr = new Uint8Array([...u32(width), ...u32(height), 8, 2, 0, 0, 0]);
  return new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', ihdr), ...chunk('IDAT', zlibSync(rows)), ...chunk('IEND', new Uint8Array())]);
}

type Call = { op: 'rect' | 'rrect' | 'line'; args: number[]; color: number[] };

/** A canvas that records box drawing (rects and lines) and passes everything on. */
function recordingCanvas(width: number, height: number) {
  const canvas = Skia.PictureRecorder().beginRecording(Skia.XYWHRect(0, 0, width, height));
  const calls: Call[] = [];
  const color = (paint: { getColor(): Float32Array }) => Array.from(paint.getColor()).map((v) => Math.round(v * 100) / 100);
  const proxy = new Proxy(canvas, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      type R = { x: number; y: number; width: number; height: number };
      if (prop === 'drawRect') {
        return (r: R, p: never) => {
          calls.push({ op: 'rect', args: [r.x, r.y, r.width, r.height], color: color(p) });
          return value.call(target, r, p);
        };
      }
      if (prop === 'drawRRect') {
        return (r: { rect: R }, p: never) => {
          calls.push({ op: 'rrect', args: [r.rect.x, r.rect.y, r.rect.width, r.rect.height], color: color(p) });
          return value.call(target, r, p);
        };
      }
      if (prop === 'drawLine') {
        return (x0: number, y0: number, x1: number, y1: number, p: never) => {
          calls.push({ op: 'line', args: [x0, y0, x1, y1], color: color(p) });
          return value.call(target, x0, y0, x1, y1, p);
        };
      }
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  return { canvas: proxy, calls };
}

(FONT ? describe : describe.skip)('boxes', () => {
  const tf = FONT ? Skia.Typeface.MakeFromData(Skia.Data.fromBytes(new Uint8Array(fs.readFileSync(FONT))))! : null;
  const provider = Skia.TypefaceFontProvider.Make();
  if (tf) for (const family of ['serif', 'sans-serif', 'monospace']) provider.registerFont(tf, family);
  const engines: InstanceType<typeof ReaderEngine>[] = [];
  afterAll(() => engines.forEach((e) => e.dispose()));

  async function lay(body: string, opts: Partial<EngineOptions> = {}) {
    const files = unzipSync(makeEpub({ version: '3.0', withNav: true }));
    files['OEBPS/Images/pic.png'] = png(100, 100);
    files['OEBPS/Text/ch1.xhtml'] = strToU8(chapterXhtml('One', body));
    const e = new ReaderEngine(await Book.open(zipSync(files)), {
      theme: lightTheme,
      width: 400,
      height: 600,
      fontProvider: provider,
      experiments: { layoutMode: 'sync' },
      ...opts,
    });
    e.store = memoryContentStore();
    engines.push(e);
    return e.layout(0);
  }
  const em = lightTheme.fontSize;
  const { margins } = lightTheme;
  const contentWidth = 400 - margins.left - margins.right;
  /** CSS px are 1/16 em (the theme's font size). */
  const px = (n: number) => (n * em) / 16;

  it('insets the text, leaves room for the box and draws it behind the text', async () => {
    const layout = await lay(
      `<p style="margin: 0">Before.</p><div style="border: 2px solid #800000; padding: 1em; margin: 1em 0; background: #fff8e0"><p style="margin: 0">${TEXT}</p></div><p style="margin: 0">After.</p>`,
    );
    const [, inside, after] = layout.blocks;
    const b = px(2);
    expect(inside.x).toBeCloseTo(b + em, 3);
    for (const s of inside.lineSpans!) expect(s.right).toBeLessThanOrEqual(contentWidth - 2 * (b + em) + 0.5);
    const slices = layout.pages[0].slices;
    const [s0, s1, s2] = slices;
    // between the paragraphs: the box's margin, border and padding, the text, then padding, border and margin
    expect(s1.y).toBeCloseTo(s0.y + s0.height + em + b + em, 3);
    expect(s2.y).toBeCloseTo(s1.y + s1.height + em + b + em, 3);
    expect(after.x).toBe(0);

    const { canvas, calls } = recordingCanvas(400, 600);
    layout.paintPage(canvas as never, 0);
    const top = margins.top + s1.y - em - b;
    const bottom = margins.top + s1.y + s1.height + em + b;
    // the background (the book's colour on a light theme), then four borders inside its edges
    const bg = calls.find((c) => c.op === 'rect')!;
    expect(bg.args).toEqual([margins.left, top, contentWidth, bottom - top].map((n) => expect.closeTo(n, 3)));
    expect(bg.color).toEqual([1, 0.97, 0.88, 1]);
    const lines = calls.filter((c) => c.op === 'line');
    expect(lines).toHaveLength(4);
    expect(lines[0].args).toEqual([margins.left, top + b / 2, margins.left + contentWidth, top + b / 2].map((n) => expect.closeTo(n, 3)));
    expect(lines[0].color).toEqual([0.5, 0, 0, 1]);
    expect(lines[2].args[1]).toBeCloseTo(bottom - b / 2, 3);
  });

  it('keeps a picture floated in a box inside it, level with the text', async () => {
    const layout = await lay(
      `<p style="margin: 0">Before.</p><div style="border: 2px solid black; padding: 1em"><div style="float: left; width: 4em"><img src="../Images/pic.png" alt=""/></div><p style="margin: 0">${TEXT}</p></div>`,
    );
    const [before, pic, text] = layout.pages[0].slices;
    expect(layout.blocks[pic.block].float).toBe('left');
    expect(pic.y).toBeCloseTo(text.y, 3);
    // the box's top edge is below the paragraph before it, its border and padding above the text
    const { canvas, calls } = recordingCanvas(400, 600);
    layout.paintPage(canvas as never, 0);
    const top = calls.find((c) => c.op === 'line')!;
    const b = px(2);
    expect(top.args[1]).toBeCloseTo(margins.top + text.y - em - b / 2, 3);
    expect(top.args[1]).toBeGreaterThan(margins.top + before.y + before.height);
    // the picture is inside the box's border and padding
    expect(layout.blocks[pic.block].x).toBeCloseTo(b + em, 3);
  });

  it('draws a box cut by a page break open at the break', async () => {
    const paras = Array.from({ length: 8 }, () => `<p>${TEXT}</p>`).join('');
    const layout = await lay(`<div style="border: 1px solid black">${paras}</div>`);
    expect(layout.pageCount).toBeGreaterThan(1);
    const sides = (page: number) => {
      const { canvas, calls } = recordingCanvas(400, 600);
      layout.paintPage(canvas as never, page);
      return calls.filter((c) => c.op === 'line').map((c) => (c.args[0] === c.args[2] ? (c.args[0] < 200 ? 'left' : 'right') : 'across'));
    };
    // first page: top, left, right (no bottom); then left and right; the last page: left, bottom, right
    const first = sides(0);
    expect(first.filter((s) => s === 'across')).toHaveLength(1);
    expect(first.filter((s) => s !== 'across')).toHaveLength(2);
    const last = sides(layout.pageCount - 1);
    expect(last.filter((s) => s === 'across')).toHaveLength(1);
    for (let p = 1; p < layout.pageCount - 1; p++) expect(sides(p).filter((s) => s === 'across')).toHaveLength(0);
    // the first page's side lines reach the bottom of the page's content area
    const { canvas, calls } = recordingCanvas(400, 600);
    layout.paintPage(canvas as never, 0);
    const left = calls.find((c) => c.op === 'line' && c.args[0] === c.args[2])!;
    expect(Math.max(left.args[1], left.args[3])).toBeCloseTo(600 - margins.bottom, 3);
  });

  it('draws boxes in the scrolled strip, and a wash of the text colour in a dark theme', async () => {
    const layout = await lay(`<p>Before.</p><div style="background: #fff8e0; border-radius: 6px"><p>${TEXT}</p></div>`, { theme: darkTheme });
    const flow = layout.flow;
    const { canvas, calls } = recordingCanvas(400, 600);
    layout.paintRange(canvas as never, 0, 600);
    const box = calls.find((c) => c.op === 'rrect')!;
    expect(box).toBeDefined();
    expect(box.args[1]).toBeCloseTo(margins.top + flow.tops[1] - (layout.blocks[1].block.insetTop ?? 0) * em, 3);
    const text = Skia.Color(darkTheme.textColor);
    expect(box.color).toEqual([...Array.from(text.slice(0, 3)).map((v) => Math.round(v * 100) / 100), 0.1]);
    // a tile below the box draws nothing of it
    const below = recordingCanvas(400, 600);
    layout.paintRange(below.canvas as never, flow.height + 100, flow.height + 700);
    expect(below.calls).toHaveLength(0);
  });
});
