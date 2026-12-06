/**
 * Embedded font de-obfuscation. EPUBs often "obfuscate" their fonts so they can't be
 * copied out of the book trivially (this is not DRM): the first bytes are XOR-ed with a key
 * derived from the book's unique identifier. Both schemes are symmetric.
 *
 * - IDPF (http://www.idpf.org/2008/embedding): key = SHA-1 of the identifier with
 *   whitespace removed; the first 1040 bytes are XOR-ed with the 20-byte key.
 * - Adobe (http://ns.adobe.com/pdf/enc#RC): key = the identifier's UUID (16 bytes); the
 *   first 1024 bytes are XOR-ed.
 */

export type FontObfuscation = 'idpf' | 'adobe';

export const OBFUSCATION_ALGORITHMS: Record<string, FontObfuscation> = {
  'http://www.idpf.org/2008/embedding': 'idpf',
  'http://ns.adobe.com/pdf/enc#RC': 'adobe',
};

/** Undo (or apply) font obfuscation. Returns a new array. */
export function deobfuscateFont(bytes: Uint8Array, algorithm: FontObfuscation, identifier: string): Uint8Array {
  const key = algorithm === 'idpf' ? idpfKey(identifier) : adobeKey(identifier);
  if (!key.length) return bytes;
  const out = new Uint8Array(bytes);
  const n = Math.min(out.length, algorithm === 'idpf' ? 1040 : 1024);
  for (let i = 0; i < n; i++) out[i] ^= key[i % key.length];
  return out;
}

function idpfKey(identifier: string): Uint8Array {
  return sha1(utf8(identifier.replace(/[ \u0009\u000d\u000a]/g, '')));
}

function adobeKey(identifier: string): Uint8Array {
  const hex = identifier
    .replace(/^urn:uuid:/i, '')
    .replace(/[^0-9a-f]/gi, '')
    .slice(0, 32);
  if (hex.length !== 32) return new Uint8Array(0);
  const key = new Uint8Array(16);
  for (let i = 0; i < 16; i++) key[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return key;
}

function utf8(s: string): Uint8Array {
  const out: number[] = [];
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else {
      out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
  }
  return Uint8Array.from(out);
}

/** SHA-1 (only used to derive the 20-byte IDPF key). */
export function sha1(data: Uint8Array): Uint8Array {
  const ml = data.length * 8;
  const withPad = new Uint8Array(((data.length + 9 + 63) >> 6) << 6);
  withPad.set(data);
  withPad[data.length] = 0x80;
  const view = new DataView(withPad.buffer);
  view.setUint32(withPad.length - 8, Math.floor(ml / 0x100000000));
  view.setUint32(withPad.length - 4, ml >>> 0);
  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);
  for (let off = 0; off < withPad.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 80; i++) {
      const x = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16];
      w[i] = (x << 1) | (x >>> 31);
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    for (let i = 0; i < 80; i++) {
      const [f, k] =
        i < 20 ? [(b & c) | (~b & d), 0x5a827999] : i < 40 ? [b ^ c ^ d, 0x6ed9eba1] : i < 60 ? [(b & c) | (b & d) | (c & d), 0x8f1bbcdc] : [b ^ c ^ d, 0xca62c1d6];
      const t = (((a << 5) | (a >>> 27)) + f + e + k + w[i]) >>> 0;
      e = d;
      d = c;
      c = ((b << 30) | (b >>> 2)) >>> 0;
      b = a;
      a = t;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }
  const out = new Uint8Array(20);
  const ov = new DataView(out.buffer);
  [h0, h1, h2, h3, h4].forEach((h, i) => ov.setUint32(i * 4, h));
  return out;
}
