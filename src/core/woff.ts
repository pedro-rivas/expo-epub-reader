/**
 * Web fonts (WOFF and WOFF2) → plain TrueType/OpenType (sfnt) data, which Skia can load.
 *
 * - WOFF 1 (https://www.w3.org/TR/WOFF/): each table is zlib-compressed (or stored).
 * - WOFF 2 (https://www.w3.org/TR/WOFF2/): all tables in one Brotli stream; `glyf`/`loca`
 *   (and optionally `hmtx`) are stored in a transformed form that is rebuilt here.
 *   Font collections (`ttcf`) are not supported.
 *
 * Pure JS (no WebAssembly, which Hermes lacks). Returns null for anything else or for a
 * broken file, so the caller can try the font's next `src`.
 */
import { unzlibSync } from 'fflate';

/** Google's pure-JS Brotli decoder (brotli@1.3.3, Apache-2.0); `outputSize` is the exact size when known. */
const brotliDecompress = require('brotli/decompress') as (input: Uint8Array, outputSize?: number) => Uint8Array;

export type WebFontFormat = 'woff' | 'woff2';

/** The web font format of a font file (by its signature), or null for sfnt and anything else. */
export function webFontFormat(bytes: Uint8Array): WebFontFormat | null {
  if (bytes.length < 4) return null;
  const sig = tagAt(bytes, 0);
  return sig === 'wOFF' ? 'woff' : sig === 'wOF2' ? 'woff2' : null;
}

/** sfnt data for a WOFF or WOFF2 font; null when it isn't one, or can't be decoded. */
export function sfntFromWebFont(bytes: Uint8Array): Uint8Array | null {
  try {
    const format = webFontFormat(bytes);
    if (format === 'woff') return woff1(bytes);
    if (format === 'woff2') return woff2(bytes);
  } catch {
    // a broken web font: the caller tries the next source
  }
  return null;
}

// ---------------------------------------------------------------- sfnt output --

interface Table {
  tag: string;
  data: Uint8Array;
}

function tagAt(b: Uint8Array, o: number): string {
  return String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
}

function u16(b: Uint8Array, o: number): number {
  return (b[o] << 8) | b[o + 1];
}

function u32(b: Uint8Array, o: number): number {
  return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
}

function checksum(b: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < b.length; i += 4) {
    sum = (sum + (((b[i] << 24) | ((b[i + 1] ?? 0) << 16) | ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0)) >>> 0)) >>> 0;
  }
  return sum;
}

/** An sfnt file from its tables: sorted table records, 4-byte aligned tables, checksums. */
function buildSfnt(flavor: number, tables: Table[]): Uint8Array {
  const sorted = [...tables].sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
  const n = sorted.length;
  let size = 12 + 16 * n;
  for (const t of sorted) size += (t.data.length + 3) & ~3;
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  const pow = 2 ** Math.floor(Math.log2(Math.max(1, n)));
  view.setUint32(0, flavor);
  view.setUint16(4, n);
  view.setUint16(6, pow * 16);
  view.setUint16(8, Math.log2(pow));
  view.setUint16(10, n * 16 - pow * 16);
  let offset = 12 + 16 * n;
  let headOffset = -1;
  sorted.forEach((t, i) => {
    const rec = 12 + 16 * i;
    if (t.tag === 'head' && t.data.length >= 12) {
      // checkSumAdjustment is computed over the whole font with it set to 0
      t.data = new Uint8Array(t.data);
      t.data.fill(0, 8, 12);
      headOffset = offset;
    }
    for (let k = 0; k < 4; k++) out[rec + k] = t.tag.charCodeAt(k);
    view.setUint32(rec + 4, checksum(t.data));
    view.setUint32(rec + 8, offset);
    view.setUint32(rec + 12, t.data.length);
    out.set(t.data, offset);
    offset += (t.data.length + 3) & ~3;
  });
  if (headOffset >= 0) view.setUint32(headOffset + 8, (0xb1b0afba - checksum(out)) >>> 0);
  return out;
}

