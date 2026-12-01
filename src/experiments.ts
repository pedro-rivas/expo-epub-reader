/**
 * Performance experiment switches. Defaults are the production behaviour; the example
 * app's benchmark flips them to A/B alternative implementations in the same build.
 * Not part of the public API surface — values may change or disappear.
 */
export interface ExperimentFlags {
  /** Reuse one ParagraphBuilder per alignment (reset() after build) instead of Make() per block. */
  builderReuse: boolean;
  /** Cache SkTextStyle objects per run style within a chapter instead of rebuilding per run. */
  styleCache: boolean;
  /** 'list': pass the theme's whole family list to Skia; 'resolved': resolve it once to the first installed family. */
  fontResolution: 'list' | 'resolved';
  /** 'unzipFilter': fflate unzipSync({filter}) per entry; 'centralDir': index the central directory once and inflate entries directly. */
  archiveIndex: 'unzipFilter' | 'centralDir';
  /** Chapter XHTML parser: xmldom XML parser (lenient fallback) or htmlparser2 SAX → xmldom DOM. */
  xhtmlParser: 'xmldom' | 'htmlparser2';
  /** 'picture': draw recorded SkPictures; 'image': rasterize each page once to an SkImage. */
  pageSurface: 'picture' | 'image';
  /** Record pictures for the next N pages after each turn (deferred), 0 = on demand only. */
  prerecord: number;
  /** Laid-out chapters kept alive. */
  maxLayouts: number;
  /** Recorded page pictures/images kept alive. */
  maxPictures: number;
  /** 'always': lay out both neighbouring chapters on every page; 'nearEnd': only within 3 pages of a chapter edge. */
  prefetchPolicy: 'always' | 'nearEnd';
}

/**
 * Defaults chosen from the iOS A/B benchmark (example/bench-results/README.md):
 * - adopted: builderReuse (typeset −36–46% iOS, −3–8% Android), fontResolution 'resolved' (typeset −16–23%),
 *   prefetchPolicy 'nearEnd' (JS frames >16 ms 3.7% → 0.3%, −32% GCs).
 * - tried and rejected: styleCache (no change), archiveIndex 'centralDir' (no significant
 *   change), xhtmlParser 'htmlparser2' (parse +26–34% slower), pageSurface 'image'
 *   (commit ×3, GC ×8), prerecord (no latency gain, +28% memory), cache sizes 3/6 and 5/24.
 */
export const DEFAULT_EXPERIMENTS: ExperimentFlags = {
  builderReuse: true,
  styleCache: false,
  fontResolution: 'resolved',
  archiveIndex: 'unzipFilter',
  xhtmlParser: 'xmldom',
  pageSurface: 'picture',
  prerecord: 0,
  maxLayouts: 3,
  maxPictures: 12,
  prefetchPolicy: 'nearEnd',
};

/** The pre-benchmark behaviour, kept for comparison runs. */
export const LEGACY_EXPERIMENTS: ExperimentFlags = {
  ...DEFAULT_EXPERIMENTS,
  builderReuse: false,
  fontResolution: 'list',
  prefetchPolicy: 'always',
};

export function resolveExperiments(partial?: Partial<ExperimentFlags>): ExperimentFlags {
  return { ...DEFAULT_EXPERIMENTS, ...(partial ?? {}) };
}

/** Flags that change typesetting output/cost (a change requires re-layout). */
export function layoutExperimentKey(f: ExperimentFlags): string {
  return [f.builderReuse, f.styleCache, f.fontResolution].join(',');
}
