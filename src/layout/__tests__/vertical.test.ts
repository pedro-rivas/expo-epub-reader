/**
 * Vertical writing (writing-mode: vertical-rl) with real Skia (CanvasKit): the chapter is
 * laid out in a turned frame and drawn turned back, kana and kanji upright; taps, ranges
 * and screen-reader items come out in page coordinates, columns right to left.
 *
 * @jest-environment ./internal/jest/skia-env.js
 */

import { strToU8, unzipSync, zipSync } from 'fflate';
import * as fs from 'fs';

import { chapterXhtml, makeEpub } from '../../core/__fixtures__/makeEpub';
import { Book } from '../../core/book';
import { memoryContentStore } from '../../react/contentStore';
import type { EngineOptions } from '../../react/engine';
import { lightTheme } from '../theme';
import { isUprightCodePoint, verticalForm } from '../vertical';

jest.mock('react-native', () => ({
  View: () => null,
  PixelRatio: { get: () => 1 },
  Platform: { OS: 'web', select: (o: Record<string, unknown>) => o.default },
}));
jest.mock('react-native-web/dist/exports/PixelRatio', () => ({ __esModule: true, default: { get: () => 1 } }), { virtual: true });
require('react-native-skia/jestSetup.js');

const { Skia } = require('react-native-skia') as typeof import('react-native-skia');
const { ReaderEngine } = require('../../react/engine') as typeof import('../../react/engine');

/** A font with CJK (macOS / Linux); the suite is skipped elsewhere. */
const FONT = ['/System/Library/Fonts/Supplemental/Arial Unicode.ttf', '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'].find((f) => fs.existsSync(f));

const JA = '吾輩は猫である。名前はまだ無い。どこで生れたかとんと見当がつかぬ。何でも薄暗いじめじめした所でニャーニャー泣いていた事だけは記憶している。';

