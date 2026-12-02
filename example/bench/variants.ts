import { LEGACY_EXPERIMENTS, type ExperimentFlags } from 'expo-epub-reader';

/** Experiment flags plus reader options that variants may toggle. */
export type VariantFlags = Partial<ExperimentFlags> & { publisherStyles?: boolean };

/** Named experiment variants. Combine with '+', e.g. `builderReuse+styleCache`. */
export const VARIANTS: Record<string, VariantFlags> = {
  /** Current library defaults. */
  baseline: {},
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