// ---------------------------------------------------------------- WOFF 1 --

function woff1(b: Uint8Array): Uint8Array {
  const flavor = u32(b, 4);
  const numTables = u16(b, 12);
  const tables: Table[] = [];
  for (let i = 0; i < numTables; i++) {
    const e = 44 + 20 * i;
    const offset = u32(b, e + 4);
    const compLength = u32(b, e + 8);
    const origLength = u32(b, e + 12);
    const raw = b.subarray(offset, offset + compLength);
    const data = compLength < origLength ? unzlibSync(raw) : raw;
    if (data.length !== origLength) throw new Error('woff: bad table length');
    tables.push({ tag: tagAt(b, e), data });
  }
  return buildSfnt(flavor, tables);
}

// ---------------------------------------------------------------- WOFF 2 --

const KNOWN_TAGS = [
  'cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT',
  'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH',
  'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar',
  'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop', 'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill',
];

/** A forward reader over a byte stream. */
class Reader {
  pos = 0;
  constructor(
    readonly b: Uint8Array,
    readonly end = b.length,
  ) {}

  private need(n: number): void {
    if (this.pos + n > this.end) throw new Error('woff2: truncated');
  }

  u8(): number {
    this.need(1);
    return this.b[this.pos++];
  }

  u16(): number {
    this.need(2);
    const v = u16(this.b, this.pos);
    this.pos += 2;
    return v;
  }

  i16(): number {
    const v = this.u16();
    return v & 0x8000 ? v - 0x10000 : v;
  }

  u32(): number {
    this.need(4);
    const v = u32(this.b, this.pos);
    this.pos += 4;
    return v;
  }

  bytes(n: number): Uint8Array {
    this.need(n);
    const v = this.b.subarray(this.pos, this.pos + n);
    this.pos += n;
    return v;
  }

  /** UIntBase128: up to 5 bytes, 7 bits each, no leading zeros. */
  base128(): number {
    let v = 0;
    for (let i = 0; i < 5; i++) {
      const byte = this.u8();
      if (i === 0 && byte === 0x80) throw new Error('woff2: bad UIntBase128');
      v = v * 128 + (byte & 0x7f);
      if (!(byte & 0x80)) return v;
    }
    throw new Error('woff2: bad UIntBase128');
  }

  /** 255UInt16. */
  u255(): number {
    const code = this.u8();
    if (code === 253) return this.u16();
    if (code === 255) return this.u8() + 253;
    if (code === 254) return this.u8() + 506;
    return code;
  }
}

interface Woff2Entry {
  tag: string;
  origLength: number;
  /** Bytes in the decompressed stream (the transformed length when transformed). */
  length: number;
  transformed: boolean;
}

