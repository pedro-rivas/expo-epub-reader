/**
 * Which view <EpubReader> renders. Switching between them mounts a different component,
 * so the shell restores the reading position whenever the answer changes (not only when
 * `flow` does): a page-turn switch from slide to curl swaps the paged view for the
 * UI-thread one.
 */
import type { ReaderFlow } from './spread';
import type { PageTurn } from './viewTypes';

/** 'scrolled': ScrolledView; 'paged': PagedView (Animated); 'pagedUI': PagedViewReanimated. */
export type ReaderViewKind = 'scrolled' | 'paged' | 'pagedUI';

export function readerView(
  flow: ReaderFlow,
  pageTurn: PageTurn,
  /** experiments.pager === 'reanimated' */
  uiPagerRequested: boolean,
  /** The UI-thread pager's optional dependencies are installed. */
  uiPagerAvailable: boolean,
): ReaderViewKind {
  if (flow === 'scrolled') return 'scrolled';
  // the curl needs the UI-thread pager; without its dependencies pages slide
  return uiPagerAvailable && (uiPagerRequested || pageTurn === 'curl') ? 'pagedUI' : 'paged';
}
