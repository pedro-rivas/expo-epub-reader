/** Lightweight timing helpers used by the engine's `onMetric` hook. */

export type MetricName =
  /** Building the zip entry index (Book.open). */
  | 'index'
  /** container.xml + OPF parsing (Book.open). */
  | 'opf'
  /** nav / NCX parsing (Book.open). */
  | 'nav'
  /** Inflating + decoding one chapter's bytes. */
  | 'read'
  /** XHTML text → DOM for one chapter. */
  | 'parse'
  /** Render + commit duration of the paged or scrolled view (measured in useLayoutEffect). */
  | 'commit'
  /** Reader mount → first page ready. */
  | 'firstPage'
  /** CFI / href → page lookup. */
  | 'resolve'
  /** Rasterizing one page to an image (pageSurface: 'image'). */
  | 'pageImage'
  /** Serializing + writing one chapter to the content cache (deferred, off the critical path). */
  | 'cacheWrite'
  /** Loading and registering the book's embedded fonts (publisherFonts, once per book). */
  | 'fonts'
  /** Recording one scroll tile (scrolled flow). */
  | 'tile'
  /** DOM → content blocks. */
  | 'blocks'
  /** Decoding the chapter's images. */
  | 'images'
  /** Building + laying out Skia paragraphs. */
  | 'typeset'
  /** Splitting measured blocks into pages. */
  | 'paginate'
  /** Recording one page into an SkPicture. */
  | 'picture';

export interface Metric {
  name: MetricName;
  section: number;
  ms: number;
  /** Extra counters (blocks, paragraphs, pages, chars, images…). */
  detail?: Record<string, number>;
}

export type MetricListener = (metric: Metric) => void;

const perf = (globalThis as { performance?: { now(): number } }).performance;

export function now(): number {
  return perf ? perf.now() : Date.now();
}