function woff2(b: Uint8Array): Uint8Array {
  const r = new Reader(b);
  r.pos = 4;
  const flavor = r.u32();
  if (flavor === 0x74746366) throw new Error('woff2: font collections are not supported'); // 'ttcf'
  r.u32(); // length
  const numTables = r.u16();
  r.u16(); // reserved
  r.u32(); // totalSfntSize
  const totalCompressedSize = r.u32();
  r.pos = 48; // version, metadata and private blocks
  const entries: Woff2Entry[] = [];
  for (let i = 0; i < numTables; i++) {
    const flags = r.u8();
    const tag = (flags & 63) === 63 ? tagAt(r.bytes(4), 0) : KNOWN_TAGS[flags & 63];
    const version = (flags >> 6) & 3;
    const origLength = r.base128();
    // glyf and loca are transformed unless version 3; other tables only with version 1 (hmtx)
    const transformed = tag === 'glyf' || tag === 'loca' ? version === 0 : version !== 0;
    if (transformed && tag !== 'glyf' && tag !== 'loca' && tag !== 'hmtx') throw new Error(`woff2: unknown transform of ${tag}`);
    const length = transformed ? r.base128() : origLength;
    entries.push({ tag, origLength, length, transformed });
  }
  const total = entries.reduce((n, e) => n + e.length, 0);
  const stream = brotliDecompress(b.subarray(r.pos, r.pos + totalCompressedSize), total);
  if (stream.length < total) throw new Error('woff2: short stream');

  const data = new Map<string, Uint8Array>();
  let offset = 0;
  for (const e of entries) {
    data.set(e.tag, stream.subarray(offset, offset + e.length));
    offset += e.length;
  }
  const tables: Table[] = [];
  const glyf = entries.find((e) => e.tag === 'glyf');
  let xMins: Int16Array | null = null;
  if (glyf?.transformed) {
    const rebuilt = rebuildGlyf(data.get('glyf')!);
    xMins = rebuilt.xMins;
    tables.push({ tag: 'glyf', data: rebuilt.glyf }, { tag: 'loca', data: rebuilt.loca });
    const head = data.get('head');
    if (head && head.length >= 54) {
      const copy = new Uint8Array(head);
      copy[50] = 0;
      copy[51] = rebuilt.indexFormat;
      data.set('head', copy);
    }
  }
  for (const e of entries) {
    if (e.transformed && (e.tag === 'glyf' || e.tag === 'loca')) continue;
    if (e.transformed && e.tag === 'hmtx') {
      tables.push({ tag: 'hmtx', data: rebuildHmtx(data.get('hmtx')!, data, xMins) });
      continue;
    }
    tables.push({ tag: e.tag, data: data.get(e.tag)! });
  }
  return buildSfnt(flavor, tables);
}

// ---------------------------------------------------------------- glyf / loca --

/** Composite glyph flags. */
const ARG_1_AND_2_ARE_WORDS = 0x0001;
const WE_HAVE_A_SCALE = 0x0008;
const MORE_COMPONENTS = 0x0020;
const WE_HAVE_AN_X_AND_Y_SCALE = 0x0040;
const WE_HAVE_A_TWO_BY_TWO = 0x0080;
const WE_HAVE_INSTRUCTIONS = 0x0100;

/** A growable byte buffer. */
class Writer {
  buf = new Uint8Array(1024);
  pos = 0;

  private room(n: number): void {
    if (this.pos + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.pos + n) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf.subarray(0, this.pos));
    this.buf = next;
  }

  u8(v: number): void {
    this.room(1);
    this.buf[this.pos++] = v & 0xff;
  }

  u16(v: number): void {
    this.room(2);
    this.buf[this.pos++] = (v >> 8) & 0xff;
    this.buf[this.pos++] = v & 0xff;
  }

  u32(v: number): void {
    this.u16((v >>> 16) & 0xffff);
    this.u16(v & 0xffff);
  }

  bytes(b: Uint8Array): void {
    this.room(b.length);
    this.buf.set(b, this.pos);
    this.pos += b.length;
  }

  align4(): void {
    while (this.pos & 3) this.u8(0);
  }

  result(): Uint8Array {
    return this.buf.slice(0, this.pos);
  }
}

