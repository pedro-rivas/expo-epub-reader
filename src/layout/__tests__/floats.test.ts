/**
 * Floated pictures with real Skia (CanvasKit) layout: the text after a float wraps beside
 * it, pages and the scrolled strip place it level with that text, and taps and selection
 * keep to the text.
 *
 * @jest-environment ./internal/jest/skia-env.js
 */

import { strToU8, unzipSync, zipSync, zlibSync } from 'fflate';
import * as fs from 'fs';

import { blockText, type TextBlock } from '../../content/htmlToBlocks';
import { chapterXhtml, makeEpub } from '../../core/__fixtures__/makeEpub';
import { Book } from '../../core/book';
import { memoryContentStore } from '../../react/contentStore';
import type { EngineOptions } from '../../react/engine';
import { lightTheme } from '../theme';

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

function fontProvider() {
  const tf = Skia.Typeface.MakeFromData(Skia.Data.fromBytes(new Uint8Array(fs.readFileSync(FONT!))))!;
  const provider = Skia.TypefaceFontProvider.Make();
  for (const family of ['serif', 'sans-serif', 'monospace']) provider.registerFont(tf, family);
  return provider;
}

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

const TEXT =
  'It was a bright cold day in April, and the clocks were striking thirteen. The hallway smelt of boiled cabbage and old rag mats, ' +
  'and at one end of it a coloured poster, too large for indoor display, had been tacked to the wall. It depicted simply an enormous face, ' +
  'more than a metre wide: the face of a man of about forty-five, with a heavy black moustache and ruggedly handsome features.';

async function book(body: string): Promise<Book> {
  const files = unzipSync(makeEpub({ version: '3.0', withNav: true }));
  files['OEBPS/Images/pic.png'] = png(100, 150);
  files['OEBPS/Text/ch1.xhtml'] = strToU8(chapterXhtml('One', body));
  return Book.open(zipSync(files));
}

