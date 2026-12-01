/** Lightweight timing helpers used by the engine's `onMetric` hook. */

export type MetricName =
  /** XHTML text → DOM for one chapter. */
  | 'parse'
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