/** The transformed `glyf` table → `glyf`, `loca`, and each glyph's xMin (for `hmtx`). */
function rebuildGlyf(t: Uint8Array): { glyf: Uint8Array; loca: Uint8Array; indexFormat: number; xMins: Int16Array } {
  const h = new Reader(t);
  h.u16(); // reserved
  const optionFlags = h.u16();
  const numGlyphs = h.u16();
  const indexFormat = h.u16();
  const sizes = Array.from({ length: 7 }, () => h.u32());
  let at = h.pos;
  const sub = (size: number) => {
    const s = new Reader(t, at + size);
    s.pos = at;
    at += size;
    if (at > t.length) throw new Error('woff2: truncated glyf');
    return s;
  };
  const nContours = sub(sizes[0]);
  const nPoints = sub(sizes[1]);
  const flagStream = sub(sizes[2]);
  const glyphStream = sub(sizes[3]);
  const composite = sub(sizes[4]);
  const bbox = sub(sizes[5]);
  const instructions = sub(sizes[6]);
  const overlap = optionFlags & 1 ? t.subarray(at, at + ((numGlyphs + 7) >> 3)) : null;
  const bboxBitmap = bbox.bytes(4 * ((numGlyphs + 31) >> 5));

  const glyf = new Writer();
  const offsets = new Uint32Array(numGlyphs + 1);
  const xMins = new Int16Array(numGlyphs);
  for (let g = 0; g < numGlyphs; g++) {
    offsets[g] = glyf.pos;
    const explicitBbox = (bboxBitmap[g >> 3] & (0x80 >> (g & 7))) !== 0;
    const contours = nContours.i16();
    if (contours === 0) {
      if (explicitBbox) throw new Error('woff2: bbox for an empty glyph');
      continue;
    }
    if (contours < 0) {
      // composite: its components as stored, then its instructions
      if (!explicitBbox) throw new Error('woff2: composite glyph without bbox');
      const box = [bbox.i16(), bbox.i16(), bbox.i16(), bbox.i16()];
      xMins[g] = box[0];
      const start = composite.pos;
      let haveInstructions = false;
      for (let more = true; more; ) {
        const flags = composite.u16();
        haveInstructions ||= (flags & WE_HAVE_INSTRUCTIONS) !== 0;
        let size = 2 + (flags & ARG_1_AND_2_ARE_WORDS ? 4 : 2);
        if (flags & WE_HAVE_A_SCALE) size += 2;
        else if (flags & WE_HAVE_AN_X_AND_Y_SCALE) size += 4;
        else if (flags & WE_HAVE_A_TWO_BY_TWO) size += 8;
        composite.bytes(size);
        more = (flags & MORE_COMPONENTS) !== 0;
      }
      glyf.u16(0xffff);
      for (const v of box) glyf.u16(v & 0xffff);
      glyf.bytes(t.subarray(start, composite.pos));
      if (haveInstructions) {
        const n = glyphStream.u255();
        glyf.u16(n);
        glyf.bytes(instructions.bytes(n));
      }
      glyf.align4();
      continue;
    }
    // simple: contour ends, points from the flag and triplet streams, instructions
    const endPts: number[] = [];
    let total = 0;
    for (let c = 0; c < contours; c++) {
      total += nPoints.u255();
      endPts.push(total - 1);
    }
    const xs = new Int32Array(total);
    const ys = new Int32Array(total);
    const onCurve = new Uint8Array(total);
    let x = 0;
    let y = 0;
    for (let p = 0; p < total; p++) {
      const raw = flagStream.u8();
      onCurve[p] = raw & 0x80 ? 0 : 1;
      const [dx, dy] = triplet(raw & 0x7f, glyphStream);
      x += dx;
      y += dy;
      xs[p] = x;
      ys[p] = y;
    }
    const instructionLength = glyphStream.u255();
    let box: number[];
    if (explicitBbox) box = [bbox.i16(), bbox.i16(), bbox.i16(), bbox.i16()];
    else if (total) {
      let x0 = xs[0];
      let y0 = ys[0];
      let x1 = xs[0];
      let y1 = ys[0];
      for (let p = 1; p < total; p++) {
        x0 = Math.min(x0, xs[p]);
        x1 = Math.max(x1, xs[p]);
        y0 = Math.min(y0, ys[p]);
        y1 = Math.max(y1, ys[p]);
      }
      box = [x0, y0, x1, y1];
    } else box = [0, 0, 0, 0];
    xMins[g] = box[0];
    glyf.u16(contours);
    for (const v of box) glyf.u16(v & 0xffff);
    for (const e of endPts) glyf.u16(e);
    glyf.u16(instructionLength);
    glyf.bytes(instructions.bytes(instructionLength));
    // flags (one per point, no repeats) then the x and y deltas, short where they fit
    const overlapFirst = overlap && overlap[g >> 3] & (0x80 >> (g & 7)) ? 0x40 : 0;
    const dxs: number[] = [];
    const dys: number[] = [];
    for (let p = 0; p < total; p++) {
      const dx = xs[p] - (p ? xs[p - 1] : 0);
      const dy = ys[p] - (p ? ys[p - 1] : 0);
      let flag = onCurve[p] | (p === 0 ? overlapFirst : 0);
      if (dx === 0) flag |= 0x10;
      else if (Math.abs(dx) < 256) flag |= 0x02 | (dx > 0 ? 0x10 : 0);
      if (dy === 0) flag |= 0x20;
      else if (Math.abs(dy) < 256) flag |= 0x04 | (dy > 0 ? 0x20 : 0);
      glyf.u8(flag);
      dxs.push(dx);
      dys.push(dy);
    }
    for (const dx of dxs) {
      if (dx === 0) continue;
      if (Math.abs(dx) < 256) glyf.u8(Math.abs(dx));
      else glyf.u16(dx & 0xffff);
    }
    for (const dy of dys) {
      if (dy === 0) continue;
      if (Math.abs(dy) < 256) glyf.u8(Math.abs(dy));
      else glyf.u16(dy & 0xffff);
    }
    glyf.align4();
  }
  offsets[numGlyphs] = glyf.pos;
  const loca = new Writer();
  for (const o of offsets) {
    if (indexFormat) loca.u32(o);
    else loca.u16(o >> 1);
  }
  return { glyf: glyf.result(), loca: loca.result(), indexFormat, xMins };
}

