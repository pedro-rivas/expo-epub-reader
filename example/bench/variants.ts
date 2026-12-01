import { LEGACY_EXPERIMENTS, type ExperimentFlags } from 'expo-epub-reader';

/** Named experiment variants. Combine with '+', e.g. `builderReuse+styleCache`. */
export const VARIANTS: Record<string, Partial<ExperimentFlags>> = {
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
};

export function flagsFor(id: string): Partial<ExperimentFlags> {
  return id.split('+').reduce<Partial<ExperimentFlags>>((acc, part) => {
    const v = VARIANTS[part];
    if (!v) throw new Error(`Unknown variant "${part}"`);
    return { ...acc, ...v };
  }, {});
}
