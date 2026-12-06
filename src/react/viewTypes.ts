/** Contract between the <EpubReader> shell and its paged / scrolled views. */
import type { ReaderTheme } from '../layout/theme';
import type { MetricListener } from '../perf';
import type { ReaderEngine, ReaderLocation, ResolvedTarget } from './engine';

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
  onLink: (href: string) => void;
  onError: (e: unknown) => void;
  onMetric: MetricListener;
  tapZoneWidth: number;
  /** Bumped when the highlights change (views redraw; layouts are unaffected). */
  highlightsVersion: number;
}

export interface ViewHandle {
  next(): void;
  prev(): void;
  getLocation(): ReaderLocation | undefined;
}
