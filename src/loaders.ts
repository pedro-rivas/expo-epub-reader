/**
 * Convenience loaders built on expo-file-system (optional peer dependency).
 * The core `Book.open(bytes)` works without them.
 */
import { Book, type BookOpenOptions } from './core/book';
import { EpubError } from './core/errors';

export type EpubSource =
  | { bytes: Uint8Array | ArrayBuffer }
  | { uri: string } // file:// or content:// (e.g. from expo-document-picker / expo-asset)
  | { url: string; cacheFileName?: string }; // http(s) – downloaded to the cache directory

type FileSystemModule = typeof import('expo-file-system');

function fileSystem(): FileSystemModule {
  try {
    // Lazy so that apps only using `Book.open(bytes)` don't need the native module.
    return require('expo-file-system') as FileSystemModule;
  } catch {
    throw new EpubError('MISSING_DEPENDENCY', 'expo-epub-reader: install expo-file-system to open books from a uri or url');
  }
}

/** Read the bytes of a local file uri. */
export async function readFileBytes(uri: string): Promise<Uint8Array> {
  const { File } = fileSystem();
  return new File(uri).bytes();
}

/** Download a remote EPUB into the cache directory and return its local uri. */
export async function downloadEpub(url: string, cacheFileName?: string): Promise<string> {
  const { File, Paths } = fileSystem();
  const name = cacheFileName ?? `epub-${hash(url)}.epub`;
  const target = new File(Paths.cache, name);
  if (target.exists) return target.uri;
  const file = await File.downloadFileAsync(url, target, { idempotent: true });
  return file.uri;
}

export async function loadBytes(source: EpubSource): Promise<Uint8Array | ArrayBuffer> {
  if ('bytes' in source) return source.bytes;
  if ('uri' in source) return readFileBytes(source.uri);
  return readFileBytes(await downloadEpub(source.url, source.cacheFileName));
}

/** Open a book from bytes, a local uri, or a remote url. */
export async function openEpub(source: EpubSource, options?: BookOpenOptions): Promise<Book> {
  return Book.open(await loadBytes(source), options);
}

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
