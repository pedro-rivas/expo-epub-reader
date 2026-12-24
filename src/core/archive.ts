/**
 * Zip-backed resource provider. Port of epub.js `archive.js`, using fflate instead of
 * JSZip: the central directory is indexed once, and individual entries are inflated
 * lazily on request (so a 50 MB illustrated book doesn't get fully decompressed).
 */
import { inflateSync, strFromU8, unzipSync } from 'fflate';

import { EpubError } from './errors';
import { normalize, safeDecode, stripFragment } from './utils/path';

/** Anything that can serve book resources by archive path. */
export interface ResourceProvider {
  has(path: string): boolean;
  getBytes(path: string): Promise<Uint8Array>;
  getText(path: string): Promise<string>;
  list(): string[];
  destroy?(): void;
}

export class ResourceNotFoundError extends EpubError {
  constructor(public readonly path: string) {
    super('RESOURCE_NOT_FOUND', `Resource not found in EPUB: ${path}`);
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

export interface ArchiveOptions {
  /**
   * 'unzipFilter' (default): fflate `unzipSync({filter})` per entry (rescans the zip).
   * 'centralDir': read the central directory once and inflate entries in place.
   */
  index?: 'unzipFilter' | 'centralDir';
}

interface CentralEntry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  localOffset: number;
}

const u16 = (d: Uint8Array, o: number) => d[o] | (d[o + 1] << 8);
const u32 = (d: Uint8Array, o: number) => (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;

function latin1(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return s;
}

/** Parse the ZIP central directory (no ZIP64 – EPUBs are far below 4 GB). */
export function readCentralDirectory(data: Uint8Array): CentralEntry[] | null {
  const min = Math.max(0, data.length - 22 - 0xffff);
  let eocd = -1;
  for (let i = data.length - 22; i >= min; i--) {
    if (u32(data, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) return null;
  const count = u16(data, eocd + 10);
  let p = u32(data, eocd + 16);
  const out: CentralEntry[] = [];
  for (let n = 0; n < count; n++) {
    if (p + 46 > data.length || u32(data, p) !== 0x02014b50) return null;
    const flags = u16(data, p + 8);
    const nameLen = u16(data, p + 28);
    const extraLen = u16(data, p + 30);
    const commentLen = u16(data, p + 32);
    const nameBytes = data.subarray(p + 46, p + 46 + nameLen);
    out.push({
      name: flags & 0x800 ? strFromU8(nameBytes) : latin1(nameBytes),
      method: u16(data, p + 10),
      compressedSize: u32(data, p + 20),
      size: u32(data, p + 24),
      localOffset: u32(data, p + 42),
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

export class Archive implements ResourceProvider {
  private data: Uint8Array;
  private destroyed = false;
  private readonly entries: Map<string, string>; // lower-cased key -> real zip name
  private readonly names: string[];
  private readonly cache = new Map<string, Uint8Array>();
  private readonly central?: Map<string, CentralEntry>;

  constructor(input: Uint8Array | ArrayBuffer, options: ArchiveOptions = {}) {
    this.data = toUint8Array(input);
    const names: string[] = [];
    const central = options.index === 'centralDir' ? readCentralDirectory(this.data) : null;
    if (central) {
      this.central = new Map();
      for (const e of central) {
        if (e.name.endsWith('/')) continue;
        names.push(e.name);
        this.central.set(e.name, e);
      }
    } else {
      try {
        // `filter` sees every central-directory entry; returning false skips inflation.
        unzipSync(this.data, {
          filter: (file) => {
            if (!file.name.endsWith('/')) names.push(file.name);
            return false;
          },
        });
      } catch (e) {
        throw new EpubError('INVALID_ARCHIVE', 'Not a valid EPUB: the file is not a readable zip archive', { cause: e });
      }
    }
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

  private inflateEntry(entry: CentralEntry): Uint8Array | undefined {
    const d = this.data;
    const lo = entry.localOffset;
    if (u32(d, lo) !== 0x04034b50) return undefined;
    const start = lo + 30 + u16(d, lo + 26) + u16(d, lo + 28);
    const raw = d.subarray(start, start + entry.compressedSize);
    if (entry.method === 0) return raw.slice();
    if (entry.method === 8) return inflateSync(raw, { out: new Uint8Array(entry.size) });
    return undefined;
  }

  getBytesSync(path: string): Uint8Array {
    if (this.destroyed) throw new EpubError('BOOK_CLOSED', `The book was closed: ${path} can't be read`);
    const name = this.realName(path);
    if (!name) throw new ResourceNotFoundError(path);
    const cached = this.cache.get(name);
    if (cached) return cached;
    let bytes: Uint8Array | undefined;
    try {
      const entry = this.central?.get(name);
      if (entry) bytes = this.inflateEntry(entry);
      if (!bytes) bytes = unzipSync(this.data, { filter: (f) => f.name === name })[name];
    } catch (e) {
      throw new EpubError('INVALID_ARCHIVE', `Not a valid EPUB: ${path} is corrupt in the zip archive`, { cause: e });
    }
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

  /** Lets go of the file: whatever still points at the closed book doesn't keep it in memory. */
  destroy(): void {
    this.destroyed = true;
    this.cache.clear();
    this.data = new Uint8Array(0);
  }
}