(FONT ? describe : describe.skip)('floated pictures', () => {
  const provider = FONT ? fontProvider() : undefined;
  const engines: InstanceType<typeof ReaderEngine>[] = [];
  afterAll(() => engines.forEach((e) => e.dispose()));

  async function lay(body: string, opts: Partial<EngineOptions> = {}) {
    const e = new ReaderEngine(await book(body), {
      theme: lightTheme,
      width: 400,
      height: 700,
      fontProvider: provider,
      experiments: { layoutMode: 'sync' },
      ...opts,
    });
    e.store = memoryContentStore();
    engines.push(e);
    return { e, layout: await e.layout(0) };
  }
  const em = lightTheme.fontSize;
  const left = lightTheme.margins.left;

  it('centres an ordinary picture between the margins around it', async () => {
    const column = 400 - left - lightTheme.margins.right;
    for (const width of [100, 2000]) {
      const { layout } = await lay(`<p>Before.</p><figure style="margin: 1em 2.5em"><img src="../Images/pic.png" alt="" width="${width}"/></figure><p>After.</p>`);
      const pic = layout.blocks[1];
      expect(pic.image).toBeTruthy();
      const at = pic.x + (pic.width - pic.imageWidth!) / 2;
      expect(at).toBeGreaterThanOrEqual(2.5 * em - 0.01);
      expect(at + pic.imageWidth! / 2).toBeCloseTo(column / 2, 1);
    }
  });

  it('wraps the text after a left float beside it, then uses the full width', async () => {
    const { e, layout } = await lay(`<div style="float: left; width: 6em"><img src="../Images/pic.png" alt="A picture"/></div><p>${TEXT}</p><p>After.</p>`);
    const [pic, para] = layout.blocks;
    expect(pic.float).toBe('left');
    expect(pic.width).toBeCloseTo(6 * em, 3);
    expect(pic.height).toBeCloseTo(9 * em, 3); // the picture's aspect ratio
    // the text is the book's text (the spacers are only in the paragraph)
    expect(blockText(para.block as TextBlock)).toBe(TEXT);
    const spans = para.lineSpans!;
    const beside = spans.filter((s) => s.top < pic.height);
    expect(beside.length).toBeGreaterThan(3);
    for (const s of beside) expect(s.left).toBeGreaterThanOrEqual(pic.width);
    const below = spans.filter((s) => s.top >= pic.height + 1);
    expect(below.length).toBeGreaterThan(0);
    for (const s of below) expect(s.left).toBeLessThan(1);
    // lines still cover the whole text, in order
    expect(para.lines[0].start).toBe(0);
    expect(para.lines[para.lines.length - 1].end).toBe(TEXT.length);
    for (let i = 1; i < para.lines.length; i++) expect(para.lines[i].start).toBe(para.lines[i - 1].end);

    // on the page: the picture is level with the paragraph, which doesn't move down
    const slices = layout.pages[0].slices;
    const picSlice = slices.find((s) => s.block === 0)!;
    const paraSlice = slices.find((s) => s.block === 1)!;
    expect(picSlice.y).toBeCloseTo(paraSlice.y, 3);

    // a tap on the picture is the picture; beside it, the text
    const y = lightTheme.margins.top + paraSlice.y + 5;
    expect(layout.hitTest(0, left + 10, y)?.block).toBe(0);
    const hit = layout.hitTest(0, left + pic.width + 30, y)!;
    expect(hit.block).toBe(1);
    expect(hit.charIndex).toBeLessThan(20);

    // selecting the first lines doesn't cover the picture
    const rects = layout.rangeRectsOnPage(0, { block: 1, index: 0 }, { block: 1, index: para.lines[2].end });
    expect(rects.length).toBeGreaterThan(0);
    for (const r of rects) expect(r.x).toBeGreaterThanOrEqual(left + pic.width - 0.5);

    // the scrolled strip places it the same way
    const flow = layout.flow;
    expect(flow.tops[0]).toBeCloseTo(flow.tops[1], 3);
    expect(e).toBeDefined();
  });

  it('wraps beside a right float, keeping lines clear of it', async () => {
    const { layout } = await lay(`<p>Before.</p><img src="../Images/pic.png" style="float: right; width: 5em" alt=""/><p>${TEXT}</p>`);
    const pic = layout.blocks[1];
    const para = layout.blocks[2];
    expect(pic.float).toBe('right');
    const column = 400 - lightTheme.margins.left - lightTheme.margins.right;
    expect(pic.x + pic.width).toBeCloseTo(column, 3);
    const beside = para.lineSpans!.filter((s) => s.top < pic.height);
    expect(beside.length).toBeGreaterThan(2);
    for (const s of beside) expect(s.right).toBeLessThanOrEqual(pic.x + 0.5);
    expect(blockText(para.block as TextBlock)).toBe(TEXT);
  });

  it('starts a picture after a float below it, and keeps a float too wide for text beside it in the flow', async () => {
    const { layout } = await lay(
      `<div style="float: left; width: 6em"><img src="../Images/pic.png" alt=""/></div><p>Short.</p><img src="../Images/pic.png" alt=""/>` +
        `<div style="float: left; width: 90%"><img src="../Images/pic.png" alt=""/></div><p>Under it.</p>`,
    );
    const [float, short, pic, wide] = layout.blocks;
    expect(pic.clear).toBe(true);
    const slices = layout.pages.flatMap((p) => p.slices);
    const at = (b: number) => slices.find((s) => s.block === b)!;
    expect(at(2).y).toBeGreaterThanOrEqual(at(0).y + float.height);
    expect(short.lineSpans![0].left).toBeGreaterThanOrEqual(float.width);
    // too wide: an ordinary picture, with the text under it
    expect(wide.float).toBeUndefined();
  });

  it('floats a picture with its caption under it, the text wrapping beside both', async () => {
    const { layout } = await lay(
      `<div style="float: right; width: 8em; text-align: center"><img src="../Images/pic.png" alt=""/><span>Curiouser and curiouser, a caption on two lines</span></div><p>${TEXT}</p>`,
    );
    const [pic, caption, para] = layout.blocks;
    expect(pic.float).toBe('right');
    expect(caption.floatPart).toBeDefined();
    expect(blockText(caption.block as TextBlock)).toContain('Curiouser');
    // under the picture, at its width
    expect(caption.x).toBeGreaterThanOrEqual(pic.x - 0.5);
    expect(caption.x + caption.width).toBeLessThanOrEqual(pic.x + pic.width + 0.5);
    expect(caption.lines.length).toBeGreaterThan(1);
    expect(caption.floatPart!.top).toBeGreaterThanOrEqual(pic.height);
    expect(pic.floatHeight).toBeCloseTo(caption.floatPart!.top + caption.height, 3);
    // the paragraph wraps beside the picture and its caption
    const beside = para.lineSpans!.filter((l) => l.right <= pic.x + 0.5);
    expect(beside.length).toBeGreaterThan(0);
    expect(beside[beside.length - 1].bottom).toBeGreaterThan(pic.height);
    // on the page: the caption under the picture, the paragraph level with the picture
    const slices = layout.pages[0].slices;
    const at = (b: number) => slices.find((sl) => sl.block === b)!;
    expect(at(1).y).toBeCloseTo(at(0).y + caption.floatPart!.top, 3);
    expect(at(2).y).toBeCloseTo(at(0).y, 3);
    // a tap on the caption is the caption; beside it, the paragraph
    const y = lightTheme.margins.top + at(1).y + caption.lines[0].bottom / 2;
    expect(layout.hitTest(0, left + caption.x + caption.width / 2, y)!.block).toBe(1);
    expect(layout.hitTest(0, left + 20, y)!.block).toBe(2);
    // the scrolled strip: the caption under the picture, and found in its range
    const flow = layout.flow;
    expect(flow.tops[1]).toBeCloseTo(flow.tops[0] + caption.floatPart!.top, 3);
    expect(flow.tops[2]).toBeCloseTo(flow.tops[0], 3);
  });

  it('wraps text between a left and a right float, then beside the taller one', async () => {
    const { layout } = await lay(
      `<div style="float: left; width: 6em"><img src="../Images/pic.png" alt=""/></div><img src="../Images/pic.png" style="float: right; width: 4em" alt=""/><p>${TEXT} ${TEXT}</p>`,
    );
    const [leftPic, rightPic, para] = layout.blocks;
    expect(leftPic.float).toBe('left');
    expect(rightPic.float).toBe('right');
    expect(rightPic.clear).toBeUndefined(); // beside the left one, not below it
    expect(rightPic.height).toBeLessThan(leftPic.height);
    const spans = para.lineSpans!;
    const both = spans.filter((l) => l.top < rightPic.height - 1);
    const leftOnly = spans.filter((l) => l.top >= rightPic.height + 1 && l.top < leftPic.height - 1);
    const below = spans.filter((l) => l.top >= leftPic.height + 1);
    expect(both.length).toBeGreaterThan(1);
    expect(leftOnly.length).toBeGreaterThan(0);
    expect(below.length).toBeGreaterThan(0);
    for (const l of both) {
      expect(l.left).toBeGreaterThanOrEqual(leftPic.width);
      expect(l.right).toBeLessThanOrEqual(rightPic.x + 0.5);
    }
    // beside the left one only: the lines reach past where the right one was
    expect(Math.max(...leftOnly.map((l) => l.right))).toBeGreaterThan(rightPic.x + 1);
    for (const l of leftOnly) expect(l.left).toBeGreaterThanOrEqual(leftPic.width);
    for (const l of below) expect(l.left).toBeLessThan(1);
    expect(blockText(para.block as TextBlock)).toBe(`${TEXT} ${TEXT}`);
    // both level with the paragraph, on the page and in the scrolled strip
    const slices = layout.pages[0].slices;
    const at = (b: number) => slices.find((sl) => sl.block === b)!;
    expect(at(0).y).toBeCloseTo(at(2).y, 3);
    expect(at(1).y).toBeCloseTo(at(2).y, 3);
    expect(layout.flow.tops[1]).toBeCloseTo(layout.flow.tops[2], 3);
  });

  it('starts a float below one on the same side, or when two would leave no room for text', async () => {
    const { layout } = await lay(
      `<img src="../Images/pic.png" style="float: left; width: 6em" alt=""/><p>Short.</p><img src="../Images/pic.png" style="float: left; width: 6em" alt=""/><p>${TEXT}</p>` +
        `<p style="clear: both">.</p>` +
        `<img src="../Images/pic.png" style="float: left; width: 40%" alt=""/><img src="../Images/pic.png" style="float: right; width: 40%" alt=""/><p>${TEXT}</p>`,
    );
    const floats = layout.blocks.filter((b) => b.float);
    expect(floats[1].clear).toBe(true); // a second left float: below the first
    expect(floats[3].clear).toBe(true); // 40% + 40% leaves under 8em between them
  });

  it('starts a paragraph with CSS clear below the floats, and keeps a float beside one on the side it does not clear', async () => {
    const { layout } = await lay(
      `<img src="../Images/pic.png" style="float: left; width: 6em" alt=""/><p>Beside.</p><p style="clear: both">Below.</p>` +
        `<img src="../Images/pic.png" style="float: left; width: 6em" alt=""/><img src="../Images/pic.png" style="float: right; width: 4em; clear: right" alt=""/><p>${TEXT}</p>`,
    );
    const below = layout.blocks.find((b) => b.block.kind === 'text' && blockText(b.block as TextBlock) === 'Below.')!;
    expect(below.clear).toBe(true);
    expect(below.lineSpans![0].left).toBeLessThan(1);
    const floats = layout.blocks.filter((b) => b.float);
    expect(floats[2].clear).toBeUndefined(); // clear: right, with only a left float active
  });

  it('sets a drop cap large at the left, with the first lines beside it, keeping the text', async () => {
    const { layout } = await lay(`<p><span style="float: left; font-size: 3.5em">I</span>t was ${TEXT}</p><p>Short.</p><p><span style="float: left; font-size: 4em">W</span>e.</p>`);
    const [para, , short] = layout.blocks;
    expect(blockText(para.block as TextBlock)).toBe(`It was ${TEXT}`);
    const cap = para.dropCap!;
    expect(cap).toBeDefined();
    const capWidth = cap.paragraph.getMaxIntrinsicWidth();
    expect(cap.paragraph.getHeight()).toBeGreaterThan(3 * em);
    // two or three lines beside it start after it; the next ones at the left edge
    const spans = para.lineSpans!;
    const beside = spans.filter((s) => s.left > capWidth);
    expect(beside.length).toBeGreaterThanOrEqual(2);
    expect(beside.length).toBeLessThanOrEqual(3);
    expect(spans.slice(0, beside.length)).toEqual(beside);
    expect(spans[beside.length].left).toBeLessThan(1);
    // the cap's letter is level with the first line's capitals: its top is near the block's top
    const first = para.paragraph!.getLineMetrics()[0];
    const capLine = cap.paragraph.getLineMetrics()[0];
    const capTop = cap.y + capLine.baseline - 0.7 * 3.5 * em;
    expect(Math.abs(capTop - (first.baseline - 0.7 * em))).toBeLessThan(1);
    // a tap on the big letter is at the start of the paragraph
    const slice = layout.pages[0].slices.find((s) => s.block === 0)!;
    const hit = layout.hitTest(0, left + capWidth / 2, lightTheme.margins.top + slice.y + first.baseline - 5)!;
    expect(hit.block).toBe(0);
    expect(hit.charIndex).toBeLessThanOrEqual(1);
    // a one-line paragraph is as tall as its drop cap
    expect(short.height).toBeGreaterThanOrEqual(short.dropCap!.y + short.dropCap!.paragraph.getHeight() - 0.5);
  });

  it('moves a float that does not fit to the next page, with the text beside it', async () => {
    const filler = Array.from({ length: 8 }, () => `<p>${TEXT}</p>`).join('');
    const { layout } = await lay(`${filler}<div style="float: left; width: 10em"><img src="../Images/pic.png" alt=""/></div><p>${TEXT}</p>`);
    const floatIndex = layout.blocks.findIndex((b) => b.float);
    const page = layout.pages.findIndex((p) => p.slices.some((s) => s.block === floatIndex));
    const slice = layout.pages[page].slices.find((s) => s.block === floatIndex)!;
    const text = layout.pages[page].slices.find((s) => s.block === floatIndex + 1)!;
    expect(text).toBeDefined();
    expect(slice.y).toBeCloseTo(text.y, 3);
    expect(slice.y + layout.blocks[floatIndex].height).toBeLessThanOrEqual(700 - lightTheme.margins.top - lightTheme.margins.bottom + 0.5);
  });
});
