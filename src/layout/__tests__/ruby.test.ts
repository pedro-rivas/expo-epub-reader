/**
 * Ruby (furigana) with real Skia (CanvasKit): readings are drawn over their base (beside it
 * in vertical text) in the leading the chapter's lines get for them, and a base never
 * breaks across lines.
 *
 * @jest-environment ./internal/jest/skia-env.js
 */

import { strToU8, unzipSync, zipSync } from 'fflate';
import * as fs from 'fs';

import { type TextBlock } from '../../content/htmlToBlocks';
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

/** A font with CJK (macOS / Linux); the suite is skipped elsewhere. */
const FONT = ['/System/Library/Fonts/Supplemental/Arial Unicode.ttf', '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'].find((f) => fs.existsSync(f));

const RUBY = '<ruby>吾輩<rt>わがはい</rt></ruby>は<ruby>猫<rt>ねこ</rt></ruby>である。<ruby>名前<rt>なまえ</rt></ruby>はまだ<ruby>無<rt>な</rt></ruby>い。';
const PARA = `<p>${RUBY}どこで<ruby>生<rt>うま</rt></ruby>れたかとんと<ruby>見当<rt>けんとう</rt></ruby>がつかぬ。</p>`;

/** Records the text every paragraph builder gets while `fn` runs. */
function builtTexts(fn: () => void): string[] {
  const made: string[] = [];
  const builder = Skia.ParagraphBuilder as { Make: typeof Skia.ParagraphBuilder.Make };
  const orig = builder.Make;
  builder.Make = ((...a: Parameters<typeof orig>) => {
    const b = orig.apply(Skia.ParagraphBuilder, a);
    const add = b.addText.bind(b);
    b.addText = (t: string) => {
      made.push(t);
      return add(t);
    };
    return b;
  }) as typeof orig;
  try {
    fn();
  } finally {
    builder.Make = orig;
  }
  return made;
}

(FONT ? describe : describe.skip)('ruby', () => {
  const tf = FONT ? Skia.Typeface.MakeFromData(Skia.Data.fromBytes(new Uint8Array(fs.readFileSync(FONT))))! : null;
  const provider = Skia.TypefaceFontProvider.Make();
  if (tf) for (const family of ['serif', 'sans-serif', 'monospace']) provider.registerFont(tf, family);
  const engines: InstanceType<typeof ReaderEngine>[] = [];
  afterAll(() => engines.forEach((e) => e.dispose()));

  async function lay(body: string, opts: Partial<EngineOptions> = {}, html = '') {
    const files = unzipSync(makeEpub({ version: '3.0', withNav: true }));
    files['OEBPS/Text/ch1.xhtml'] = strToU8(chapterXhtml('One', body).replace('<html ', `<html ${html} `));
    const e = new ReaderEngine(await Book.open(zipSync(files)), {
      theme: { ...lightTheme, margins: { top: 0, bottom: 0, left: 0, right: 0 } },
      width: 200,
      height: 600,
      fontProvider: provider,
      experiments: { layoutMode: 'sync' },
      ...opts,
    });
    e.store = memoryContentStore();
    engines.push(e);
    return e.layout(0);
  }

  it('gives the lines room for ruby and draws each reading over its base', async () => {
    const plain = await lay(PARA.replace(/<rt>.*?<\/rt>/g, ''));
    const ruby = await lay(PARA);
    const lineHeight = (l: typeof ruby) => {
      const lines = l.blocks.find((b) => b.block.kind === 'text')!.lines;
      return lines[1].top - lines[0].top;
    };
    expect(lineHeight(ruby)).toBeCloseTo(lineHeight(plain) + 0.5 * lightTheme.fontSize, 0);
    const made = builtTexts(() => ruby.paintPage(Skia.PictureRecorder().beginRecording(Skia.XYWHRect(0, 0, 200, 600)), 0));
    for (const reading of ['わがはい', 'ねこ', 'なまえ', 'な', 'うま', 'けんとう']) expect(made).toContain(reading);
  });

  it('never breaks a base across lines', async () => {
    for (const width of [70, 90, 110, 130, 150, 170]) {
      const layout = await lay(PARA, { width });
      const lb = layout.blocks.find((b) => b.block.kind === 'text')!;
      for (const r of (lb.block as TextBlock).ruby!) {
        const tops = new Set(lb.paragraph!.getRectsForRange(lb.toPara!(r.start), lb.toPara!(r.end)).map((q) => Math.round(q.y)));
        expect([width, r.text, tops.size]).toEqual([width, r.text, 1]);
      }
    }
  });

  it('sets the readings upright beside the column in vertical text', async () => {
    const layout = await lay(`<p>${RUBY}</p>`, {}, 'style="writing-mode: vertical-rl"');
    expect(layout.turned).toBeDefined();
    const made = builtTexts(() => layout.paintPage(Skia.PictureRecorder().beginRecording(Skia.XYWHRect(0, 0, 200, 600)), 0));
    // each kana of the readings is laid out on its own, to be turned upright
    for (const ch of 'わがはいねこなまえ') expect(made).toContain(ch);
  });

  it('draws the upright characters of a vertical chapter\'s table cells', async () => {
    // they're invisible in the paragraph; each is drawn on its own, turned upright
    const layout = await lay(`<table><tr><td>吾輩は猫</td><td>名前</td></tr></table>`, {}, 'style="writing-mode: vertical-rl"');
    expect(layout.turned).toBeDefined();
    expect(layout.blocks.some((b) => b.cell)).toBe(true);
    const made = builtTexts(() => layout.paintPage(Skia.PictureRecorder().beginRecording(Skia.XYWHRect(0, 0, 200, 600)), 0));
    for (const ch of '吾輩猫名前') expect(made).toContain(ch);
  });
});
