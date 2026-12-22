/** Contract between the <EpubReader> shell and its paged / scrolled views. */
import type { PagePosition } from '../layout/paginator';
import type { ReaderTheme } from '../layout/theme';
import type { MetricListener } from '../perf';
import type { Highlight, ReaderEngine, ReaderLocation, ResolvedTarget, TextSelection } from './engine';

/**
 * A navigation request from the shell. `id` changes for every request; `anchored`
 * means the position came from a restore (mode switch, relayout, CFI jump) and must not
 * overwrite the shell's reading-position anchor until the user moves.
 */
export interface Jump {
  id: number;
  target: ResolvedTarget;
  anchored: boolean;
}

export interface ViewProps {
  engine: ReaderEngine;
  theme: ReaderTheme;
  width: number;
  height: number;
  /** Bumped by the shell when layouts were invalidated without a jump. */
  version: number;
  jump: Jump | null;
  /** A view reports every location it shows; `anchored` = produced by a restore. */
  report: (loc: ReaderLocation, anchored: boolean) => void;
  /** First content shown (for onReady / firstPage). */
  ready: (section: number) => void;
  /** Tap outside links. */
  onPress: () => void;
  /** Link tapped (internal links are resolved by the shell). */
  onLink: (href: string, note?: { label?: string }) => void;
  onError: (e: unknown) => void;
  onMetric: MetricListener;
  tapZoneWidth: number;
  /** Bumped when the highlights change (views redraw; layouts are unaffected). */
  highlightsVersion: number;
  /** Current text selection (null: none). Views draw it and its handles. */
  selection: TextSelection | null;
  /** Views set or clear the selection (long-press, handle drags, taps). */
  select: (selection: TextSelection | null) => void;
  /** The selection is somewhere else on screen now (the scrolled view came to rest). */
  selectionMoved: () => void;
  selectionColor: string;
  /** Pressable highlights (null: taps on highlights do nothing special). */
  pressHighlight: HighlightPressHandler | null;
  /** When to add the screen-reader layer (see EpubReaderProps.accessibilityLayer). */
  accessibilityLayer: 'auto' | 'always' | 'off';
  /** How pages turn (paged views; 'curl' only in the UI-thread pager). */
  pageTurn: PageTurn;
}

/** How pages turn: 'slide' (the next page slides in) or 'curl' (the page curls like paper). */
export type PageTurn = 'slide' | 'curl';

export interface ViewHandle {
  next(): void;
  prev(): void;
  getLocation(): ReaderLocation | undefined;
  /** Report the current location again (e.g. progress became exact). */
  refresh(): void;
  /**
   * Bring a position on screen if it isn't (read aloud follows the voice): paged views
   * turn to the next page with the usual animation and jump anywhere else; the scrolled
   * view scrolls. False when the view can't place the position yet.
   */
  reveal(section: number, pos: PagePosition): boolean;
  /** Bounds of a selection's visible part, in view coordinates; undefined when it's off screen. */
  selectionRect(selection: TextSelection): ViewRect | undefined;
}

/** A rectangle in the reader view's coordinates. */
export interface ViewRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface HighlightPressHandler {
  /** Whether a highlight can be pressed (the app's own highlights, not read-aloud marks). */
  accept: (highlight: Highlight) => boolean;
  /** A highlight was tapped; `rect` bounds its visible part in view coordinates. */
  press: (highlight: Highlight, text: string, rect: ViewRect) => void;
}

/** How long a press must last to select a word (all views). */
export const LONG_PRESS_MS = 420;

/** Bounding box of rectangles (offset by dy), e.g. a highlight's lines. */
export function boundsOf(rects: readonly { x: number; y: number; width: number; height: number }[], dy = 0): ViewRect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const r of rects) {
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.width);
    y1 = Math.max(y1, r.y + r.height);
  }
  return rects.length ? { x: x0, y: y0 + dy, width: x1 - x0, height: y1 - y0 } : { x: 0, y: dy, width: 0, height: 0 };
}
