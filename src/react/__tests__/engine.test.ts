/**
 * ReaderEngine against real Skia (CanvasKit) layout: page CFIs, time-sliced vs sync
 * layout, `layoutUntil`, the content cache and stale layouts after an options change.
 *
 * CanvasKit has no built-in fonts, so a system serif is registered; the suite is skipped
 * where none of the candidate fonts exist.
 *
 * @jest-environment ./internal/jest/skia-env.js
 */

import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import * as fs from 'fs';
import * as path from 'path';

import { blockText, type TextBlock } from '../../content/htmlToBlocks';
import { cfiForRange, comparePositions } from '../../content/ranges';
import { chapterXhtml, makeEpub } from '../../core/__fixtures__/makeEpub';
import { Book } from '../../core/book';
import { EpubCFI } from '../../core/epubcfi';
import { lightTheme } from '../../layout/theme';
import type { Metric } from '../../perf';
import { memoryContentStore, type ContentStore } from '../contentStore';
import type { EngineOptions, ReaderEngine as Engine, SearchHit } from '../engine';
import { boundsOf } from '../viewTypes';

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
  files['OEBPS/Text/ch2.xhtml'] = strToU8(chapterXhtml('Two', '<p>Another <b>targét</b> paragraph, in chapter two.</p>'));
  return Book.open(zipSync(files));
}