/** One point's (dx, dy) from its flag and the glyph stream (WOFF2 triplet encoding). */
function triplet(flag: number, s: Reader): [number, number] {
  const sign = (f: number, v: number) => (f & 1 ? v : -v);
  if (flag < 10) return [0, sign(flag, ((flag & 14) << 7) + s.u8())];
  if (flag < 20) return [sign(flag, (((flag - 10) & 14) << 7) + s.u8()), 0];
  if (flag < 84) {
    const b0 = flag - 20;
    const b1 = s.u8();
    return [sign(flag, 1 + (b0 & 0x30) + (b1 >> 4)), sign(flag >> 1, 1 + ((b0 & 0x0c) << 2) + (b1 & 0x0f))];
  }
  if (flag < 120) {
    const b0 = flag - 84;
    const dx = sign(flag, 1 + (Math.floor(b0 / 12) << 8) + s.u8());
    return [dx, sign(flag >> 1, 1 + (((b0 % 12) >> 2) << 8) + s.u8())];
  }
  if (flag < 124) {
    const b0 = s.u8();
    const b1 = s.u8();
    const b2 = s.u8();
    return [sign(flag, (b0 << 4) + (b1 >> 4)), sign(flag >> 1, ((b1 & 0x0f) << 8) + b2)];
  }
  const b0 = s.u8();
  const b1 = s.u8();
  const b2 = s.u8();
  const b3 = s.u8();
  return [sign(flag, (b0 << 8) + b1), sign(flag >> 1, (b2 << 8) + b3)];
}

// ---------------------------------------------------------------- hmtx --

/** The transformed `hmtx`: left side bearings left out are the glyphs' xMin. */
function rebuildHmtx(t: Uint8Array, data: Map<string, Uint8Array>, xMins: Int16Array | null): Uint8Array {
  const hhea = data.get('hhea');
  const maxp = data.get('maxp');
  if (!hhea || !maxp || !xMins) throw new Error('woff2: hmtx transform without glyf');
  const numHMetrics = u16(hhea, 34);
  const numGlyphs = u16(maxp, 4);
  const r = new Reader(t);
  const flags = r.u8();
  const advances = Array.from({ length: numHMetrics }, () => r.u16());
  const lsbs = Array.from({ length: numHMetrics }, (_, i) => (flags & 1 ? xMins[i] : r.i16()));
  const rest = Array.from({ length: Math.max(0, numGlyphs - numHMetrics) }, (_, i) => (flags & 2 ? xMins[numHMetrics + i] : r.i16()));
  const w = new Writer();
  for (let i = 0; i < numHMetrics; i++) {
    w.u16(advances[i]);
    w.u16(lsbs[i] & 0xffff);
  }
  for (const v of rest) w.u16(v & 0xffff);
  return w.result();
}
