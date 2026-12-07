/** Two-page spreads: how many columns a page has for a setting, flow and view size. No React Native here. */

export type ReaderFlow = 'paginated' | 'scrolled';

/** Two-page spreads (see `EpubReaderProps.spread`). */
export type ReaderSpread = 'none' | 'auto' | 'always';

/**
 * Smallest reader (landscape) where `spread="auto"` shows two pages: tablets and an
 * unfolded phone, not a phone turned sideways (at most ~440 tall before any toolbar).
 * (An unfolded iPhone Duo centred between its side insets, so the gap between the pages
 * is on the fold, is about 780 wide.)
 */
export const AUTO_SPREAD_MIN = { width: 760, height: 500 };

/** Columns per page for a spread setting, flow and view size. */
export function spreadColumns(spread: ReaderSpread, flow: ReaderFlow, width: number, height: number): 1 | 2 {
  if (flow !== 'paginated' || spread === 'none') return 1;
  if (spread === 'always') return 2;
  return width > height && width >= AUTO_SPREAD_MIN.width && height >= AUTO_SPREAD_MIN.height ? 2 : 1;
}
