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
  text(): Promise<string>;
  create(options?: object): void;
  write(content: string): unknown;
}

interface FsModule {
  File: new (...parts: unknown[]) => FsFile;
  Directory: new (...parts: unknown[]) => { exists: boolean; create(options?: object): void };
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

let shared: ContentStore | null | undefined;

/** The on-disk store, or null when expo-file-system isn't available. */
export function diskContentStore(): ContentStore | null {
  if (shared !== undefined) return shared;
  try {
    const fs = require('expo-file-system') as FsModule;
    const dir = new fs.Directory(fs.Paths.cache, 'epub-reader-content');
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    const file = (key: string) => new fs.File(dir, `${hashKey(key)}-${key.length}.json`);
    shared = {
      async get(key) {
        try {
          const f = file(key);
          return f.exists ? await f.text() : undefined;
        } catch {
          return undefined;
        }
      },
      async set(key, value) {
        try {
          const f = file(key);
          if (!f.exists) f.create({ overwrite: true });
          await f.write(value);
        } catch {
          // a full disk or a missing permission only disables caching
        }
      },
    };
  } catch {
    shared = null;
  }
  return shared;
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
