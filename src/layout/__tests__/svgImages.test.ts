/**
 * SVG images through the image cache and the layout. CanvasKit under jest can't decode
 * SVG (react-native-skia's web SVG needs a browser DOM), so Skia.SVG.MakeFromString is
 * stubbed: these tests check what it is given (markup, assets, fonts) and how SVG images
 * are sized on the page. Drawing is checked on devices.
 *
 * @jest-environment ./internal/jest/skia-env.js
 */

import { gzipSync, strToU8, unzipSync, zipSync } from 'fflate';
import * as fs from 'fs';

import { chapterXhtml, makeEpub } from '../../core/__fixtures__/makeEpub';
import { Book } from '../../core/book';
import { memoryContentStore } from '../../react/contentStore';
import type { SvgImage } from '../images';
import { lightTheme } from '../theme';

jest.mock('react-native', () => ({
  View: () => null,
  PixelRatio: { get: () => 1 },
  Platform: { OS: 'web', select: (o: Record<string, unknown>) => o.default },
}));
jest.mock('react-native-web/dist/exports/PixelRatio', () => ({ __esModule: true, default: { get: () => 1 } }), { virtual: true });
require('react-native-skia/jestSetup.js');

const { Skia } = require('react-native-skia') as typeof import('react-native-skia');
const { ImageCache } = require('../images') as typeof import('../images');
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

const MAP_SVG = `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="600" height="300">
  <rect width="600" height="300" fill="#eef"/><image href="cover.png" width="50" height="50"/>
</svg>`;

async function book(): Promise<Book> {
  const files = unzipSync(makeEpub({ version: '3.0', withNav: true }));
  files['OEBPS/Images/map.svg'] = strToU8(MAP_SVG);
  files['OEBPS/Text/ch1.xhtml'] = strToU8(
    chapterXhtml(
      'One',
      `<p>A map:</p><img src="../Images/map.svg" alt="map"/>
       <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 60"><circle cx="30" cy="30" r="20"/></svg><p>End.</p>`,
    ),
  );
  return Book.open(zipSync(files));
}

describe('SVG images', () => {
  let made: { markup: string; assets: Record<string, unknown> | undefined }[];
  beforeEach(() => {
    made = [];
    jest.spyOn(Skia.SVG, 'MakeFromString').mockImplementation((markup: string, _fonts?: unknown, assets?: Record<string, unknown>) => {
      made.push({ markup, assets });
      return { width: () => 0, height: () => 0, dispose: () => {} } as never;
    });
  });
  afterEach(() => jest.restoreAllMocks());

  it('decodes SVG files with the pictures they reference as assets', async () => {
    const b = await book();
    const cache = new ImageCache(b);
    const img = (await cache.load('OEBPS/Images/map.svg')) as SvgImage;
    expect(img).toMatchObject({ kind: 'svg', width: 600, height: 300 });
    expect(made).toHaveLength(1);
    expect(made[0].markup).toContain('<rect width="600"');
    // href="cover.png" resolves next to the SVG file: OEBPS/Images/cover.png
    expect(Object.keys(made[0].assets ?? {})).toEqual(['cover.png']);
    expect(made[0].assets!['cover.png']).toBeTruthy();
    // cached
    expect(await cache.load('OEBPS/Images/map.svg')).toBe(img);
    expect(made).toHaveLength(1);
  });

  it('decodes inline drawings, adding the SVG namespace when it is missing', async () => {
    const cache = new ImageCache(await book());
    const img = (await cache.loadInlineSvg('<svg viewBox="0 0 120 60"><circle r="20"/></svg>', 'OEBPS/Text/ch1.xhtml')) as SvgImage;
    expect(img).toMatchObject({ kind: 'svg', width: 120, height: 60 });
    expect(made[0].markup).toBe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 60"><circle r="20"/></svg>');
  });

  it('decodes gzipped SVG files (.svgz)', async () => {
    const files = unzipSync(makeEpub({ version: '3.0', withNav: true }));
    files['OEBPS/Images/map.svgz'] = gzipSync(strToU8(MAP_SVG));
    const cache = new ImageCache(await Book.open(zipSync(files)));
    expect(await cache.load('OEBPS/Images/map.svgz')).toMatchObject({ kind: 'svg', width: 600, height: 300 });
    expect(made[0].markup).toContain('<rect width="600"');
  });

  it('drops images that finish decoding after the cache was cleared', async () => {
    const cache = new ImageCache(await book());
    const pending = cache.load('OEBPS/Images/map.svg');
    cache.clear();
    expect(await pending).toBeNull();
    expect(cache.size).toBe(0);
    // loading again after the clear works
    expect(await cache.load('OEBPS/Images/map.svg')).toMatchObject({ kind: 'svg' });
    expect(cache.size).toBe(1);
  });

  it('cuts a raster image at a page break instead of squeezing it', () => {
    const { drawPageImage } = require('../images') as typeof import('../images');
    const rects: number[][] = [];
    const canvas = { drawImageRect: (_i: unknown, src: { height: number }, dst: { height: number }) => rects.push([src.height, dst.height]) };
    const image = { width: () => 200, height: () => 100 };
    drawPageImage(canvas as never, image as never, 0, 0, 400, 200, 50);
    // the top quarter of the box shows the top quarter of the picture
    expect(rects).toEqual([[25, 50]]);
  });

  it('gives up quietly when Skia rejects the markup', async () => {
    (Skia.SVG.MakeFromString as jest.Mock).mockReturnValue(null);
    const cache = new ImageCache(await book());
    expect(await cache.load('OEBPS/Images/map.svg')).toBeNull();
  });

  (FONT ? it : it.skip)('lays out SVG images at their intrinsic size, scaled to fit the column', async () => {
    const b = await book();
    const e = new ReaderEngine(b, { theme: lightTheme, width: 320, height: 480, fontProvider: fontProvider(), experiments: { layoutMode: 'sync' } });
    e.store = memoryContentStore();
    const layout = await e.layout(0);
    const images = layout.blocks.filter((lb) => lb.block.kind === 'image');
    expect(images).toHaveLength(2);
    const column = 320 - lightTheme.margins.left - lightTheme.margins.right;
    const [file, inline] = images;
    // 600×300 file: shrunk to the column, aspect kept
    expect(file.image).toMatchObject({ kind: 'svg' });
    expect(file.imageWidth).toBeCloseTo(column, 3);
    expect(file.imageHeight).toBeCloseTo(column / 2, 3);
    // 120×60 inline drawing: small enough to keep its size
    expect(inline.imageWidth).toBe(120);
    expect(inline.imageHeight).toBe(60);
    e.dispose();
  });
});