/** A book that starts like many do: a title, a copyright page, a dedication… each one a tiny chapter. */
async function shortChapters(count: number): Promise<Book> {
  const files = unzipSync(makeEpub({ version: '3.0', withNav: true }));
  const n = Array.from({ length: count }, (_, i) => i);
  const opf = strFromU8(files['OEBPS/content.opf'])
    .replace('</manifest>', n.map((i) => `<item id="s${i}" href="Text/s${i}.xhtml" media-type="application/xhtml+xml"/>`).join('') + '</manifest>')
    .replace(/(<spine[^>]*>)[^]*<\/spine>/, (_, open) => `${open}${n.map((i) => `<itemref idref="s${i}"/>`).join('')}</spine>`);
  files['OEBPS/content.opf'] = strToU8(opf);
  for (const i of n) files[`OEBPS/Text/s${i}.xhtml`] = strToU8(chapterXhtml(`Short ${i}`, `<p>Short chapter ${i}.</p>`));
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

  it('reports where a page ends, so a saved position is found on its page at any font size', async () => {
    const e = make();
    const layout = await e.layout(0);
    const locs = Array.from({ length: layout.pageCount }, (_, p) => e.location(0, p)!);
    locs.forEach((loc, p) => {
      expect(EpubCFI.compare(loc.cfi, loc.endCfi)).toBe(-1);
      if (locs[p + 1]) expect(loc.endCfi).toBe(locs[p + 1].cfi);
    });
    // the last page ends just after the chapter's last character
    const end = locs[locs.length - 1].endCfi;
    const lastChar = { block: layout.content.blocks.length - 1, index: blockText(layout.content.blocks.at(-1) as TextBlock).length - 1 };
    expect(EpubCFI.compare(layout.cfiForPosition(lastChar), end)).toBe(-1);
    expect(await e.resolve(end)).toMatchObject({ section: 0, page: layout.pageCount - 1, pos: lastChar });

    // positions saved at one size fall on exactly one page at another, the one they resolve to
    const large = make({ theme: { ...lightTheme, fontFamilies: ['serif'], fontSize: 27 } });
    const pages = (await large.layout(0)).pageCount;
    const on = (cfi: string) =>
      Array.from({ length: pages }, (_, p) => p).filter((p) => {
        const loc = large.location(0, p)!;
        return EpubCFI.compare(cfi, loc.cfi) >= 0 && EpubCFI.compare(cfi, loc.endCfi) < 0;
      });
    for (const { cfi } of locs) expect(on(cfi)).toEqual([(await large.resolve(cfi))!.page]);
  });

  it('reports where the scrolled view ends', async () => {
    const e = make();
    const layout = await e.layout(0);
    const view = 400;
    const top = e.scrollLocation(0, 0, view)!;
    expect(EpubCFI.compare(top.cfi, top.endCfi)).toBe(-1);
    expect(top.endCfi).toBe(e.scrollLocation(0, view, view)!.cfi); // exclusive: the first line below
    const bottom = e.scrollLocation(0, layout.scrollHeight - view, view)!;
    expect(bottom.endCfi).toBe(e.location(0, layout.pageCount - 1)!.endCfi); // the end of the chapter
  });

  it('lays out two-page spreads: each half like a single page, the right one shifted', async () => {
    // a 400px page and an 800px spread have the same text width: the spread's halves are pages 2k and 2k+1
    const single = await make({ width: 400 }).layout(0);
    const spreadEngine = make({ width: 800, columns: 2 });
    const spread = await spreadEngine.layout(0);
    expect(spread.contentWidth).toBe(single.contentWidth);
    expect(spread.pageCount).toBe(Math.ceil(single.pageCount / 2));
    for (let k = 0; k < spread.pageCount; k++) {
      expect(spread.pages[k].start).toEqual(single.pages[2 * k].start);
      expect(spread.pages[k].end).toEqual(single.pages[Math.min(single.pageCount - 1, 2 * k + 1)].end);
    }
    // the right half: hit testing, carets, text rectangles and screen-reader items are shifted by 400px
    const k = 1;
    const right = single.pages[2 * k + 1];
    const xs = [60, 200, 330];
    const ys = [60, 200, 400];
    for (const x of xs)
      for (const y of ys) {
        expect(spread.hitTest(k, x + 400, y)).toEqual(single.hitTest(2 * k + 1, x, y));
        expect(spread.hitTest(k, x, y)).toEqual(single.hitTest(2 * k, x, y));
        expect(spread.caretAt(k, x + 400, y)).toEqual(single.caretAt(2 * k + 1, x, y));
      }
    const rects = single.rangeRectsOnPage(2 * k + 1, right.start, right.end);
    expect(rects.length).toBeGreaterThan(0);
    const round = (r: { x: number; y: number; width: number }, dx = 0) => [r.x - dx, r.y, r.width].map((v) => Math.round(v * 100) / 100);
    expect(spread.rangeRectsOnPage(k, right.start, right.end).map((r) => round(r, 400))).toEqual(rects.map((r) => round(r)));
    const a11y = single.accessibilityOnPage(2 * k + 1);
    const both = spread.accessibilityOnPage(k);
    const item = (i: (typeof a11y)[0], dx = 0) => ({ ...i, x: Math.round((i.x - dx) * 100) / 100, width: Math.round(i.width * 100) / 100 });
    expect(both.slice(-a11y.length).map((i) => item(i, 400))).toEqual(a11y.map((i) => item(i)));
    // a position resolves to its spread, and every spread's CFI back to it
    for (let p = 0; p < spread.pageCount; p++) expect(await spreadEngine.resolve(spreadEngine.location(0, p)!.cfi)).toMatchObject({ section: 0, page: p });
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

  it('keeps the new pages findable when an older layout is dropped late (a phone that folds changes size twice)', async () => {
    const base: EngineOptions = { theme: lightTheme, width: 300, height: 480, fontProvider: provider, experiments: { layoutMode: 'sliced', sliceMs: 0.1 } };
    const e = make({ experiments: base.experiments });
    const old = e.layoutUntil(0, { page: 1 });
    const oldDone = old.then((l) => l && e.layout(0)).catch((err: Error) => err.message);
    await old;
    e.setOptions({ ...base, width: 280 }); // the first layout is half way: it stops at its next slice
    const fresh = await e.layoutUntil(0, { page: 1 });
    expect(fresh.complete).toBe(false);
    let seen: number | undefined;
    const reported = fresh.whenComplete.then(() => (seen = e.location(0, 1)?.totalPagesInSection));
    await oldDone;
    await reported;
    expect(seen).toBe(fresh.pageCount);
  });

  it('keeps every chapter on display laid out, however many short ones there are (they pushed each other out, and flickered)', async () => {
    const e = new ReaderEngine(await shortChapters(9), { theme: lightTheme, width: 300, height: 480, fontProvider: provider });
    engines.push(e);
    const shown = [0, 1, 2, 3, 4, 5];
    const release = shown.map((s) => e.hold(s, 0));
    for (const s of shown) await e.layout(s);
    const pictures = shown.map((s) => e.tile(s, 0, 480));
    expect(pictures.every(Boolean)).toBe(true);
    // another chapter arrives: nothing on display goes, and neither does the new one
    await e.layout(6);
    expect(shown.every((s, i) => e.tile(s, 0, 480) === pictures[i])).toBe(true);
    expect(e.tile(6, 0, 480)).toBeDefined();
    // scrolled away: back to the usual few
    release.forEach((r) => r());
    release[0](); // (twice does nothing)
    await e.layout(7);
    expect(e.stats().layouts).toBe(3);
  });

  it('keeps the pictures of tiles on display, and drops the others', async () => {
    const e = make({ experiments: { maxPictures: 6 } });
    await e.layout(0);
    const tiles = [0, 1, 2, 3, 4, 5, 6, 7];
    const release = tiles.map((k) => e.hold(0, k));
    const shown = tiles.map((k) => e.tile(0, k, 200));
    expect(shown.every(Boolean)).toBe(true);
    const next = e.tile(0, 8, 200); // about to be shown
    expect(tiles.every((k) => e.tile(0, k, 200) === shown[k])).toBe(true);
    expect(e.tile(0, 8, 200) === next).toBe(true);
    release.forEach((r) => r());
    e.tile(0, 9, 200);
    expect(e.stats().pictures).toBe(6);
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
    const generation = e.layoutGeneration;
    expect(e.setOptions(opts)).toBe(true);
    expect(e.layoutGeneration).not.toBe(generation); // places counted before no longer count
    expect(e.setOptions(opts)).toBe(false);
    expect(e.layoutGeneration).toBe(generation + 1);
    await expect(before).rejects.toThrow('stale layout');
    const after = await e.layout(0);
    expect(after.complete).toBe(true);
    expect(after.pageCount).toBeGreaterThan((await pageCfis(make())).length - 1);
  });

  it('parses the chapters again when footnote popups are turned on or off', async () => {
    const files = unzipSync(makeEpub({ version: '3.0', withNav: true }));
    files['OEBPS/Text/ch1.xhtml'] = strToU8(
      chapterXhtml('One', '<p>Text<a epub:type="noteref" href="#n1">1</a>.</p><aside epub:type="footnote" id="n1"><p>The note body.</p></aside>'),
    );
    const opts: EngineOptions = { theme: lightTheme, width: 320, height: 480, fontProvider: provider, experiments: { layoutMode: 'sync' } };
    const e = new ReaderEngine(await Book.open(zipSync(files)), opts);
    e.store = memoryContentStore();
    engines.push(e);
    const hasNote = (l: Awaited<ReturnType<Engine['layout']>>) => l.content.blocks.some((b) => b.kind === 'text' && blockText(b).includes('The note body'));
    expect(hasNote(await e.layout(0))).toBe(true);
    expect(e.setOptions({ ...opts, footnotePopups: true })).toBe(true);
    expect(hasNote(await e.layout(0))).toBe(false);
    expect(e.setOptions(opts)).toBe(true);
    expect(hasNote(await e.layout(0))).toBe(true);
  });

  it('stops forwarding the book\'s metrics once disposed', async () => {
    const b = await longBook();
    const first: Metric[] = [];
    const second: Metric[] = [];
    const opts: EngineOptions = { theme: lightTheme, width: 320, height: 480, fontProvider: provider, experiments: { layoutMode: 'sync' } };
    const e1 = new ReaderEngine(b, { ...opts, onMetric: (m) => first.push(m) });
    e1.dispose();
    expect(b.onMetric).toBeUndefined();
    const e2 = new ReaderEngine(b, { ...opts, onMetric: (m) => second.push(m) });
    e2.store = memoryContentStore();
    engines.push(e2);
    await e2.layout(1);
    expect(first).toEqual([]);
    const reads = second.filter((m) => m.name === 'read' || m.name === 'parse');
    expect(reads.length).toBeGreaterThan(0);
    // once each, not once per engine ever made on the book
    expect(new Set(reads.map((m) => `${m.name}:${m.section}`)).size).toBe(reads.length);
  });

  it('searches every chapter and jumps to a hit', async () => {
    const e = make();
    const hits: SearchHit[] = [];
    for await (const hit of e.search('target paragraph')) hits.push(hit);
    expect(hits.map((h) => h.sectionIndex)).toEqual([0, 1]);
    expect(hits[1].excerpt).toContain('targét paragraph');
    const layout = await e.layout(0);
    const target = await e.resolve(hits[0].cfi);
    expect(target).toMatchObject({ section: 0, page: layout.pageForPosition(layout.content.anchors.get('target')!) });

    const controller = new AbortController();
    let n = 0;
    for await (const hit of e.search('thirteen', { signal: controller.signal })) {
      expect(hit.excerpt).toMatch(/thirteen/);
      if (++n === 3) controller.abort();
    }
    expect(n).toBe(3);
  });

  it('draws highlights on the page holding the range, inside the text area', async () => {
    const e = make();
    const hits: SearchHit[] = [];
    for await (const hit of e.search('target paragraph')) hits.push(hit);
    const layout = await e.layout(0);
    const { page } = (await e.resolve(hits[0].cfi))!;
    e.setHighlights([{ cfiRange: hits[0].cfi, color: 'red' }]);

    const shapes = e.pageHighlights(0, page);
    expect(shapes).toHaveLength(1);
    expect(shapes[0].color).toBe('red');
    const b = shapes[0].path.computeTightBounds();
    const { margins } = lightTheme;
    expect(b.x).toBeGreaterThanOrEqual(margins.left - 1);
    expect(b.x + b.width).toBeLessThanOrEqual(320 - margins.right + 1);
    expect(b.y).toBeGreaterThanOrEqual(margins.top - 1);
    expect(b.y + b.height).toBeLessThanOrEqual(480 - margins.bottom + 1);
    // one line of text, roughly "Target paragraph" wide
    expect(b.height).toBeLessThan(lightTheme.fontSize * 2.5);
    expect(b.width).toBeGreaterThan(lightTheme.fontSize * 4);

    // the hit is where a tap on it lands
    const hit = layout.hitTest(page, b.x + b.width / 2, b.y + b.height / 2)!;
    const anchor = layout.content.anchors.get('target')!;
    expect(hit.block).toBe(anchor.block);

    // other pages, and pages after clearing, have none
    expect(e.pageHighlights(0, page === 0 ? 1 : 0)).toHaveLength(0);
    e.setHighlights([]);
    expect(e.pageHighlights(0, page)).toHaveLength(0);
  });

  it('splits a highlight that runs across a page break and draws it in scroll tiles', async () => {
    const e = make();
    const layout = await e.layout(0);
    // a range from the last line of page 1 into page 2
    const p1 = layout.pages[1];
    const p2 = layout.pages[2];
    const start = { block: p1.end.block, index: Math.max(0, p1.end.index - 5) };
    const end = { block: p2.start.block, index: p2.start.index + 5 };
    const cfi = cfiForRange(layout.content, { start, end }, book.spine.get(0)!.cfiBase)!;
    e.setHighlights([{ cfiRange: cfi }]);
    expect(e.pageHighlights(0, 1)).toHaveLength(1);
    expect(e.pageHighlights(0, 2)).toHaveLength(1);
    expect(e.pageHighlights(0, 3)).toHaveLength(0);

    const tileHeight = 480;
    const y = layout.offsetForPosition(start);
    const k = Math.floor(y / tileHeight);
    const shapes = e.tileHighlights(0, k, tileHeight);
    expect(shapes).toHaveLength(1);
    const b = shapes[0].path.computeTightBounds();
    expect(b.y).toBeGreaterThanOrEqual(-1);
    expect(b.y + b.height).toBeLessThanOrEqual(tileHeight + 1);
  });

  it('finds the highlight under a tap on a page and in the scroll strip', async () => {
    const e = make();
    const layout = await e.layout(0);
    const cfiBase = book.spine.get(0)!.cfiBase;
    const page = 2;
    const { start } = layout.pages[page];
    // two highlights on the first line of page 2; the second overlaps the end of the first
    const a = { cfiRange: cfiForRange(layout.content, { start, end: { block: start.block, index: start.index + 20 } }, cfiBase)!, id: 'a' };
    const b = { cfiRange: cfiForRange(layout.content, { start: { block: start.block, index: start.index + 15 }, end: { block: start.block, index: start.index + 30 } }, cfiBase)!, id: 'b' };
    e.setHighlights([a, b]);

    const ra = layout.rangeRectsOnPage(page, start, { block: start.block, index: start.index + 5 })[0];
    const hitA = e.highlightAtPage(0, page, ra.x + ra.width / 2, ra.y + ra.height / 2)!;
    expect(hitA.highlight).toBe(a); // the app's own object comes back
    expect(hitA.rects.length).toBeGreaterThan(0);
    expect(hitA.text).toHaveLength(20);

    // where they overlap, the later one wins, unless it can't be pressed
    const rOver = layout.rangeRectsOnPage(page, { block: start.block, index: start.index + 16 }, { block: start.block, index: start.index + 19 })[0];
    const cx = rOver.x + rOver.width / 2;
    const cy = rOver.y + rOver.height / 2;
    expect(e.highlightAtPage(0, page, cx, cy)!.highlight).toBe(b);
    expect(e.highlightAtPage(0, page, cx, cy, (h) => h !== b)!.highlight).toBe(a);

    // away from any highlight, other pages, no highlights
    expect(e.highlightAtPage(0, page, ra.x, 470)).toBeUndefined();
    expect(e.highlightAtPage(0, page + 1, cx, cy)).toBeUndefined();

    // the scroll strip: the same text at its strip offset
    const y = layout.offsetForPosition(start);
    const stripHit = e.highlightAtStrip(0, ra.x + ra.width / 2, y + ra.height / 2)!;
    expect(stripHit.highlight).toBe(a);
    expect(Math.abs(stripHit.rects[0].y - y)).toBeLessThan(ra.height);
    expect(e.highlightAtStrip(0, ra.x + ra.width / 2, y + 400)).toBeUndefined();

    e.setHighlights([]);
    expect(e.highlightAtPage(0, page, ra.x + ra.width / 2, ra.y + ra.height / 2)).toBeUndefined();
  });

  it('lays out tables as a grid: columns fill the width, cells share their row, taps find the cell', async () => {
    const files = unzipSync(makeEpub({ version: '3.0', withNav: true }));
    const rows = Array.from({ length: 30 }, (_, i) => `<tr><td>${i + 1}</td><td>Harbour ${i + 1}</td><td>A longer description of the boats in harbour number ${i + 1}.</td></tr>`).join('');
    files['OEBPS/Text/ch1.xhtml'] = strToU8(chapterXhtml('Tables', `<p>Intro.</p><table border="1"><thead><tr><th>#</th><th>Name</th><th>Notes</th></tr></thead><tbody>${rows}</tbody></table><p>After.</p>`));
    const tableBook = await Book.open(zipSync(files));
    const e = new ReaderEngine(tableBook, { theme: lightTheme, width: 320, height: 480, fontProvider: provider, experiments: { layoutMode: 'sync' } });
    e.store = memoryContentStore();
    engines.push(e);
    const layout = await e.layout(0);
    const cells = layout.blocks.filter((b) => b.cell);
    expect(cells).toHaveLength(93);
    const column = 320 - lightTheme.margins.left - lightTheme.margins.right;
    // the header row: three cells side by side filling the column, the short number column narrowest
    const [c0, c1, c2] = cells;
    expect(c0.cell!.x).toBeCloseTo(0, 3);
    expect(c1.cell!.x).toBeCloseTo(c0.cell!.width, 3);
    expect(c0.cell!.width + c1.cell!.width + c2.cell!.width).toBeCloseTo(column, 3);
    expect(c0.cell!.width).toBeLessThan(c1.cell!.width);
    expect(c1.cell!.width).toBeLessThan(c2.cell!.width);
    // a row is as tall as its tallest cell
    const body = cells.slice(3, 6);
    expect(new Set(body.map((c) => c.height)).size).toBe(1);
    expect(body[0].height).toBeGreaterThan(body[0].paragraph!.getHeight());

    // the table spans pages, and each continuation page repeats the header
    expect(layout.pageCount).toBeGreaterThan(2);
    const page = layout.pages[1];
    const headerSlices = page.slices.filter((sl) => sl.repeated);
    expect(headerSlices.map((sl) => sl.block)).toEqual([cells[0], cells[1], cells[2]].map((c) => layout.blocks.indexOf(c)));
    // the cells of a row share a top
    const firstRow = page.slices.filter((sl) => !sl.repeated).slice(0, 3);
    expect(new Set(firstRow.map((sl) => sl.y)).size).toBe(1);

    // a tap picks the cell under the finger
    const { margins } = lightTheme;
    const target = firstRow[2];
    const tb = layout.blocks[target.block];
    const tx = margins.left + tb.cell!.x + tb.cell!.width / 2;
    const ty = margins.top + target.y + tb.height / 2;
    expect(layout.hitTest(1, tx, ty)!.block).toBe(target.block);
    expect(layout.caretAt(1, tx, ty)!.block).toBe(target.block);
    // highlight rects of a cell stay inside its box
    const rects = layout.rangeRectsOnPage(1, { block: target.block, index: 0 }, { block: target.block, index: 5 });
    expect(rects.length).toBeGreaterThan(0);
    expect(rects[0].x).toBeGreaterThanOrEqual(margins.left + tb.cell!.x);
    expect(rects[0].y).toBeGreaterThanOrEqual(margins.top + target.y + tb.cell!.padTop - 1);
    // the scroll strip too
    const flowTop = layout.offsetForPosition({ block: target.block, index: 0 });
    expect(layout.hitTestAt(tx, flowTop + tb.height / 2)!.block).toBe(target.block);
  });

  it('sets a table too wide for the page smaller instead of cutting its words', async () => {
    const files = unzipSync(makeEpub({ version: '3.0', withNav: true }));
    const head = ['Boat', 'Built', 'Length', 'Beam', 'Draught', 'Crew', 'Passengers'];
    const row = ['Hamnavoe', '2002', '112', '19', '4.3', '36', '600'];
    files['OEBPS/Text/ch1.xhtml'] = strToU8(
      chapterXhtml('Wide', `<table border="1"><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr><tr>${row.map((c) => `<td>${c}</td>`).join('')}</tr></table>`),
    );
    const wideBook = await Book.open(zipSync(files));
    const e = new ReaderEngine(wideBook, { theme: lightTheme, width: 400, height: 700, fontProvider: provider, experiments: { layoutMode: 'sync' } });
    e.store = memoryContentStore();
    engines.push(e);
    const layout = await e.layout(0);
    const cells = layout.blocks.filter((b) => b.cell);
    expect(cells).toHaveLength(14);
    const column = 400 - lightTheme.margins.left - lightTheme.margins.right;
    const tableWidth = cells.slice(0, 7).reduce((n, c) => n + c.cell!.width, 0);
    expect(tableWidth).toBeLessThanOrEqual(column + 0.01);
    expect(tableWidth).toBeGreaterThan(column * 0.9);
    // at full size the longest words don't fit; set smaller, every single-word cell stays on one line
    for (const c of cells) expect(c.lines.length).toBe(1);
    // narrow columns too: each word is centered (headers) or starts (data) inside its cell
    for (const c of cells) {
      const line = c.paragraph!.getLineMetrics()[0];
      expect(line.left + line.width).toBeLessThanOrEqual(c.width + 0.5);
      if (c.cell!.header) expect(line.left).toBeCloseTo((c.width - line.width) / 2, 0);
    }
    const fullSize = layout.blocks.find((b) => !b.cell);
    expect(fullSize).toBeUndefined(); // (the chapter is just the table)
  });

  it('makes a table as wide as its content unless it has a width, and centres it', async () => {
    const files = unzipSync(makeEpub({ version: '3.0', withNav: true }));
    const rows = '<tr><td>I.</td><td>Down the Rabbit-hole</td><td>1</td></tr><tr><td>II.</td><td>The Pool of Tears</td><td>13</td></tr>';
    files['OEBPS/Text/ch1.xhtml'] = strToU8(
      chapterXhtml(
        'Sizes',
        `<table>${rows}</table><table style="margin-left: auto; margin-right: auto"><caption>A caption longer than the table is wide, so it wraps</caption>${rows}</table><table width="100%">${rows}</table><table style="width: 50%">${rows}</table>`,
      ),
    );
    const sizes = await Book.open(zipSync(files));
    const e = new ReaderEngine(sizes, { theme: lightTheme, width: 800, height: 1000, fontProvider: provider, experiments: { layoutMode: 'sync' } });
    e.store = memoryContentStore();
    engines.push(e);
    const layout = await e.layout(0);
    const column = 800 - lightTheme.margins.left - lightTheme.margins.right;
    const isCaption = (b: (typeof layout.blocks)[0]) => b.block.kind === 'text' && !!b.block.cell?.caption;
    const tables = [0, 1, 2, 3].map((t) => layout.blocks.filter((b) => b.cell?.table === t && !isCaption(b)).slice(0, 3));
    const span = (cells: typeof tables[0]) => ({ x: cells[0].cell!.x, width: cells.reduce((n, c) => n + c.cell!.width, 0) });
    const [plain, centred, full, half] = tables.map(span);
    // as wide as its content, at the left
    expect(plain.x).toBe(0);
    expect(plain.width).toBeLessThan(column / 2);
    // the same, centred
    expect(centred.width).toBeCloseTo(plain.width, 3);
    expect(centred.x).toBeCloseTo((column - centred.width) / 2, 3);
    // its own width
    expect(full.width).toBeCloseTo(column, 3);
    expect(half.width).toBeCloseTo(column / 2, 3);
    // the caption spans the table, wraps to its width, and sits in a row of its own above it
    const caption = layout.blocks.find(isCaption)!;
    expect(caption.cell!.x).toBeCloseTo(centred.x, 3);
    expect(caption.cell!.width).toBeCloseTo(centred.width, 3);
    expect(caption.lines.length).toBeGreaterThan(1);
    expect(caption.cell!.rowStart).toBe(true);
    const slices = layout.pages.flatMap((p) => p.slices);
    const top = (b: (typeof layout.blocks)[0]) => slices.find((sl) => sl.block === layout.blocks.indexOf(b))!.y;
    const lastOfFirst = layout.blocks.filter((b) => b.cell?.table === 0).pop()!;
    expect(top(caption)).toBeGreaterThanOrEqual(top(lastOfFirst) + lastOfFirst.height);
  });

  it('shrinks a heading whose longest word is wider than the column, but not below the body size', async () => {
    const files = unzipSync(makeEpub({ version: '3.0', withNav: true }));
    files['OEBPS/Text/ch1.xhtml'] = strToU8(
      chapterXhtml(
        'Fit',
        '<h1>Short</h1><h1>CRIME AND PUNISHMENT</h1><p style="font-size: 3em">Wonderland</p><p>Pneumonoultramicroscopicsilicovolcanoconiosis</p>',
      ),
    );
    const fit = await Book.open(zipSync(files));
    const layoutAt = async (width: number) => {
      const e = new ReaderEngine(fit, { theme: lightTheme, width, height: 1000, fontProvider: provider, experiments: { layoutMode: 'sync' } });
      e.store = memoryContentStore();
      engines.push(e);
      return (await e.layout(0)).blocks.filter((b) => b.block.kind === 'text' && b.paragraph);
    };
    const findIn = (texts: Awaited<ReturnType<typeof layoutAt>>, t: string) => texts.find((b) => blockText(b.block as TextBlock).includes(t))!;
    // a column 80% as wide as "PUNISHMENT" at the heading size, whatever the font: the
    // heading has to shrink, and fits well before reaching the body size (h1 is 1.6em)
    const word = findIn(await layoutAt(2000), 'PUNISHMENT').paragraph!.getMinIntrinsicWidth();
    const texts = await layoutAt(word * 0.8 + lightTheme.margins.left + lightTheme.margins.right);
    const find = (t: string) => findIn(texts, t);
    const lineText = (b: (typeof texts)[0]) => b.lines.map((l) => blockText(b.block as TextBlock).slice(l.start, l.end).trim());
    // a heading that fits keeps its size; one that doesn't is set smaller, with whole words
    const short = find('Short');
    const big = find('PUNISHMENT');
    expect(lineText(big)).toContain('PUNISHMENT');
    expect(big.lines[0].bottom).toBeLessThan(short.lines[0].bottom);
    // large text that isn't a heading too
    expect(lineText(find('Wonderland'))).toEqual(['Wonderland']);
    // body text is never shrunk: a word longer than the column still breaks
    const body = find('Pneumono');
    expect(body.lines.length).toBeGreaterThan(1);
  });

  it('selects the word under a point and places handles around it', async () => {
    const e = make();
    const hits: SearchHit[] = [];
    for await (const hit of e.search('target paragraph')) hits.push(hit);
    const layout = await e.layout(0);
    const { page } = (await e.resolve(hits[0].cfi))!;
    e.setHighlights([{ cfiRange: hits[0].cfi }]);
    const b = e.pageHighlights(0, page)[0].path.computeTightBounds();

    // a point inside "Target"
    const caret = e.caretOnPage(0, page, b.x + 10, b.y + b.height / 2)!;
    const word = e.wordAt(0, caret)!;
    const sel = e.describeSelection({ section: 0, range: word })!;
    expect(sel.text).toBe('Target');
    expect(sel.sectionIndex).toBe(0);
    expect(await e.resolve(sel.cfiRange)).toMatchObject({ section: 0, page });

    const handles = e.handlesOnPage(0, page, word);
    expect(handles.start!.x).toBeCloseTo(b.x, 0);
    expect(handles.end!.x).toBeGreaterThan(handles.start!.x);
    expect(handles.end!.y).toBeCloseTo(handles.start!.y, 0);
    expect(e.rangePathOnPage(0, page, word)).not.toBeNull();
    expect(e.rangePathOnPage(0, page + 1, word)).toBeNull();

    // the rectangle for a menu next to the selection: from one handle to the other
    const rect = boundsOf(e.rangeRectsOnPage(0, page, word));
    expect(rect.x).toBeCloseTo(handles.start!.x, 0);
    expect(rect.x + rect.width).toBeCloseTo(handles.end!.x, 0);
    expect(rect.y).toBeCloseTo(handles.start!.y, 0);
    expect(e.rangeRectsOnPage(0, page + 1, word)).toEqual([]);
    // the same word in the scrolled view, relative to the view's top; nothing when scrolled away
    const y = layout.offsetForPosition(word.start);
    const inView = boundsOf(e.rangeRectsInStrip(0, word, y - 100, y + 300));
    expect(inView.y).toBeGreaterThan(90);
    expect(inView.y).toBeLessThan(110);
    expect(inView.width).toBeCloseTo(rect.width, 0);
    expect(e.rangeRectsInStrip(0, word, y + 200, y + 600)).toEqual([]);

    // points above / below the text clamp to the page's first / last line
    const top = e.caretOnPage(0, page, 5, -100)!;
    expect(top).toEqual(layout.pages[page].start);
    const bottom = e.caretOnPage(0, page, 315, 10_000)!;
    expect(comparePositions(bottom, layout.pages[page].start)).toBe(1);
  });

  it('finds carets and handles in the scroll strip', async () => {
    const e = make();
    const layout = await e.layout(0);
    const anchor = layout.content.anchors.get('target')!;
    const y = layout.offsetForPosition(anchor);
    const caret = e.caretInStrip(0, lightTheme.margins.left + 10, y + lightTheme.fontSize / 2)!;
    expect(caret.block).toBe(anchor.block);
    const word = e.wordAt(0, caret)!;
    const h = e.handlesInStrip(0, word);
    expect(h.start!.y).toBeGreaterThanOrEqual(y - 3);
    expect(h.start!.y).toBeLessThan(y + lightTheme.fontSize * 2);
    const tile = Math.floor(y / 480);
    expect(e.rangePathInTile(0, tile, 480, word)).not.toBeNull();
  });

  it('reports note references on tap and resolves the note text', async () => {
    const samplePath = path.resolve(__dirname, '../../../example/assets/samples/footnotes.epub');
    if (!fs.existsSync(samplePath)) return;
    const sample = await Book.open(new Uint8Array(fs.readFileSync(samplePath)));
    const e = new ReaderEngine(sample, {
      theme: lightTheme,
      width: 320,
      height: 480,
      fontProvider: provider,
      footnotePopups: true,
      experiments: { layoutMode: 'sync' },
    });
    e.store = memoryContentStore();
    engines.push(e);
    const layout = await e.layout(0);
    // the aside is not in the text
    expect(layout.content.blocks.some((b) => b.kind === 'text' && blockText(b).includes('She started the notebook'))).toBe(false);
    // find the "1" marker and tap it
    let found: { block: number; index: number } | undefined;
    for (const b of layout.content.blocks) {
      if (b.kind !== 'text') continue;
      let pos = 0;
      for (const r of b.runs) {
        if (r.noteref && !found) found = { block: b.index, index: pos };
        pos += r.text.length;
      }
    }
    const page = layout.pageForPosition(found!);
    const rect = layout.rangeRectsOnPage(page, found!, { block: found!.block, index: found!.index + 1 })[0];
    const hit = layout.hitTest(page, rect.x + rect.width / 2, rect.y + rect.height / 2)!;
    expect(hit).toMatchObject({ noteref: true, label: '1' });
    const note = await e.footnote(hit.href!, hit.label);
    expect(note).toMatchObject({ label: '1', sectionIndex: 0 });
    expect(note!.text).toMatch(/^She started the notebook/);
    // an endnote in another file
    expect((await e.footnote('OEBPS/notes.xhtml#n2'))!.text).toMatch(/^The customs house closed in 1911/);
    expect(await e.footnote('OEBPS/notes.xhtml#nope')).toBeUndefined();
  });

  it('reports stable book progress by text once the text index is built', async () => {
    const store = memoryContentStore();
    const e = make({ experiments: { contentCache: 'disk' } }, store);
    const layout = await e.layout(0);
    const before = e.location(0, 3)!;
    expect(before.progressIsEstimate).toBe(true);
    expect(before.minutesLeftInBook).toBeUndefined();

    const index = (await e.buildTextIndex())!;
    expect(index.chars).toHaveLength(book.spine.length);
    expect(index.chars[0]).toBeGreaterThan(10_000);

    // progress grows page by page and is exact now
    const locs = Array.from({ length: layout.pageCount }, (_, p) => e.location(0, p)!);
    expect(locs.every((l) => !l.progressIsEstimate)).toBe(true);
    for (let i = 1; i < locs.length; i++) {
      expect(locs[i].progress).toBeGreaterThan(locs[i - 1].progress);
      expect(locs[i].chapterProgress).toBeGreaterThan(locs[i - 1].chapterProgress);
      expect(locs[i].minutesLeftInBook!).toBeLessThan(locs[i - 1].minutesLeftInBook!);
    }
    expect(locs[0].chapterProgress).toBe(0);
    // chapter one holds nearly all of the book's linear text
    const linear = book.spine.spineItems.filter((s) => s.linear).reduce((n, s) => n + index.chars[s.index], 0);
    expect(locs[locs.length - 1].progress).toBeLessThanOrEqual(index.chars[0] / linear);

    // the same text position has the same progress at another page size
    const narrow = make({ width: 260, height: 400, experiments: { contentCache: 'disk' } }, store);
    await narrow.buildTextIndex(); // read back from the store
    const narrowLayout = await narrow.layout(0);
    const p = 4;
    const pos = layout.pages[p].start;
    const q = narrowLayout.pageForPosition(pos);
    // compare at the same position: progressOf() works from a CFI, independent of pages
    expect(await narrow.progressOf(layout.cfiForPage(p))).toBeCloseTo(locs[p].progress, 6);
    expect(narrow.location(0, q)!.progress).toBeLessThanOrEqual(locs[p].progress + 1e-9);

    // reading time follows the reading speed
    const slow = make({ wordsPerMinute: 115, experiments: { contentCache: 'disk' } }, store);
    await slow.buildTextIndex();
    await slow.layout(0);
    expect(slow.location(0, 0)!.minutesLeftInChapter).toBeCloseTo(locs[0].minutesLeftInChapter * 2, 3);
  });

  it('puts a chapter without text (a cover) at its start, before and after the text index', async () => {
    const files = unzipSync(makeEpub({ version: '3.0', withNav: true }));
    files['OEBPS/Text/ch1.xhtml'] = strToU8(chapterXhtml('Cover', '<div><img src="../Images/cover.png" alt=""/></div>'));
    files['OEBPS/Text/ch2.xhtml'] = strToU8(chapterXhtml('Two', `<p>${LOREM}</p>`));
    const covered = await Book.open(zipSync(files));
    const e = new ReaderEngine(covered, { theme: lightTheme, width: 320, height: 480, fontProvider: provider, experiments: { layoutMode: 'sync' } });
    e.store = memoryContentStore();
    engines.push(e);
    await e.layout(0);
    const estimate = e.location(0, 0)!;
    expect(estimate.progressIsEstimate).toBe(true);
    expect(estimate.chapterProgress).toBe(0);
    expect(estimate.progress).toBe(0); // was 1 / chapters: the cover read as already finished

    await e.buildTextIndex();
    const exact = e.location(0, 0)!;
    expect(exact.progressIsEstimate).toBe(false);
    expect(exact.chapterProgress).toBe(0);
    expect(exact.progress).toBe(0);
  });

  it('exposes every line of text exactly once to screen readers, page by page and tile by tile', async () => {
    const e = make();
    const layout = await e.layout(0);
    const squash = (t: string) => t.replace(/\s+/g, '');
    const chapter = layout.content.blocks
      .filter((b) => b.kind === 'text')
      .map((b) => squash(blockText(b)))
      .join('');

    const pageItems = Array.from({ length: layout.pageCount }, (_, p) => e.accessibilityOnPage(0, p));
    const spoken = pageItems
      .flat()
      .filter((i) => i.kind !== 'link')
      .map((i) => squash(i.text))
      .join('');
    expect(spoken).toBe(chapter);
    expect(pageItems[0][0]).toMatchObject({ kind: 'heading', text: 'Chapter One', headingLevel: 1 });
    // items sit inside the page's text area
    for (const items of pageItems) {
      for (const i of items) {
        expect(i.y).toBeGreaterThanOrEqual(lightTheme.margins.top - 1);
        expect(i.y + i.height).toBeLessThanOrEqual(480 - lightTheme.margins.bottom + 1);
      }
    }

    const tileHeight = 480;
    const tiles = Math.ceil(layout.scrollHeight / tileHeight);
    const tileText = Array.from({ length: tiles }, (_, k) => e.accessibilityInTile(0, k, tileHeight))
      .flat()
      .filter((i) => i.kind !== 'link')
      .map((i) => squash(i.text))
      .join('');
    expect(tileText).toBe(chapter);
  });

  it('exposes links and note references as activatable items', async () => {
    const samplePath = path.resolve(__dirname, '../../../example/assets/samples/footnotes.epub');
    if (!fs.existsSync(samplePath)) return;
    const sample = await Book.open(new Uint8Array(fs.readFileSync(samplePath)));
    const e = new ReaderEngine(sample, {
      theme: lightTheme,
      width: 320,
      height: 480,
      fontProvider: provider,
      footnotePopups: true,
      experiments: { layoutMode: 'sync' },
    });
    e.store = memoryContentStore();
    engines.push(e);
    await e.layout(0);
    const links = e.accessibilityOnPage(0, 0).filter((i) => i.kind === 'link');
    expect(links[0]).toMatchObject({ text: '1', noteref: true, href: 'OEBPS/ch1.xhtml#fn1' });
    expect(links[0].width).toBeGreaterThan(0);
  });

  it('hyphenates body text at layout time without changing text positions', async () => {
    const { hyphenateSync } = require('hyphen/en-us') as { hyphenateSync: (t: string) => string };
    const plain = make({ width: 220 });
    const hyph = make({ width: 220, hyphenate: hyphenateSync });
    const [a, b] = [await plain.layout(0), await hyph.layout(0)];
    expect(b.pageCount).toBeLessThanOrEqual(a.pageCount);

    const lb = (b as unknown as { blocks: import('../../layout/typesetter').LaidOutBlock[] }).blocks;
    let broken = 0;
    for (const block of lb) {
      if (block.block.kind !== 'text') continue;
      const text = blockText(block.block);
      expect(text).not.toContain('\u00ad'); // the content model keeps the book's text
      // lines still tile the block text exactly
      expect(block.lines[0].start).toBe(0);
      for (let i = 1; i < block.lines.length; i++) expect(block.lines[i].start).toBe(block.lines[i - 1].end);
      expect(block.lines[block.lines.length - 1].end).toBe(text.length);
      // a line ending inside a word is a hyphenated break, and gets a drawn hyphen
      const midWord = block.lines.slice(0, -1).filter((l) => /\p{L}/u.test(text[l.end - 1] ?? '') && /\p{L}/u.test(text[l.end] ?? '')).length;
      expect(block.hyphenMarks?.length ?? 0).toBe(midWord);
      broken += midWord;
    }
    expect(broken).toBeGreaterThan(0);

    // taps and selection still land on the right characters
    const page = 2;
    const first = b.pages[page].slices.find((sl) => lb[sl.block].block.kind === 'text')!;
    const text = blockText(lb[first.block].block as TextBlock);
    for (let i = first.startChar; i < Math.min(first.endChar, first.startChar + 120); i++) {
      if (!/\S/.test(text[i])) continue;
      const r = b.rangeRectsOnPage(page, { block: first.block, index: i }, { block: first.block, index: i + 1 })[0];
      if (!r) continue;
      const hit = b.hitTest(page, r.x + r.width * 0.25, r.y + r.height / 2)!;
      expect(hit.charIndex === i || hit.charIndex === i + 1).toBe(true);
    }
  });

  it('uses obfuscated embedded fonts where the book asks for them (publisherFonts)', async () => {
    const monoPath = ['/System/Library/Fonts/Supplemental/Courier New.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf'].find((f) => fs.existsSync(f));
    if (!monoPath) return;
    const { deobfuscateFont } = require('../../core/fonts') as typeof import('../../core/fonts');
    const files = unzipSync(makeEpub({ version: '3.0', withNav: true }));
    files['OEBPS/Fonts/ledger.ttf'] = deobfuscateFont(new Uint8Array(fs.readFileSync(monoPath)), 'idpf', 'urn:uuid:1234');
    files['META-INF/encryption.xml'] = strToU8(`<?xml version="1.0"?>
<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#">
  <enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.idpf.org/2008/embedding"/>
    <enc:CipherData><enc:CipherReference URI="OEBPS/Fonts/ledger.ttf"/></enc:CipherData></enc:EncryptedData>
</encryption>`);
    files['OEBPS/Styles/style.css'] = strToU8(`@font-face { font-family: "Ledger"; src: url(../Fonts/ledger.ttf); }
.ledger { font-family: "Ledger", serif; }`);
    files['OEBPS/Text/ch1.xhtml'] = strToU8(chapterXhtml('One', '<p class="ledger">iiiiiiiiii</p><p>iiiiiiiiii</p>'));
    const opf = Object.keys(files).find((k) => k.endsWith('.opf'))!;
    files[opf] = strToU8(new TextDecoder().decode(files[opf]).replace('</manifest>', '<item id="f" href="Fonts/ledger.ttf" media-type="font/ttf"/></manifest>'));
    const fontBook = await Book.open(zipSync(files));
    const widths = async (publisherFonts: boolean) => {
      const e = new ReaderEngine(fontBook, { theme: lightTheme, width: 320, height: 480, fontProvider: fontProvider(), publisherFonts, experiments: { layoutMode: 'sync' } });
      e.store = memoryContentStore();
      engines.push(e);
      const layout = await e.layout(0);
      const lb = (layout as unknown as { blocks: import('../../layout/typesetter').LaidOutBlock[] }).blocks;
      return lb.filter((b) => b.block.kind === 'text').map((b) => b.paragraph!.getMaxIntrinsicWidth());
    };
    const [ledgerOff, plainOff] = await widths(false);
    const [ledgerOn, plainOn] = await widths(true);
    expect(ledgerOff).toBeCloseTo(plainOff, 1); // same theme font without publisher fonts
    expect(plainOn).toBeCloseTo(plainOff, 1); // other text keeps the theme font
    expect(ledgerOn).toBeGreaterThan(plainOn * 1.5); // monospace "i"s are much wider
  });

  it('loads WOFF2 and WOFF fonts, and prefers a face\'s other sources to WOFF2', async () => {
    const fixtures = path.join(__dirname, '..', '..', 'core', '__fixtures__', 'fonts');
    const monoPath = ['/System/Library/Fonts/Supplemental/Courier New.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf'].find((f) => fs.existsSync(f));
    const fontBook = async (src: string, fonts: Record<string, Uint8Array>) => {
      const files = unzipSync(makeEpub({ version: '3.0', withNav: true }));
      for (const [name, bytes] of Object.entries(fonts)) files[`OEBPS/Fonts/${name}`] = bytes;
      files['OEBPS/Styles/style.css'] = strToU8(`@font-face { font-family: "Test"; src: ${src}; }\n.t { font-family: "Test", serif; }`);
      files['OEBPS/Text/ch1.xhtml'] = strToU8(chapterXhtml('One', '<p class="t">AAAA</p>'));
      const opf = Object.keys(files).find((k) => k.endsWith('.opf'))!;
      const items = Object.keys(fonts).map((n, i) => `<item id="f${i}" href="Fonts/${n}" media-type="font/${n.split('.').pop()}"/>`).join('');
      files[opf] = strToU8(new TextDecoder().decode(files[opf]).replace('</manifest>', `${items}</manifest>`));
      const e = new ReaderEngine(await Book.open(zipSync(files)), { theme: lightTheme, width: 320, height: 480, fontProvider: fontProvider(), publisherFonts: true, experiments: { layoutMode: 'sync' } });
      e.store = memoryContentStore();
      engines.push(e);
      const lb = (await e.layout(0)) as unknown as { blocks: import('../../layout/typesetter').LaidOutBlock[] };
      return lb.blocks.find((b) => b.block.kind === 'text')!.paragraph!.getMaxIntrinsicWidth();
    };
    const woff2 = new Uint8Array(fs.readFileSync(path.join(fixtures, 'test.woff2')));
    const woff = new Uint8Array(fs.readFileSync(path.join(fixtures, 'test.woff')));
    // the test font's "A" is 0.72em wide
    const want = 4 * 0.72 * lightTheme.fontSize;
    expect(await fontBook(`url(../Fonts/test.woff2) format('woff2')`, { 'test.woff2': woff2 })).toBeCloseTo(want, 1);
    expect(await fontBook(`url(../Fonts/test.woff) format('woff')`, { 'test.woff': woff })).toBeCloseTo(want, 1);
    if (!monoPath) return;
    // a face listing WOFF2 first and a TrueType font after it gets the TrueType font
    const mono = new Uint8Array(fs.readFileSync(monoPath));
    const both = await fontBook(`url(../Fonts/test.woff2) format('woff2'), url(../Fonts/mono.ttf) format('truetype')`, { 'test.woff2': woff2, 'mono.ttf': mono });
    expect(both).not.toBeCloseTo(want, 1);
    expect(both).toBeCloseTo(4 * 0.6 * lightTheme.fontSize, 0); // monospace advance 0.6em
  });

  it('synthesizes small caps without changing the text', async () => {
    const files = unzipSync(makeEpub({ version: '3.0', withNav: true }));
    files['OEBPS/Text/ch1.xhtml'] = strToU8(
      chapterXhtml(
        'One',
        '<p>quiet harbour town</p><p style="font-variant: small-caps">quiet harbour town</p><p>QUIET HARBOUR TOWN</p>',
      ),
    );
    const scBook = await Book.open(zipSync(files));
    const e = new ReaderEngine(scBook, { theme: lightTheme, width: 320, height: 480, fontProvider: provider, experiments: { layoutMode: 'sync' } });
    e.store = memoryContentStore();
    engines.push(e);
    const layout = await e.layout(0);
    const lb = (layout as unknown as { blocks: import('../../layout/typesetter').LaidOutBlock[] }).blocks.filter((b) => b.block.kind === 'text');
    const [lower, small, upper] = lb.map((b) => b.paragraph!.getMaxIntrinsicWidth());
    expect(small).toBeGreaterThan(lower);
    expect(small).toBeLessThan(upper);
    expect(blockText(lb[1].block as TextBlock)).toBe('quiet harbour town');
    expect(e.accessibilityOnPage(0, 0).find((i) => i.text === 'quiet harbour town' && i.y > lb[0].height)).toBeDefined();
  });
});
