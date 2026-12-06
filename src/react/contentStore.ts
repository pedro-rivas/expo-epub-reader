/**
 * Persistent store for serialized chapter content (see content/serialize.ts), in the
 * app's cache directory (the OS may clear it; entries are rebuilt on demand).
 * Uses expo-file-system when installed (optional peer dependency); otherwise no store.
 */
export interface ContentStore {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
}

interface FsFile {
  exists: boolean;
  name: string;
  size: number;
  modificationTime: number | null;
  text(): Promise<string>;
  create(options?: object): void;
  write(content: string): unknown;
  delete(): void;
}

interface FsDirectory {
  exists: boolean;
  create(options?: object): void;
  list(): unknown[];
  delete(): void;
}

export interface FsModule {
  File: new (...parts: unknown[]) => FsFile;
  Directory: new (...parts: unknown[]) => FsDirectory;
  Paths: { cache: unknown };
}

/** FNV-1a, 32-bit, hex. */
export function hashKey(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** Default size cap of the on-disk content cache. */
export const DEFAULT_CONTENT_CACHE_BYTES = 64 * 1024 * 1024;

const DIR_NAME = 'epub-reader-content';
let maxBytes = DEFAULT_CONTENT_CACHE_BYTES;
type DiskStore = ContentStore & { evict(): void; clear(): void };
let shared: DiskStore | null | undefined;

/**
 * Size cap for the on-disk content cache (bytes; 0 disables writing). When a write takes
 * the cache over the cap, the least recently used chapters are removed until it is at
 * 80% of the cap. Defaults to 64 MB, roughly 30 long novels.
 */
export function setContentCacheLimit(bytes: number): void {
  maxBytes = Math.max(0, bytes);
  shared?.evict();
}

/** Delete every cached chapter (e.g. from a "clear cache" setting). */
export function clearContentCache(): void {
  diskContentStore();
  shared?.clear();
}

/** The on-disk store, or null when expo-file-system isn't available. */
export function diskContentStore(): ContentStore | null {
  if (shared !== undefined) return shared;
  try {
    shared = createDiskStore(require('expo-file-system') as FsModule);
  } catch {
    shared = null;
  }
  return shared;
}

/** @internal Exported for tests (pass a fake file system). */
export function createDiskStore(fs: FsModule): DiskStore {
  const dir = () => {
    const d = new fs.Directory(fs.Paths.cache, DIR_NAME);
    if (!d.exists) d.create({ intermediates: true, idempotent: true });
    return d;
  };
  const fileName = (key: string) => `${hashKey(key)}-${key.length}.json`;
  // name → {bytes, last use}; built from the directory listing on first use, then kept
  // in memory (last use starts as the file's modification time).
  let index: Map<string, { bytes: number; used: number }> | null = null;
  let total = 0;
  const load = () => {
    if (index) return index;
    index = new Map();
    total = 0;
    try {
      for (const entry of dir().list()) {
        if (!(entry instanceof fs.File)) continue;
        const f = entry as FsFile;
        index.set(f.name, { bytes: f.size, used: f.modificationTime ?? 0 });
        total += f.size;
      }
    } catch {
      // unreadable directory: start empty
    }
    return index;
  };
  let clock = Date.now();
  const tick = () => (clock = Math.max(clock + 1, Date.now()));
  const evict = (keep?: string) => {
    const idx = load();
    if (total <= maxBytes) return;
    const target = maxBytes * 0.8;
    const d = dir();
    for (const [name, e] of [...idx].sort((a, b) => a[1].used - b[1].used)) {
      if (total <= target) break;
      if (name === keep) continue;
      try {
        new fs.File(d, name).delete();
      } catch {
        // already gone
      }
      idx.delete(name);
      total -= e.bytes;
    }
  };
  return {
    async get(key) {
      try {
        const name = fileName(key);
        const f = new fs.File(dir(), name);
        if (!f.exists) return undefined;
        const text = await f.text();
        const e = load().get(name);
        if (e) e.used = tick();
        return text;
      } catch {
        return undefined;
      }
    },
    async set(key, value) {
      if (maxBytes === 0) return;
      try {
        const name = fileName(key);
        const f = new fs.File(dir(), name);
        if (!f.exists) f.create({ overwrite: true });
        await f.write(value);
        const idx = load();
        total -= idx.get(name)?.bytes ?? 0;
        const bytes = f.size || value.length;
        idx.set(name, { bytes, used: tick() });
        total += bytes;
        evict(name);
      } catch {
        // a full disk or a missing permission only disables caching
      }
    },
    evict: () => evict(),
    clear() {
      try {
        const d = new fs.Directory(fs.Paths.cache, DIR_NAME);
        if (d.exists) d.delete();
      } catch {
        // nothing to clear
      }
      index = new Map();
      total = 0;
    },
  };
}

/** In-memory store (tests, or when no file system is available). */
export function memoryContentStore(): ContentStore {
  const m = new Map<string, string>();
  return {
    get: async (k) => m.get(k),
    set: async (k, v) => {
      m.set(k, v);
    },
  };
}
