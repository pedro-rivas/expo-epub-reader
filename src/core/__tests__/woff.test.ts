/**
 * WOFF and WOFF2 → sfnt, checked against the TrueType font they were made from
 * (internal/fonts/make-test-fonts.py) and loaded with real Skia (CanvasKit).
 *
 * @jest-environment ./internal/jest/skia-env.js
 */
import * as fs from 'fs';
import * as path from 'path';

import { sfntFromWebFont, webFontFormat } from '../woff';

jest.mock('react-native', () => ({ Platform: { OS: 'web', select: (o: Record<string, unknown>) => o.default } }));
require('react-native-skia/jestSetup.js');
const { Skia } = require('react-native-skia') as typeof import('react-native-skia');

const fixture = (name: string) => new Uint8Array(fs.readFileSync(path.join(__dirname, '..', '__fixtures__', 'fonts', name)));
const TTF = fixture('test.ttf');

/** The tables of an sfnt, by tag. */
function tables(b: Uint8Array): Map<string, Uint8Array> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out = new Map<string, Uint8Array>();
  for (let i = 0; i < v.getUint16(4); i++) {
    const r = 12 + 16 * i;
    const tag = String.fromCharCode(b[r], b[r + 1], b[r + 2], b[r + 3]);
    out.set(tag, b.subarray(v.getUint32(r + 8), v.getUint32(r + 8) + v.getUint32(r + 12)));
  }
  return out;
}

/** Each glyph's outline as plain data (points, flags, instructions, components). */
function glyphs(font: Uint8Array): unknown[] {
  const t = tables(font);
  const head = t.get('head')!;
  const long = new DataView(head.buffer, head.byteOffset).getInt16(50) === 1;
  const loca = t.get('loca')!;
  const glyf = t.get('glyf')!;
  const lv = new DataView(loca.buffer, loca.byteOffset, loca.byteLength);
  const n = loca.length / (long ? 4 : 2) - 1;
  const at = (i: number) => (long ? lv.getUint32(i * 4) : lv.getUint16(i * 2) * 2);
  const out: unknown[] = [];
  for (let g = 0; g < n; g++) {
    const start = at(g);
    const end = at(g + 1);
    if (start === end) {
      out.push(null);
      continue;
    }
    const v = new DataView(glyf.buffer, glyf.byteOffset + start, end - start);
    const contours = v.getInt16(0);
    const bbox = [v.getInt16(2), v.getInt16(4), v.getInt16(6), v.getInt16(8)];
    if (contours < 0) {
      // components up to the end of the last one, then instructions
      let p = 10;
      for (let more = true; more; ) {
        const flags = v.getUint16(p);
        p += 4 + (flags & 1 ? 4 : 2) + (flags & 8 ? 2 : flags & 0x40 ? 4 : flags & 0x80 ? 8 : 0);
        more = (flags & 0x20) !== 0;
      }
      out.push({ bbox, components: Array.from(new Uint8Array(glyf.buffer, glyf.byteOffset + start + 10, p - 10)) });
      continue;
    }
    const endPts = Array.from({ length: contours }, (_, i) => v.getUint16(10 + 2 * i));
    let p = 10 + 2 * contours;
    const insLen = v.getUint16(p);
    const instructions = Array.from(new Uint8Array(glyf.buffer, glyf.byteOffset + start + p + 2, insLen));
    p += 2 + insLen;
    const count = contours ? endPts[contours - 1] + 1 : 0;
    const flags: number[] = [];
    while (flags.length < count) {
      const f = v.getUint8(p++);
      flags.push(f);
      if (f & 8) for (let r = v.getUint8(p++); r > 0; r--) flags.push(f);
    }
    const coords = (shortBit: number, sameBit: number) => {
      let c = 0;
      return flags.map((f) => {
        if (f & shortBit) c += f & sameBit ? v.getUint8(p++) : -v.getUint8(p++);
        else if (!(f & sameBit)) {
          c += v.getInt16(p);
          p += 2;
        }
        return c;
      });
    };
    const xs = coords(2, 0x10);
    const ys = coords(4, 0x20);
    out.push({ bbox, endPts, instructions, onCurve: flags.map((f) => f & 1), overlap: flags[0] & 0x40, xs, ys });
  }
  return out;
}

function widths(font: Uint8Array): number[] {
  const tf = Skia.Typeface.MakeFromData(Skia.Data.fromBytes(font));
  expect(tf).not.toBeNull();
  const f = Skia.Font(tf!, 100);
  return Array.from(f.getGlyphWidths(f.getGlyphIDs('ABC ')));
}

describe('web fonts', () => {
  it('knows WOFF and WOFF2 by their signature', () => {
    expect(webFontFormat(fixture('test.woff'))).toBe('woff');
    expect(webFontFormat(fixture('test.woff2'))).toBe('woff2');
    expect(webFontFormat(TTF)).toBeNull();
    expect(sfntFromWebFont(TTF)).toBeNull();
  });

  it('unpacks WOFF to the same tables', () => {
    const sfnt = sfntFromWebFont(fixture('test.woff'))!;
    const got = tables(sfnt);
    const want = tables(TTF);
    expect([...got.keys()].sort()).toEqual([...want.keys()].sort());
    for (const [tag, data] of want) {
      if (tag === 'head') expect(Array.from(got.get(tag)!.subarray(12))).toEqual(Array.from(data.subarray(12)));
      else expect(Array.from(got.get(tag)!)).toEqual(Array.from(data));
    }
    expect(widths(sfnt)).toEqual(widths(TTF));
  });

  for (const name of ['test.woff2', 'test-hmtx.woff2']) {
    it(`rebuilds ${name}: same glyphs, metrics and other tables`, () => {
      const sfnt = sfntFromWebFont(fixture(name))!;
      expect(sfnt).not.toBeNull();
      const got = tables(sfnt);
      const want = tables(TTF);
      expect([...got.keys()].sort()).toEqual([...want.keys()].sort());
      for (const [tag, data] of want) {
        if (tag === 'glyf' || tag === 'loca') continue;
        // (head: the checksum adjustment and flags differ, WOFF2 marks the font as transformed)
        if (tag === 'head') expect(Array.from(got.get(tag)!.subarray(18))).toEqual(Array.from(data.subarray(18)));
        else expect([tag, Array.from(got.get(tag)!)]).toEqual([tag, Array.from(data)]);
      }
      expect(glyphs(sfnt)).toEqual(glyphs(TTF));
      expect(widths(sfnt)).toEqual(widths(TTF));
    });
  }

  it('writes a valid sfnt: sorted table records and a whole-font checksum', () => {
    const sfnt = sfntFromWebFont(fixture('test.woff2'))!;
    const v = new DataView(sfnt.buffer, sfnt.byteOffset, sfnt.byteLength);
    const tags = [...tables(sfnt).keys()];
    expect(tags).toEqual([...tags].sort());
    let sum = 0;
    for (let i = 0; i < sfnt.length; i += 4) sum = (sum + v.getUint32(i)) >>> 0;
    expect(sum).toBe(0xb1b0afba);
  });

  it('gives null for a broken web font', () => {
    const broken = fixture('test.woff2').slice(0, 60);
    expect(sfntFromWebFont(broken)).toBeNull();
    const bad = fixture('test.woff');
    bad[44 + 8] ^= 0xff; // a table's compressed length
    expect(sfntFromWebFont(bad)).toBeNull();
  });
});