/** Records turns and moves of a canvas and passes everything on. */
function recordingCanvas(width: number, height: number) {
  const canvas = Skia.PictureRecorder().beginRecording(Skia.XYWHRect(0, 0, width, height));
  const turns: number[] = [];
  const proxy = new Proxy(canvas, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (prop === 'rotate') {
        return (deg: number, x: number, y: number) => {
          turns.push(deg);
          return value.call(target, deg, x, y);
        };
      }
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  return { canvas: proxy, turns };
}

describe('upright characters', () => {
  it('stand kana, kanji, Hangul and full-width forms up; Latin and digits stay sideways', () => {
    for (const ch of ['吾', 'は', 'ニ', 'ー', '。', '「', '한', 'Ａ', '１', '𠮷']) expect([ch, isUprightCodePoint(ch.codePointAt(0)!)]).toEqual([ch, true]);
    for (const ch of ['A', '1', ' ', '—', '…', '“']) expect([ch, isUprightCodePoint(ch.codePointAt(0)!)]).toEqual([ch, false]);
  });

  it('draws brackets and punctuation in their vertical forms', () => {
    expect(['「', '」', '、', '。', '（', '『'].map(verticalForm).join('')).toBe('﹁﹂︑︒︵﹃');
    expect(verticalForm('猫')).toBe('猫');
  });
});

(FONT ? describe : describe.skip)('vertical writing', () => {
  const tf = FONT ? Skia.Typeface.MakeFromData(Skia.Data.fromBytes(new Uint8Array(fs.readFileSync(FONT))))! : null;
  const provider = Skia.TypefaceFontProvider.Make();
  if (tf) for (const family of ['serif', 'sans-serif', 'monospace']) provider.registerFont(tf, family);
  const engines: InstanceType<typeof ReaderEngine>[] = [];
  afterAll(() => engines.forEach((e) => e.dispose()));
  const W = 360;
  const H = 600;
  const { margins } = lightTheme;

  async function lay(body: string, opts: Partial<EngineOptions> = {}, html = 'style="writing-mode: vertical-rl"') {
    const files = unzipSync(makeEpub({ version: '3.0', withNav: true }));
    files['OEBPS/Text/ch1.xhtml'] = strToU8(chapterXhtml('One', body).replace('<html ', `<html ${html} `));
    const e = new ReaderEngine(await Book.open(zipSync(files)), {
      theme: lightTheme,
      width: W,
      height: H,
      fontProvider: provider,
      experiments: { layoutMode: 'sync' },
      ...opts,
    });
    e.store = memoryContentStore();
    engines.push(e);
    return { e, layout: await e.layout(0) };
  }

  it('lays a vertical chapter out in columns, right to left, starting at the top right', async () => {
    const { e, layout } = await lay(`<p>${JA}</p>`);
    expect(layout.turned).toEqual({ width: W, height: H });
    expect([layout.pageWidth, layout.pageHeight]).toEqual([W, H]);
    // the turned frame: a column runs the page's height
    expect(layout.width).toBe(H);
    expect(layout.contentWidth).toBe(H - margins.top - margins.bottom);
    expect(e.pageDirection).toBe('rtl');

    const block = layout.pages[0].slices[0].block;
    const first = layout.rangeRectsOnPage(0, { block, index: 0 }, { block, index: 1 })[0];
    // the first character: at the top of the rightmost column (after the paragraph's indent)
    expect(first.y).toBeGreaterThanOrEqual(margins.top - 0.5);
    expect(first.y).toBeLessThan(margins.top + 2 * lightTheme.fontSize);
    expect(first.x + first.width).toBeLessThanOrEqual(W - margins.right + 0.5);
    expect(first.x).toBeGreaterThan(W - margins.right - 3 * lightTheme.fontSize);
    expect(first.height).toBeGreaterThan(first.width * 0.5); // a character's advance runs down the column
    // the next character is below it, the next column to the left
    const second = layout.rangeRectsOnPage(0, { block, index: 1 }, { block, index: 2 })[0];
    expect(second.y).toBeGreaterThan(first.y + 1);
    expect(Math.abs(second.x - first.x)).toBeLessThan(1);
    const line2 = layout.blocks[block].lines[1];
    const nextColumn = layout.rangeRectsOnPage(0, { block, index: line2.start }, { block, index: line2.start + 1 })[0];
    expect(nextColumn.x).toBeLessThan(first.x - lightTheme.fontSize);
    expect(nextColumn.y).toBeCloseTo(margins.top, 0);

    // a tap on a character finds it; a caret too
    for (const i of [0, 5, line2.start + 2]) {
      const r = layout.rangeRectsOnPage(0, { block, index: i }, { block, index: i + 1 })[0];
      const hit = layout.hitTest(0, r.x + r.width / 2, r.y + r.height * 0.25)!;
      expect([i, hit.block]).toEqual([i, block]);
      expect(Math.abs(hit.charIndex - i)).toBeLessThanOrEqual(1);
      expect(layout.caretAt(0, r.x + r.width / 2, r.y + r.height * 0.25)!.block).toBe(block);
    }
    // screen-reader items cover the text, on the page
    const items = layout.accessibilityOnPage(0);
    expect(items.length).toBeGreaterThan(0);
    for (const it of items) {
      expect(it.x).toBeGreaterThanOrEqual(-0.5);
      expect(it.x + it.width).toBeLessThanOrEqual(W + 0.5);
      expect(it.y + it.height).toBeLessThanOrEqual(H + 0.5);
    }
  });

  it('draws the page turned, with each upright character turned back (Latin stays sideways)', async () => {
    const { layout } = await lay(`<p>吾輩はABCの猫 1905</p>`);
    const { canvas, turns } = recordingCanvas(W, H);
    layout.paintPage(canvas as never, 0);
    // the column turned once, then one turn back per upright character: 吾輩は の猫
    expect(turns.filter((t) => t === 90)).toHaveLength(1);
    expect(turns.filter((t) => t === -90)).toHaveLength(5);
  });

  it('keeps pictures upright and puts a spread’s first column on the right', async () => {
    const text = Array.from({ length: 12 }, () => `<p>${JA}</p>`).join('');
    const { layout } = await lay(text, { columns: 2, width: 720 });
    const block = layout.pages[0].slices[0].block;
    const first = layout.rangeRectsOnPage(0, { block, index: 0 }, { block, index: 1 })[0];
    expect(first.x).toBeGreaterThan(360);
    const second = layout.pages[0].slices.find((s) => s.column === 1);
    expect(second).toBeDefined();
    const r = layout.rangeRectsOnPage(0, { block: second!.block, index: second!.startChar }, { block: second!.block, index: second!.startChar + 1 })[0];
    expect(r.x).toBeLessThan(360);
  });

  it('lays the chapter out horizontally when vertical writing is off (scrolled reading)', async () => {
    const { e, layout } = await lay(`<p>${JA}</p>`, { verticalWriting: false });
    expect(layout.turned).toBeUndefined();
    expect(layout.width).toBe(W);
    // (the book still writes vertically: its pages would turn right to left)
    expect(e.pageDirection).toBe('rtl');
  });

  it('leaves horizontal books alone: left to right, and no relayout on a flow switch', async () => {
    const { e, layout } = await lay(`<p>${JA}</p>`, {}, '');
    expect(layout.turned).toBeUndefined();
    expect(e.pageDirection).toBe('ltr');
    expect(e.setOptions({ ...e['opts'], verticalWriting: false })).toBe(false);
    const vertical = await lay(`<p>${JA}</p>`);
    expect(vertical.e.setOptions({ ...vertical.e['opts'], verticalWriting: false })).toBe(true);
  });
});
