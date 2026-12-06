/** Disk content cache: size cap, LRU eviction and clearing, against an in-memory fake fs. */
import {
  DEFAULT_CONTENT_CACHE_BYTES,
  createDiskStore,
  setContentCacheLimit,
  type FsModule,
} from '../contentStore';

type Disk = Map<string, { text: string; mtime: number }>;

function fakeFs(disk: Disk) {
  const dirs = new Set<string>();
  const pathOf = (parts: unknown[]) =>
    parts.map((p) => (typeof p === 'string' ? p : (p as { path: string }).path)).join('/');
  class File {
    path: string;
    constructor(...parts: unknown[]) {
      this.path = pathOf(parts);
    }
    get name() {
      return this.path.slice(this.path.lastIndexOf('/') + 1);
    }
    get exists() {
      return disk.has(this.path);
    }
    get size() {
      return disk.get(this.path)?.text.length ?? 0;
    }
    get modificationTime() {
      return disk.get(this.path)?.mtime ?? null;
    }
    async text() {
      return disk.get(this.path)!.text;
    }
    create() {
      disk.set(this.path, { text: '', mtime: Date.now() });
    }
    write(content: string) {
      disk.set(this.path, { text: content, mtime: Date.now() });
    }
    delete() {
      disk.delete(this.path);
    }
  }
  class Directory {
    path: string;
    constructor(...parts: unknown[]) {
      this.path = pathOf(parts);
    }
    get exists() {
      return dirs.has(this.path);
    }
    create() {
      dirs.add(this.path);
    }
    list() {
      return [...disk.keys()].filter((k) => k.startsWith(this.path + '/')).map((k) => new File(k));
    }
    delete() {
      dirs.delete(this.path);
      for (const k of [...disk.keys()]) if (k.startsWith(this.path + '/')) disk.delete(k);
    }
  }
  return { File, Directory, Paths: { cache: { path: 'cache' } } };
}

/** A store over `disk`; each call is like a new app launch. */
const open = (disk: Disk) => createDiskStore(fakeFs(disk) as unknown as FsModule);

const kb = (n: number) => 'x'.repeat(n * 1024);

describe('disk content store', () => {
  afterEach(() => setContentCacheLimit(DEFAULT_CONTENT_CACHE_BYTES));

  it('round-trips values', async () => {
    const store = open(new Map());
    await store.set('a', 'hello');
    expect(await store.get('a')).toBe('hello');
    expect(await store.get('missing')).toBeUndefined();
  });

  it('evicts least recently used entries past the cap, down to 80%', async () => {
    const disk: Disk = new Map();
    setContentCacheLimit(100 * 1024);
    const store = open(disk);
    for (const k of ['a', 'b', 'c', 'd']) await store.set(k, kb(30));
    // a, b, c, d = 120 KB > 100 KB: the oldest (a) goes, leaving 90 KB; then b too (≤ 80 KB).
    expect(await store.get('a')).toBeUndefined();
    expect(await store.get('b')).toBeUndefined();
    expect(await store.get('c')).toBeDefined();
    // Reading c makes d the least recently used.
    await store.set('e', kb(50));
    expect(await store.get('d')).toBeUndefined();
    expect(await store.get('c')).toBeDefined();
    expect(await store.get('e')).toBeDefined();
    expect(disk.size).toBe(2);
  });

  it('accounts for files already on disk at startup', async () => {
    const disk: Disk = new Map();
    const first = open(disk);
    await first.set('old1', kb(40));
    await first.set('old2', kb(40));
    setContentCacheLimit(100 * 1024);
    const next = open(disk);
    await next.set('new', kb(40));
    expect(disk.size).toBe(2);
    expect(await next.get('new')).toBeDefined();
  });

  it('lowering the limit evicts immediately; 0 disables writes', async () => {
    const disk: Disk = new Map();
    const store = open(disk);
    for (const k of ['a', 'b', 'c']) await store.set(k, kb(10));
    setContentCacheLimit(15 * 1024);
    store.evict(); // setContentCacheLimit evicts the shared store; this one is local
    expect(disk.size).toBe(1);
    setContentCacheLimit(0);
    await store.set('d', kb(1));
    expect(await store.get('d')).toBeUndefined();
  });

  it('clears everything', async () => {
    const disk: Disk = new Map();
    const store = open(disk);
    await store.set('a', 'x');
    store.clear();
    expect(disk.size).toBe(0);
    expect(await store.get('a')).toBeUndefined();
    await store.set('b', 'y');
    expect(await store.get('b')).toBe('y');
  });
});
