/**
 * Pictures on a dark page, drawn with real Skia (CanvasKit) and read back pixel by pixel: the
 * book's rules for `prefers-color-scheme: dark` decide what happens to a black drawing.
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

/** A black square in the middle of nothing (CanvasKit can't encode a PNG under Node). */
function drawing(size: number): Uint8Array {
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
  const rows = new Uint8Array(size * (1 + size * 4));
  const inside = (n: number) => n >= size / 4 && n < (size * 3) / 4;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (inside(x) && inside(y)) rows[y * (1 + size * 4) + 1 + x * 4 + 3] = 255;
  const ihdr = new Uint8Array([...u32(size), ...u32(size), 8, 6, 0, 0, 0]);
  return new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', ihdr), ...chunk('IDAT', zlibSync(rows)), ...chunk('IEND', new Uint8Array())]);
}

const CSS = `img.black { background: #fff !important }
  @media all and (prefers-color-scheme: dark){
    @supports(filter: invert(100%)){
      img.black{ filter: invert(100%); }
      img.black.realistic{ background: currentColor; filter: none; }
    }
  }`;

(FONT ? describe : describe.skip)('pictures on a dark page', () => {
  const tf = FONT ? Skia.Typeface.MakeFromData(Skia.Data.fromBytes(new Uint8Array(fs.readFileSync(FONT))))! : null;
  const provider = Skia.TypefaceFontProvider.Make();
  if (tf) for (const family of ['serif', 'sans-serif', 'monospace']) provider.registerFont(tf, family);
  const engines: InstanceType<typeof ReaderEngine>[] = [];
  afterAll(() => engines.forEach((e) => e.dispose()));

  /** The colours of the drawing's middle and of the picture's empty corner, on a page of this theme. */
  async function shown(className: string, theme: EngineOptions['theme'], store = memoryContentStore()) {
    const files = unzipSync(makeEpub({ version: '3.0', withNav: true }));
    files['OEBPS/Images/pic.png'] = drawing(100);
    files['OEBPS/Text/ch1.xhtml'] = strToU8(chapterXhtml('One', `<p>Hello.</p><img class="${className}" src="../Images/pic.png" alt=""/>`).replace('</head>', `<style>${CSS}</style></head>`));
    const e = new ReaderEngine(await Book.open(zipSync(files)), { theme, width: 400, height: 600, fontProvider: provider, experiments: { layoutMode: 'sync' } });
    e.store = store;
    engines.push(e);
    const layout = await e.layout(0);
    const slice = layout.pages[0].slices.find((s) => layout.blocks[s.block].block.kind === 'image')!;
    const block = layout.blocks[slice.block];
    const surface = Skia.Surface.MakeOffscreen(400, 600)!;
    const canvas = surface.getCanvas();
    canvas.clear(Skia.Color(theme.backgroundColor));
    layout.paintPage(canvas, 0);
    const pixels = (await surface.makeImageSnapshot().readPixels())!;
    const at = (dx: number, dy: number) => {
      const x = Math.round(theme.margins.left + block.x + block.imageWidth! * dx);
      const y = Math.round(theme.margins.top + slice.y + block.imageHeight! * dy);
      return [0, 1, 2].map((c) => pixels[(y * 400 + x) * 4 + c]);
    };
    return { line: at(0.5, 0.5), empty: at(0.1, 0.1) };
  }
  const page = [0x12, 0x12, 0x12]; // darkTheme's
  const text = [0xd8, 0xd8, 0xd8];
  const black = [0, 0, 0];
  const white = [255, 255, 255];

  it('inverts a black drawing when the book asks for it', async () => {
    expect(await shown('black', darkTheme)).toEqual({ line: white, empty: page });
  });
  it('puts a sheet behind one that inverting would spoil', async () => {
    expect(await shown('black realistic', darkTheme)).toEqual({ line: black, empty: text });
  });
  it('leaves the others, and light pages, as they are', async () => {
    expect(await shown('plain', darkTheme)).toEqual({ line: black, empty: page });
    expect(await shown('black', lightTheme)).toEqual({ line: black, empty: white });
    expect(await shown('black realistic', lightTheme)).toEqual({ line: black, empty: white });
  });
  it('remembers it in the content cache, for every theme', async () => {
    const store = memoryContentStore();
    expect((await shown('black', lightTheme, store)).line).toEqual(black);
    expect((await shown('black', darkTheme, store)).line).toEqual(white);
  });
});
