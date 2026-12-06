/**
 * ReaderEngine against real Skia (CanvasKit) layout: page CFIs, time-sliced vs sync
 * layout, `layoutUntil`, the content cache and stale layouts after an options change.
 *
 * CanvasKit has no built-in fonts, so a system serif is registered; the suite is skipped
 * where none of the candidate fonts exist.
 *
 * @jest-environment ./node_modules/react-native-skia/jestEnv.js
 */

import { strToU8, unzipSync, zipSync } from 'fflate';
import * as fs from 'fs';

import { chapterXhtml, makeEpub } from '../../core/__fixtures__/makeEpub';
import { Book } from '../../core/book';
import { lightTheme } from '../../layout/theme';
import type { Metric } from '../../perf';
import { memoryContentStore, type ContentStore } from '../contentStore';
import type { EngineOptions, ReaderEngine as Engine } from '../engine';

jest.mock('react-native', () => ({
  View: () => null,
  PixelRatio: { get: () => 1 },
  Platform: { OS: 'web', select: (o: Record<string, unknown>) => o.default },
}));
// babel-preset-expo rewrites `import { PixelRatio } from 'react-native'` to this path under jest
jest.mock(
  'react-native-web/dist/exports/PixelRatio',
  () => ({ __esModule: true, default: { get: () => 1 } }),
  {
    virtual: true,
  }
);
require('react-native-skia/jestSetup.js');

const FONTS = [
  '/System/Library/Fonts/Supplemental/Georgia.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
];
const fontPath = FONTS.find((f) => fs.existsSync(f));

// required after the Skia mock is installed
const { Skia } = require('react-native-skia') as typeof import('react-native-skia');
const { ReaderEngine } = require('../engine') as typeof import('../engine');

function fontProvider() {
  const tf = Skia.Typeface.MakeFromData(
    Skia.Data.fromBytes(new Uint8Array(fs.readFileSync(fontPath!)))
  )!;
  const provider = Skia.TypefaceFontProvider.Make();
  for (const family of ['serif', 'sans-serif', 'monospace']) provider.registerFont(tf, family);
  return provider;
}

const LOREM =
  'It was a bright cold day in April, and the clocks were striking thirteen. The hallway smelt of boiled cabbage and old rag mats, ' +
  'and at one end of it a coloured poster, too large for indoor display, had been tacked to the wall.';

async function longBook(): Promise<Book> {
  const files = unzipSync(makeEpub({ version: '3.0', withNav: true }));
  const paragraphs = Array.from({ length: 60 }, (_, i) =>
    i === 37
      ? `<p id="target">Target paragraph. ${LOREM}</p>`
      : `<p>${i + 1}. ${LOREM} <em>${LOREM}</em></p>`
  ).join('\n');
  files['OEBPS/Text/ch1.xhtml'] = strToU8(chapterXhtml('One', `<h1>Chapter One</h1>${paragraphs}`));
  return Book.open(zipSync(files));
}

(fontPath ? describe : describe.skip)('ReaderEngine (real Skia layout)', () => {
  let book: Book;
  let provider: ReturnType<typeof fontProvider>;
  const engines: Engine[] = [];

  beforeAll(async () => {
    book = await longBook();
    provider = fontProvider();
  });
  afterAll(() => engines.forEach((e) => e.dispose()));

  const make = (over: Partial<EngineOptions> = {}, store: ContentStore = memoryContentStore()) => {
    const e = new ReaderEngine(book, {
      theme: lightTheme,
      width: 320,
      height: 480,
      fontProvider: provider,
      ...over,
      experiments: { layoutMode: 'sync', ...over.experiments },
    });
    e.store = store;
    engines.push(e);
    return e;
  };

  const pageCfis = async (e: Engine, index = 0) => {
    const layout = await e.layout(index);
    return Array.from({ length: layout.pageCount }, (_, p) => layout.cfiForPage(p));
  };

  it('paginates a chapter and resolves every page CFI back to its page', async () => {
    const e = make();
    const layout = await e.layout(0);
    expect(layout.complete).toBe(true);
    expect(layout.pageCount).toBeGreaterThan(5);
    for (let p = 0; p < layout.pageCount; p++) {
      const loc = e.location(0, p)!;
      expect(loc.totalPagesInSection).toBe(layout.pageCount);
      expect(await e.resolve(loc.cfi)).toMatchObject({ section: 0, page: p });
    }
    expect(e.location(0, layout.pageCount - 1)!.atEnd).toBe(false); // more chapters follow
  });

  it('resolves fragment hrefs to the page holding the anchor', async () => {
    const e = make();
    const target = await e.resolve('OEBPS/Text/ch1.xhtml#target');
    expect(target!.section).toBe(0);
    expect(target!.page).toBeGreaterThan(0);
    const layout = (await e.layout(0))!;
    expect(target!.page).toBe(layout.pageForPosition(layout.content.anchors.get('target')!));
  });

  it('time-sliced layout produces the same pages as sync layout', async () => {
    const sync = await pageCfis(make());
    const sliced = make({ experiments: { layoutMode: 'sliced', sliceMs: 0.1 } });
    expect(await pageCfis(sliced)).toEqual(sync);
  });

  it('layoutUntil resolves once the page is final, before the chapter completes', async () => {
    const sync = await pageCfis(make());
    const e = make({ experiments: { layoutMode: 'sliced', sliceMs: 0.1 } });
    const early = await e.layoutUntil(0, { page: 1 });
    expect(early.pages.length).toBeGreaterThan(1);
    expect(early.complete).toBe(false);
    expect(early.cfiForPage(1)).toBe(sync[1]);
    await early.whenComplete;
    expect(early.pageCount).toBe(sync.length);
  });

  it('reuses cached content in a new engine, and keys it by paragraph spacing', async () => {
    const store = memoryContentStore();
    const first = make({ experiments: { contentCache: 'disk' } }, store);
    const expected = await pageCfis(first);
    await first.flushContentCache();

    const metrics: Metric[] = [];
    const second = make(
      { experiments: { contentCache: 'disk' }, onMetric: (m) => metrics.push(m) },
      store
    );
    expect(await pageCfis(second)).toEqual(expected);
    expect(metrics.find((m) => m.name === 'blocks')?.detail?.cached).toBe(1);

    const spaced: Metric[] = [];
    const third = make(
      {
        theme: { ...lightTheme, paragraphSpacing: lightTheme.paragraphSpacing + 0.5 },
        experiments: { contentCache: 'disk' },
        onMetric: (m) => spaced.push(m),
      },
      store
    );
    await third.layout(0);
    expect(spaced.find((m) => m.name === 'blocks')?.detail?.cached).toBeUndefined();
  });

  it('rejects layouts made stale by an options change and lays out again', async () => {
    const e = make();
    const before = e.layout(0);
    const opts: EngineOptions = {
      theme: lightTheme,
      width: 280,
      height: 480,
      fontProvider: provider,
      experiments: { layoutMode: 'sync' },
    };
    expect(e.setOptions(opts)).toBe(true);
    await expect(before).rejects.toThrow('stale layout');
    const after = await e.layout(0);
    expect(after.complete).toBe(true);
    expect(after.pageCount).toBeGreaterThan((await pageCfis(make())).length - 1);
  });
});
