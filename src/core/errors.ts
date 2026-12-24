/**
 * Errors thrown while opening or reading a book. Every error the library raises for a bad
 * or unsupported book is an `EpubError` with a stable `code`, so apps can show a useful
 * message without matching on text.
 */
export type EpubErrorCode =
  /** The bytes are not a readable zip archive. */
  | 'INVALID_ARCHIVE'
  /** No usable META-INF/container.xml and no .opf anywhere in the archive. */
  | 'INVALID_CONTAINER'
  /** The OPF package document is missing or lacks metadata/manifest/spine. */
  | 'INVALID_PACKAGE'
  /** A file the book references is not in the archive. */
  | 'RESOURCE_NOT_FOUND'
  /** The book's content is encrypted (Adobe ADEPT, Readium LCP or other DRM). */
  | 'DRM_PROTECTED'
  /** The book was read after `destroy()`. */
  | 'BOOK_CLOSED'
  /** An optional peer dependency needed for this call is not installed. */
  | 'MISSING_DEPENDENCY';

export class EpubError extends Error {
  readonly code: EpubErrorCode;

  constructor(code: EpubErrorCode, message: string, options?: { cause?: unknown }) {
    super(message);
    this.name = 'EpubError';
    this.code = code;
    if (options && 'cause' in options) (this as { cause?: unknown }).cause = options.cause;
  }
}

export function isEpubError(e: unknown, code?: EpubErrorCode): e is EpubError {
  return e instanceof EpubError && (code === undefined || e.code === code);
}
