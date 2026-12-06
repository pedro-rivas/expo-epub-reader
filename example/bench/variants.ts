import { LEGACY_EXPERIMENTS, type ExperimentFlags } from 'expo-epub-reader';

/** Experiment flags plus reader options that variants may toggle. */
export type VariantFlags = Partial<ExperimentFlags> & { publisherStyles?: boolean };

/** Named experiment variants. Combine with '+', e.g. `builderReuse+styleCache`. */
export const VARIANTS: Record<string, VariantFlags> = {
  /** Current library defaults. */
  baseline: {},
  /** Defaults before the architecture experiments (sync layout, no content cache). */
  prevDefaults: { layoutMode: 'sync', contentCache: 'off' },
  /** Behaviour before the A/B benchmark (for before/after runs). */
  legacy: LEGACY_EXPERIMENTS,
  builderReuse: { builderReuse: true },
  noBuilderReuse: { builderReuse: false },
  fontList: { fontResolution: 'list' },
  prefetchAlways: { prefetchPolicy: 'always' },
  styleCache: { styleCache: true },
  fontResolved: { fontResolution: 'resolved' },
  archiveCentral: { archiveIndex: 'centralDir' },
  parserSax: { xhtmlParser: 'htmlparser2' },
  pageImage: { pageSurface: 'image' },
  prerecord2: { prerecord: 2 },
  cacheSmall: { maxLayouts: 3, maxPictures: 6 },
  cacheLarge: { maxLayouts: 5, maxPictures: 24 },
  prefetchNearEnd: { prefetchPolicy: 'nearEnd' },
  /** Time-sliced chapter layout (6 ms slices; first page before the chapter completes). */
  sliced: { layoutMode: 'sliced', sliceMs: 6 },
  sliced3: { layoutMode: 'sliced', sliceMs: 3 },
  sliced12: { layoutMode: 'sliced', sliceMs: 12 },
  /** Parse chapters on a background worklet runtime (needs a bundle-mode build). */
  worker: { parseThread: 'worklet' },
  /** UI-thread page turns (Reanimated + Gesture Handler). */
  reanimated: { pager: 'reanimated' },
  /** Persistent chapter content cache (second open skips read/parse/CSS/blocks). */
  cache: { contentCache: 'disk' },
  /** Ignore the book's stylesheets (measures the cost of book CSS). */
  noBookCss: { publisherStyles: false },
};

export function flagsFor(id: string): VariantFlags {
  return id.split('+').reduce<VariantFlags>((acc, part) => {
    const v = VARIANTS[part];
    if (!v) throw new Error(`Unknown variant "${part}"`);
    return { ...acc, ...v };
  }, {});
}
