/**
 * Chinese, Japanese and Korean line breaking with real Skia (CanvasKit) layout: the
 * typesetter's joiners keep lines from starting with closing marks or small kana, and
 * `word-break: keep-all` keeps Korean words whole, without changing the text.
 *
 * @jest-environment ./internal/jest/skia-env.js
 */

import { strToU8, unzipSync, zipSync } from 'fflate';
import * as fs from 'fs';

import { blockText, type TextBlock } from '../../content/htmlToBlocks';
import { chapterXhtml, makeEpub } from '../../core/__fixtures__/makeEpub';
import { Book } from '../../core/book';
import { memoryContentStore } from '../../react/contentStore';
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

/** A font with CJK and Hangul (macOS); the suite is skipped elsewhere. */
const FONT = ['/System/Library/Fonts/Supplemental/Arial Unicode.ttf', '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'].find((f) => fs.existsSync(f));

const JA = '「吾輩は猫である。」名前はまだ無い。どこで生れたかとんと見当がつかぬ。何でも薄暗いじめじめした所でニャーニャー泣いていた事だけは記憶している。';
const KO = '나는 고양이로소이다. 이름은 아직 없다. 어디서 태어났는지 도무지 짐작이 가지 않는다.';
const NO_START = '、。」』）ーャュョッァィゥェォ';

(FONT ? describe : describe.skip)('CJK line breaking', () => {
  const tf = FONT ? Skia.Typeface.MakeFromData(Skia.Data.fromBytes(new Uint8Array(fs.readFileSync(FONT))))! : null;
  const provider = Skia.TypefaceFontProvider.Make();
  if (tf) for (const family of ['serif', 'sans-serif', 'monospace']) provider.registerFont(tf, family);
  const engines: InstanceType<typeof ReaderEngine>[] = [];
  afterAll(() => engines.forEach((e) => e.dispose()));

  async function lines(body: string, width: number, textAlign: 'justify' | 'start' = 'justify') {
    const files = unzipSync(makeEpub({ version: '3.0', withNav: true }));
    files['OEBPS/Text/ch1.xhtml'] = strToU8(chapterXhtml('One', body));
    const e = new ReaderEngine(await Book.open(zipSync(files)), {
      theme: { ...lightTheme, textAlign, margins: { top: 0, bottom: 0, left: 0, right: 0 } },
      width,
      height: 2000,
      fontProvider: provider,
      experiments: { layoutMode: 'sync' },
    });
    e.store = memoryContentStore();
    engines.push(e);
    const block = (await e.layout(0)).blocks.find((b) => b.block.kind === 'text')!;
    const text = blockText(block.block as TextBlock);
    // left edge of each character (paragraph coordinates)
    const lefts = (start: number, end: number) =>
      Array.from({ length: end - start }, (_, i) => block.paragraph!.getRectsForRange(block.toPara!(start + i), block.toPara!(start + i + 1))[0]?.x ?? NaN);
    return { text, lines: block.lines.map((l) => text.slice(l.start, l.end)), spans: block.lineSpans!, raw: block.lines, lefts };
  }

  it('never starts a Japanese line with a closing mark, small kana or the long vowel mark', async () => {
    for (const width of [150, 160, 170, 183, 197, 210, 230]) {
      const { text, lines: ls } = await lines(`<p>${JA}</p>`, width);
      expect(text).toBe(JA); // the joiners are only in the paragraph
      expect(ls.join('')).toBe(JA);
      for (const l of ls.slice(1)) expect(NO_START).not.toContain(l[0]);
      for (const l of ls.slice(0, -1)) expect(l.trimEnd().endsWith('「')).toBe(false);
    }
    // justified: the joiners don't stop full lines from filling the column
    const { spans } = await lines(`<p>${JA}</p>`, 183);
    for (const sp of spans.slice(0, -1)) expect(sp.right - sp.left).toBeGreaterThan(183 - 1);
  });

  it('justifies Japanese and Chinese lines evenly between characters, keeping the line breaks', async () => {
    const ZH = '话说天下大势，分久必合，合久必分。周末七国分争，并入于秦。及秦灭之后，楚、汉分争，又并入于汉。';
    for (const text of [JA, ZH]) {
      for (const width of [150, 170, 197, 230]) {
        const justified = await lines(`<p>${text}</p>`, width);
        const ragged = await lines(`<p>${text}</p>`, width, 'start');
        expect(justified.lines).toEqual(ragged.lines); // the spacing changes no break
        for (const sp of justified.spans.slice(0, -1)) expect(sp.right - sp.left).toBeGreaterThan(width - 1);
        // evenly: every character of a full line advances by the same amount
        const line = justified.raw[1];
        const lefts = justified.lefts(line.start, line.end);
        const steps = lefts.slice(1).map((x, i) => x - lefts[i]);
        expect(Math.max(...steps) - Math.min(...steps)).toBeLessThan(0.5);
      }
    }
  });

  it('leaves Korean justified at its spaces', async () => {
    const { lines: ls, spans } = await lines(`<p style="word-break: keep-all">${KO}</p>`, 183);
    const spaced = ls.slice(0, -1).map((l, i) => [l.trim().includes(' '), spans[i].right - spans[i].left] as const);
    expect(spaced.filter(([inner]) => inner).length).toBeGreaterThan(1);
    // lines with a space inside stretch there; a line of one word has nowhere to stretch
    for (const [inner, width] of spaced) if (inner) expect(width).toBeGreaterThan(183 - 1);
    else expect(width).toBeLessThan(183 - 1);
  });

  it('keeps Korean words whole with word-break: keep-all', async () => {
    for (const width of [170, 183, 197]) {
      const { lines: plain } = await lines(`<p>${KO}</p>`, width);
      const { lines: kept } = await lines(`<p style="word-break: keep-all">${KO}</p>`, width);
      expect(kept.join('')).toBe(KO);
      // every line but the last ends at a space
      for (const l of kept.slice(0, -1)) expect(l.endsWith(' ')).toBe(true);
      if (width === 170) expect(plain.slice(0, -1).some((l) => !l.endsWith(' '))).toBe(true); // without it, words break
    }
  });
});
