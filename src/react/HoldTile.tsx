import { useLayoutEffect } from 'react';

import type { ReaderEngine } from './engine';

/** Keeps a tile's picture, and its chapter, for as long as its row is mounted. */
export function HoldTile({ engine, section, tile }: { engine: ReaderEngine; section: number; tile: number }) {
  useLayoutEffect(() => engine.hold(section, tile), [engine, section, tile]);
  return null;
}
