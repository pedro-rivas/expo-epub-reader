/**
 * Zip-backed resource provider. Port of epub.js `archive.js`, using fflate instead of
 * JSZip: the central directory is indexed once, and individual entries are inflated
 * lazily on request (so a 50 MB illustrated book doesn't get fully decompressed).
 */
import { strFromU8, unzipSync } from 'fflate';

import { normalize, safeDecode, stripFragment } from './utils/path';

/** Anything that can serve book resources by archive path. */
export interface ResourceProvider {
  has(path: string): boolean;
  getBytes(path: string): Promise<Uint8Array>;
  getText(path: string): Promise<string>;
  list(): string[];
  destroy?(): void;
}

export class ResourceNotFoundError extends Error {
  constructor(public readonly path: string) {
    super(`Resource not found in EPUB: ${path}`);
    this.name = 'ResourceNotFoundError';
  }
}

export function toUint8Array(input: Uint8Array | ArrayBuffer | ArrayBufferView): Uint8Array {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
}

/** Decode bytes as text; handles UTF-8 (with/without BOM) and UTF-16 BOMs. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes.length >= 2) {
    const le = bytes[0] === 0xff && bytes[1] === 0xfe;
    const be = bytes[0] === 0xfe && bytes[1] === 0xff;
    if (le || be) {
      let out = '';
      for (let i = 2; i + 1 < bytes.length; i += 2) {
        out += String.fromCharCode(le ? bytes[i] | (bytes[i + 1] << 8) : (bytes[i] << 8) | bytes[i + 1]);
      }
      return out;
    }
  }
  const text = strFromU8(bytes);
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** Turn any href/path into the key format used by the zip index. */
export function archiveKey(path: string): string {
  return normalize(safeDecode(stripFragment(path))).replace(/^\/+/, '');
}

export class Archive implements ResourceProvider {
  private readonly data: Uint8Array;
  private readonly entries: Map<string, string>; // lower-cased key -> real zip name
  private readonly names: string[];
  private readonly cache = new Map<string, Uint8Array>();

  constructor(input: Uint8Array | ArrayBuffer) {
    this.data = toUint8Array(input);
    const names: string[] = [];
    // `filter` sees every central-directory entry; returning false skips inflation.
    unzipSync(this.data, {
      filter: (file) => {
        if (!file.name.endsWith('/')) names.push(file.name);
        return false;
      },
    });
    this.names = names;
    this.entries = new Map();
    for (const name of names) {
      this.entries.set(archiveKey(name), name);
      // Some books reference files with different case than the zip; keep a fallback.
      const lower = archiveKey(name).toLowerCase();
      if (!this.entries.has(lower)) this.entries.set(lower, name);
    }
  }

  list(): string[] {
    return [...this.names];
  }

  private realName(path: string): string | undefined {
    const key = archiveKey(path);
    return this.entries.get(key) ?? this.entries.get(key.toLowerCase());
  }

  has(path: string): boolean {
    return this.realName(path) !== undefined;
  }

  getBytesSync(path: string): Uint8Array {
    const name = this.realName(path);
    if (!name) throw new ResourceNotFoundError(path);
    const cached = this.cache.get(name);
    if (cached) return cached;
    const out = unzipSync(this.data, { filter: (f) => f.name === name });
    const bytes = out[name];
    if (!bytes) throw new ResourceNotFoundError(path);
    // Only cache small entries (markup); images are cached at the decoded-image level.
    if (bytes.length < 512 * 1024) this.cache.set(name, bytes);
    return bytes;
  }

  async getBytes(path: string): Promise<Uint8Array> {
    return this.getBytesSync(path);
  }

  async getText(path: string): Promise<string> {
    return decodeText(this.getBytesSync(path));
  }

  destroy(): void {
    this.cache.clear();
  }
}
