/**
 * Renders a fixed set of pages for screenshot comparison (pixel-diff regression guard).
 * Started with `epubbench://shots?variant=<name>` by scripts/shots.mjs, which captures
 * the screen each time a `shot` marker is logged. The status bar is hidden so the clock
 * doesn't differ between runs.
 */
import React, { useEffect, useRef, useState } from 'react';
import { StatusBar, View, useWindowDimensions } from 'react-native';
import { Book, EpubReader, type EpubReaderRef, type ReaderLocation } from 'expo-epub-reader';

import { bookBytes } from './compute';
import { flagsFor, type VariantFlags } from './variants';

interface Shot {
  book: string;
  name: string;
  /** Substring of the spine href to open. */
  match: string;
  pages: number;
  flow: 'paginated' | 'scrolled';
}

export const SHOTS: Shot[] = [
  { book: 'wuthering', name: 'wh-ch1', match: '768-h-1.htm', pages: 3, flow: 'paginated' },
  { book: 'alice', name: 'alice-ch2', match: '28885-h-2.htm', pages: 3, flow: 'paginated' },
  { book: 'crime', name: 'crime-p1c1', match: '2554-h-3.htm', pages: 2, flow: 'paginated' },
  { book: 'wuthering', name: 'wh-ch1-scroll', match: '768-h-1.htm', pages: 2, flow: 'scrolled' },
];

function log(tag: string, data: object = {}) {
  // eslint-disable-next-line no-console
  console.log(`[perf] ${JSON.stringify({ tag, ...data })}`);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const SETTLE_MS = 900;
const CAPTURE_MS = 1600;

export default function ShotsScreen({ variant, onClose }: { variant: string; onClose: () => void }) {
  const { height } = useWindowDimensions();
  const flags: VariantFlags = flagsFor(variant);
  const [current, setCurrent] = useState<{ book: Book; shot: Shot; start: number; key: number } | null>(null);
  const reader = useRef<EpubReaderRef>(null);
  const waiters = useRef<((loc: ReaderLocation) => void)[]>([]);
  const ready = useRef<(() => void) | null>(null);

  const nextLocation = (timeout = 5000) =>
    Promise.race([new Promise<ReaderLocation>((r) => waiters.current.push(r)), sleep(timeout).then(() => null)]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      log('shotsStart', { variant });
      let key = 0;
      for (const shot of SHOTS) {
        if (cancelled) return;
        const book = await Book.open(await bookBytes(shot.book), { experiments: flags });
        const start = book.spine.spineItems.find((s) => s.href.includes(shot.match))?.index ?? 0;
        const isReady = new Promise<void>((r) => (ready.current = r));
        setCurrent({ book, shot, start, key: ++key });
        await Promise.race([isReady, sleep(8000)]);
        await sleep(SETTLE_MS);
        for (let p = 1; p <= shot.pages; p++) {
          if (p > 1) {
            const w = nextLocation();
            reader.current?.next();
            await w;
            await sleep(SETTLE_MS);
          }
          log('shot', { name: `${shot.name}-p${p}` });
          await sleep(CAPTURE_MS);
        }
        setCurrent(null);
        await sleep(200);
        book.destroy();
      }
      log('shotsDone', { variant });
      onClose();
    })().catch((e) => log('error', { message: String(e) }));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: '#fff' }}>
      <StatusBar hidden />
      {current ? (
        <View style={{ height }}>
          <EpubReader
            key={current.key}
            ref={reader}
            book={current.book}
            flow={current.shot.flow}
            experimental={flags}
            publisherStyles={flags.publisherStyles}
            initialLocation={current.start}
            onReady={() => ready.current?.()}
            onLocationChange={(loc) => {
              const ws = waiters.current;
              waiters.current = [];
              ws.forEach((fn) => fn(loc));
            }}
          />
        </View>
      ) : null}
    </View>
  );
}
