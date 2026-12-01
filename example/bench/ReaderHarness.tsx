/**
 * Drives a real <EpubReader> through the interactive benchmark: first page, 40 turns
 * forward + 10 back, TOC jumps (cold/warm), CFI restore and font-size relayouts.
 */
import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import {
  EpubReader,
  perfNow,
  type Book,
  type EpubReaderRef,
  type ExperimentFlags,
  type Metric,
  type ReaderLocation,
} from 'expo-epub-reader';

import type { Metrics } from './compute';
import { frameMonitor, hermes, median, quantile, sum } from './stats';

const ANIMATION_MS = 220;
const TURN_INTERVAL_MS = 450;

interface Props {
  book: Book;
  flags: Partial<ExperimentFlags>;
  /** Also run the scrolled-flow section (scroll performance + mode-switch drift). */
  scroll?: boolean;
  height: number;
  onDone: (metrics: Metrics) => void;
  onError: (e: unknown) => void;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function ReaderHarness({ book, flags, height, onDone, onError, scroll }: Props) {
  const reader = useRef<EpubReaderRef>(null);
  const [fontSize, setFontSize] = useState(18);
  const [flow, setFlow] = useState<'paginated' | 'scrolled'>('paginated');
  const metrics = useRef<{ t: number; m: Metric }[]>([]);
  const waiters = useRef<((loc: ReaderLocation) => void)[]>([]);
  const started = useRef(false);
  const lastLoc = useRef<ReaderLocation | null>(null);

  const nextLocation = (timeout = 4000) =>
    Promise.race([
      new Promise<ReaderLocation>((resolve) => waiters.current.push(resolve)),
      sleep(timeout).then(() => null),
    ]);

  const between = (from: number, to: number, names: string[]) =>
    metrics.current.filter((x) => x.t >= from && x.t <= to && names.includes(x.m.name));

  const run = async () => {
    const out: Metrics = {};
    const firstPage = metrics.current.find((x) => x.m.name === 'firstPage');
    out['reader.firstPageMs'] = firstPage?.m.ms ?? NaN;
    await sleep(600); // let neighbour prefetch settle
    const gc0 = hermes();

    // ---- turns ----------------------------------------------------------------
    const frames = frameMonitor();
    const latency: number[] = [];
    const commit: number[] = [];
    const recorded: number[] = [];
    const crossings: number[] = [];
    const crossingMisses: number[] = [];
    for (let i = 0; i < 50; i++) {
      const dir = i < 40 ? 1 : -1;
      const before = lastLoc.current;
      const t0 = perfNow();
      const wait = nextLocation(3000);
      if (dir === 1) reader.current?.next();
      else reader.current?.prev();
      const loc = await wait;
      const t1 = perfNow();
      if (loc) {
        latency.push(t1 - t0 - ANIMATION_MS);
        commit.push(sum(between(t0, t1, ['commit']).map((x) => x.m.ms)));
        recorded.push(between(t0, t1, ['picture', 'pageImage']).length);
        if (before && loc.sectionIndex !== before.sectionIndex) {
          crossings.push(t1 - t0 - ANIMATION_MS);
          crossingMisses.push(between(t0 - 5000, t1, ['typeset']).some((x) => x.m.section === loc.sectionIndex && x.t >= t0) ? 1 : 0);
        }
      }
      await sleep(Math.max(0, TURN_INTERVAL_MS - (perfNow() - t0)));
    }
    const f = frames.stop();
    Object.assign(out, {
      'turn.count': latency.length,
      'turn.latencyP50': median(latency),
      'turn.latencyP95': quantile(latency, 0.95),
      'turn.latencyMax': Math.max(...latency),
      'turn.commitP50': median(commit),
      'turn.commitP95': quantile(commit, 0.95),
      'turn.recordedPerTurn': latency.length ? sum(recorded) / latency.length : 0,
      'turn.crossings': crossings.length,
      'turn.crossingLatencyMax': crossings.length ? Math.max(...crossings) : 0,
      'turn.crossingMisses': sum(crossingMisses),
      'frame.p50': f.p50,
      'frame.p95': f.p95,
      'frame.max': f.max,
      'frame.over16pct': f.over16pct,
      'frame.over33pct': f.over33pct,
    });

    // ---- navigation --------------------------------------------------------------
    const origin = lastLoc.current!;
    const target = book.spine.get(Math.min(book.spine.length - 1, origin.sectionIndex + 8))!;
    let t0 = perfNow();
    let w = nextLocation();
    await reader.current?.display(target.href);
    await w;
    out['nav.tocColdMs'] = perfNow() - t0;
    for (let i = 0; i < 3; i++) {
      w = nextLocation();
      reader.current?.next();
      await w;
      await sleep(300);
    }
    t0 = perfNow();
    w = nextLocation();
    await reader.current?.display(target.href);
    await w;
    out['nav.tocWarmMs'] = perfNow() - t0;
    await sleep(300);
    t0 = perfNow();
    w = nextLocation();
    await reader.current?.display(origin.cfi);
    await w;
    out['nav.cfiRestoreMs'] = perfNow() - t0;
    await sleep(300);

    // ---- relayout --------------------------------------------------------------------
    for (const [label, size] of [
      ['to14', 14],
      ['to18', 18],
      ['to24', 24],
      ['back18', 18],
    ] as const) {
      t0 = perfNow();
      w = nextLocation(6000);
      setFontSize(size);
      await w;
      out[`relayout.${label}Ms`] = perfNow() - t0;
      await sleep(300);
    }

    if (scroll) Object.assign(out, await runScroll());

    const gc1 = hermes();
    out['reader.gcCount'] = gc1.gcCount - gc0.gcCount;
    out['reader.gcMs'] = gc1.gcMs - gc0.gcMs;
    out['reader.heapMB'] = gc1.heapMB;
    onDone(out);
  };

  /** Scrolled flow: scroll performance, then paged↔scrolled round trips (must not drift). */
  const runScroll = async (): Promise<Metrics> => {
    const out: Metrics = {};
    let current: 'paginated' | 'scrolled' = 'paginated';
    const switchTo = async (f: 'paginated' | 'scrolled') => {
      if (f === current) throw new Error(`harness: already in ${f}`);
      current = f;
      const t0 = perfNow();
      const w = nextLocation(6000);
      setFlow(f);
      const loc = await w;
      const ms = perfNow() - t0;
      await sleep(400); // let prepends / prefetch settle
      return { loc: lastLoc.current ?? loc, ms };
    };

    // ---- scroll performance --------------------------------------------------------
    await switchTo('scrolled');
    const startSection = lastLoc.current?.sectionIndex ?? 0;
    const t0 = perfNow();
    const frames = frameMonitor();
    for (let i = 0; i < 20; i++) {
      reader.current?.next();
      await sleep(350);
    }
    const f = frames.stop();
    const t1 = perfNow();
    const tiles = between(t0, t1, ['tile']).map((x) => x.m.ms);
    Object.assign(out, {
      'scroll.frameP95': f.p95,
      'scroll.frameMax': f.max,
      'scroll.over16pct': f.over16pct,
      'scroll.over33pct': f.over33pct,
      'scroll.tilesRecorded': tiles.length,
      'scroll.tileP50': median(tiles),
      'scroll.tileP95': quantile(tiles, 0.95),
      'scroll.chaptersCrossed': (lastLoc.current?.sectionIndex ?? startSection) - startSection,
    });

    // ---- mode-switch round trips: the reading position must not move ----------------
    let drift = 0;
    let trips = 0;
    const switchMs: number[] = [];
    const roundTrip = async (from: 'paginated' | 'scrolled') => {
      const other = from === 'paginated' ? 'scrolled' : 'paginated';
      const start = lastLoc.current!;
      for (let i = 0; i < 2; i++) {
        const a = await switchTo(other);
        const b = await switchTo(from);
        switchMs.push(a.ms, b.ms);
        trips++;
        const end = lastLoc.current!;
        if (end.cfi !== start.cfi || end.sectionIndex !== start.sectionIndex) {
          drift++;
          // eslint-disable-next-line no-console
          console.log(`[perf] ${JSON.stringify({ tag: 'drift', from, start: start.cfi, end: end.cfi })}`);
        }
      }
    };
    // 1) mid-chapter, starting from scrolled (we are mid-scroll now)
    await roundTrip('scrolled');
    // 2) chapter start, starting from paginated
    await switchTo('paginated');
    let w = nextLocation();
    await reader.current?.display(Math.min(book.spine.length - 1, (lastLoc.current?.sectionIndex ?? 0) + 1));
    await w;
    await sleep(400);
    await roundTrip('paginated');
    // 3) near a chapter end: first page of the next chapter, then one page back
    w = nextLocation();
    await reader.current?.display(Math.min(book.spine.length - 1, (lastLoc.current?.sectionIndex ?? 0) + 1));
    await w;
    await sleep(400);
    w = nextLocation();
    reader.current?.prev();
    await w;
    await sleep(500);
    await roundTrip('paginated');
    await switchTo('scrolled');
    await roundTrip('scrolled');
    await switchTo('paginated');

    out['mode.roundTrips'] = trips;
    out['mode.switchDriftCount'] = drift;
    out['mode.switchMsP50'] = median(switchMs);
    out['mode.switchMsMax'] = Math.max(...switchMs);
    return out;
  };

  useEffect(() => () => {
    waiters.current = [];
  }, []);

  return (
    <View style={{ height }}>
      <EpubReader
        ref={reader}
        book={book}
        theme={{ fontSize }}
        flow={flow}
        experimental={flags}
        initialLocation={6}
        onMetric={(m) => metrics.current.push({ t: perfNow(), m })}
        onReady={() => {
          if (started.current) return;
          started.current = true;
          run().catch(onError);
        }}
        onLocationChange={(loc) => {
          lastLoc.current = loc;
          const ws = waiters.current;
          waiters.current = [];
          ws.forEach((fn) => fn(loc));
        }}
        onError={onError}
      />
    </View>
  );
}
