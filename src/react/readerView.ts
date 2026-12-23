/**
 * What the shell and its views agree on: which view shows, and which places count as the
 * reader's own.
 *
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

/** Where a view is, and in which pages it was counted. */
export interface Placed {
  /** Put there by a restore (relayout, view switch), not by the reader. */
  anchored: boolean;
  /** `engine.layoutGeneration` when the page or offset was worked out. */
  generation: number;
}

/**
 * Whether a report from this place leaves the saved reading position alone. A page number
 * means nothing in pages made since: when the size changes twice in a row (a phone that
 * folds or turns: new insets, then a new size) the view can report the page it was on
 * against the new pages before the restore lands, and that isn't the reader moving.
 */
export function keepsPosition(place: Placed, generation: number): boolean {
  return place.anchored || place.generation !== generation;
}
