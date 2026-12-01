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
  height: number;
  onDone: (metrics: Metrics) => void;
  onError: (e: unknown) => void;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function ReaderHarness({ book, flags, height, onDone, onError }: Props) {
  const reader = useRef<EpubReaderRef>(null);
  const [fontSize, setFontSize] = useState(18);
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

    const gc1 = hermes();
    out['reader.gcCount'] = gc1.gcCount - gc0.gcCount;
    out['reader.gcMs'] = gc1.gcMs - gc0.gcMs;
    out['reader.heapMB'] = gc1.heapMB;
    onDone(out);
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
