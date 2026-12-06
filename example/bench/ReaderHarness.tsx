/**
 * Drives a real <EpubReader> through the interactive benchmark: first page, 40 turns
 * forward + 10 back, TOC jumps (cold/warm), CFI restore and font-size relayouts.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Dimensions, Platform, View } from 'react-native';
import {
  EpubReader,
  ReaderEngine,
  lightTheme,
  mergeTheme,
  perfNow,
  type Book,
  type EpubReaderRef,
  type ExperimentFlags,
  type Metric,
  type ReaderLocation,
} from 'expo-epub-reader';

import type { Metrics } from './compute';
import { frameMonitor, hermes, median, quantile, sum, taskMonitor } from './stats';
import { UiFrameProbe, type UiFrameProbeHandle } from './UiFrameProbe';
import type { VariantFlags } from './variants';

const ANIMATION_MS = 220;
const TURN_INTERVAL_MS = 450;

interface Props {
  book: Book;
  flags: Partial<ExperimentFlags>;
  /** Also run the scrolled-flow section (scroll performance + mode-switch drift). */
  scroll?: boolean;
  /**
   * Also run turns while a background engine lays out other chapters back to back
   * (realistic prefetch work, as a stress load). A separate Book instance, so the
   * background engine can't unload documents the visible reader still uses.
   */
  loadBook?: Book;
  /**
   * Also run page turns while the JS thread is kept ~60% busy, measuring UI-thread frames
   * (Android: real swipes sent by the host script; iOS: programmatic turns).
   */
  busy?: boolean;
  height: number;
  onDone: (metrics: Metrics) => void;
  onError: (e: unknown) => void;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function ReaderHarness({ book, flags, height, onDone, onError, scroll, loadBook, busy }: Props) {
  const probe = useRef<UiFrameProbeHandle>(null);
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
    const tasks = taskMonitor();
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
    const tk = tasks.stop();
    Object.assign(out, {
      'jank.longTaskMax': tk.max,
      'jank.over50': tk.over50,
      'jank.blockedMs': tk.blockedMs,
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

    if (loadBook) Object.assign(out, await runLoad(loadBook));
    if (busy) Object.assign(out, await runBusy());
    if (scroll) Object.assign(out, await runScroll());

    const gc1 = hermes();
    out['reader.gcCount'] = gc1.gcCount - gc0.gcCount;
    out['reader.gcMs'] = gc1.gcMs - gc0.gcMs;
    out['reader.heapMB'] = gc1.heapMB;
    onDone(out);
  };

  /** Turns while another engine lays out chapters continuously (prefetch-like load). */
  const runLoad = async (bgBook: Book): Promise<Metrics> => {
    const { width } = Dimensions.get('window');
    const bg = new ReaderEngine(bgBook, {
      theme: mergeTheme({ ...lightTheme, fontSize }),
      width,
      height,
      experiments: flags,
      publisherStyles: (flags as VariantFlags).publisherStyles,
    });
    let stop = false;
    let layouts = 0;
    const n = bgBook.spine.length;
    const first = (lastLoc.current?.sectionIndex ?? 0) + 10;
    const loop = (async () => {
      for (let k = 0; !stop; k++) {
        await bg.layout((first + k) % n, { background: true }).catch(() => {}); // like prefetch
        layouts++;
        await sleep(0);
      }
    })();
    await sleep(300);
    const frames = frameMonitor();
    const tasks = taskMonitor();
    const latency: number[] = [];
    for (let i = 0; i < 30; i++) {
      const t0 = perfNow();
      const wait = nextLocation(3000);
      if (i % 10 < 8) reader.current?.next();
      else reader.current?.prev();
      const loc = await wait;
      if (loc) latency.push(perfNow() - t0 - ANIMATION_MS);
      await sleep(Math.max(0, TURN_INTERVAL_MS - (perfNow() - t0)));
    }
    const f = frames.stop();
    const tk = tasks.stop();
    stop = true;
    await loop;
    bg.dispose();
    await sleep(300);
    return {
      'load.turnP50': median(latency),
      'load.turnP95': quantile(latency, 0.95),
      'load.turnMax': latency.length ? Math.max(...latency) : NaN,
      'load.frameOver33pct': f.over33pct,
      'load.frameP95': f.p95,
      'load.longTaskMax': tk.max,
      'load.longTaskP99': tk.p99,
      'load.layouts': layouts,
    };
  };

  /** Turns while JS is busy (busy-wait 60 ms every 100 ms); UI-thread frames measured. */
  const runBusy = async (): Promise<Metrics> => {
    const spin = (ms: number) => {
      const end = perfNow() + ms;
      while (perfNow() < end) {
        // busy JS thread
      }
    };
    let turns = 0;
    let counting = true;
    const counter = (async () => {
      while (counting) {
        const loc = await nextLocation(2000);
        if (loc && counting) turns++;
      }
    })();
    probe.current?.start();
    const timer = setInterval(() => spin(60), 100);
    // eslint-disable-next-line no-console
    console.log(`[perf] ${JSON.stringify({ tag: 'swipes', state: 'start' })}`);
    if (Platform.OS === 'android') {
      await sleep(12000); // the host script swipes during this window
    } else {
      for (let i = 0; i < 16; i++) {
        if (i % 8 < 6) reader.current?.next();
        else reader.current?.prev();
        await sleep(700);
      }
    }
    // eslint-disable-next-line no-console
    console.log(`[perf] ${JSON.stringify({ tag: 'swipes', state: 'stop' })}`);
    clearInterval(timer);
    const ui = probe.current?.stop() ?? { frames: 0, jankPct: NaN, maxMs: NaN };
    await sleep(1200);
    counting = false;
    await counter;
    return {
      'busy.uiFrames': ui.frames,
      'busy.uiJankPct': ui.jankPct,
      'busy.uiFrameMaxMs': ui.maxMs,
      'busy.turns': turns,
    };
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
      {busy ? <UiFrameProbe ref={probe} /> : null}
      <EpubReader
        ref={reader}
        book={book}
        theme={{ fontSize }}
        flow={flow}
        experimental={flags}
        publisherStyles={(flags as VariantFlags).publisherStyles}
        initialLocation={6}
        bookProgress={false}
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
