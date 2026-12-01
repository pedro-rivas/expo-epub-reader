/**
 * Performance benchmark for expo-epub-reader.
 *
 * Phase 1 (pipeline): for every bundled book, read + open it, then lay out every chapter
 * and record every page with the same engine the reader uses, collecting per-stage
 * timings through `onMetric`.
 * Phase 2 (interaction): mount a real <EpubReader>, drive 40 page turns and a font-size
 * relayout, and measure turn latency and JS-thread frame times.
 *
 * Results are rendered and also logged as `[perf] {...}` JSON lines for collection.
 */
import { Asset } from 'expo-asset';
import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import {
  Book,
  EpubReader,
  ReaderEngine,
  lightTheme,
  mergeTheme,
  perfNow,
  readFileBytes,
  type EpubReaderRef,
  type Metric,
  type ReaderLocation,
} from 'expo-epub-reader';

const BOOKS = [
  { id: 'alice', module: require('./assets/books/alice-illustrated.epub') },
  { id: 'wuthering', module: require('./assets/books/wuthering-heights-epub2.epub') },
  { id: 'crime', module: require('./assets/books/crime-and-punishment.epub') },
];

// The reader in App.tsx sits below a 36pt toolbar and above a 28pt footer.
const CHROME = 64;
const TURNS = 40;
const TURN_INTERVAL_MS = 450;
const ANIMATION_MS = 220;

const pct = (arr: number[], p: number) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};
const sum = (arr: number[]) => arr.reduce((a, b) => a + b, 0);
const r1 = (n: number) => Math.round(n * 10) / 10;
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function jsHeapMB(): number | undefined {
  const stats = (globalThis as { HermesInternal?: { getInstrumentedStats?: () => Record<string, number> } }).HermesInternal?.getInstrumentedStats?.();
  return stats ? r1((stats.js_heapSize ?? stats.js_allocatedBytes ?? 0) / 1048576) : undefined;
}

function log(tag: string, data: unknown) {
  // eslint-disable-next-line no-console
  console.log(`[perf] ${JSON.stringify({ platform: Platform.OS, tag, ...(data as object) })}`);
}

interface BookResult {
  id: string;
  readMs: number;
  openMs: number;
  sections: number;
  pages: number;
  chars: number;
  coldChapterMs: { median: number; p95: number; max: number; total: number };
  stageTotalsMs: Record<string, number>;
  pictureMs: { median: number; p95: number; max: number };
  charsPerMs: number;
  heapAfterMB?: number;
}

interface TurnResult {
  turns: number;
  latencyMs: { median: number; p95: number; max: number };
  chapterCrossings: number;
  crossingLatencyMs: { median: number; max: number };
  jsFrames: { count: number; avgFps: number; over34ms: number; over50ms: number; longestMs: number };
  relayoutMs: number;
}

export default function Benchmark({ onClose, readingOnly = false }: { onClose: () => void; readingOnly?: boolean }) {
  const { width, height } = useWindowDimensions();
  const [status, setStatus] = useState('Starting…');
  const [books, setBooks] = useState<BookResult[]>([]);
  const [turnBook, setTurnBook] = useState<Book | null>(null);
  const [turns, setTurns] = useState<TurnResult | null>(null);
  const [fontSize, setFontSize] = useState(18);
  const reader = useRef<EpubReaderRef>(null);
  const locationWaiters = useRef<((loc: ReaderLocation) => void)[]>([]);
  const readyResolve = useRef<(() => void) | null>(null);

  const readerHeight = height - CHROME - 80;

  // ---------------------------------------------------------------- phase 1 --
  useEffect(() => {
    let cancelled = false;
    (async () => {
      log('start', { dev: __DEV__, width, height: readerHeight, heapMB: jsHeapMB() });
      const results: BookResult[] = [];
      for (const b of readingOnly ? [] : BOOKS) {
        if (cancelled) return;
        setStatus(`Pipeline: ${b.id}…`);
        const asset = await Asset.fromModule(b.module).downloadAsync();
        const t0 = perfNow();
        const bytes = await readFileBytes(asset.localUri ?? asset.uri);
        const t1 = perfNow();
        const book = await Book.open(bytes);
        const t2 = perfNow();

        const metrics: Metric[] = [];
        const engine = new ReaderEngine(book, {
          theme: mergeTheme(lightTheme),
          width,
          height: readerHeight,
          onMetric: (m) => metrics.push(m),
        });
        let pages = 0;
        let chars = 0;
        const perChapter: number[] = [];
        for (const section of book.spine.spineItems) {
          const c0 = perfNow();
          const layout = await engine.layout(section.index);
          perChapter.push(perfNow() - c0);
          pages += layout.pageCount;
          chars += layout.stats?.chars ?? 0;
          for (let p = 0; p < layout.pageCount; p++) engine.picture(section.index, p);
          await tick(); // keep the UI responsive between chapters
        }
        const byStage: Record<string, number> = {};
        for (const m of metrics) byStage[m.name] = r1((byStage[m.name] ?? 0) + m.ms);
        const pics = metrics.filter((m) => m.name === 'picture').map((m) => m.ms);
        const typesetMs = sum(metrics.filter((m) => m.name === 'typeset').map((m) => m.ms));
        const res: BookResult = {
          id: b.id,
          readMs: r1(t1 - t0),
          openMs: r1(t2 - t1),
          sections: book.spine.length,
          pages,
          chars,
          coldChapterMs: {
            median: r1(pct(perChapter, 50)),
            p95: r1(pct(perChapter, 95)),
            max: r1(Math.max(...perChapter)),
            total: r1(sum(perChapter)),
          },
          stageTotalsMs: byStage,
          pictureMs: { median: r1(pct(pics, 50)), p95: r1(pct(pics, 95)), max: r1(Math.max(...pics)) },
          charsPerMs: r1(chars / Math.max(1, typesetMs)),
          heapAfterMB: jsHeapMB(),
        };
        engine.dispose();
        book.destroy();
        log('pipeline', res);
        results.push(res);
        setBooks([...results]);
      }

      // ---------------------------------------------------------- phase 2 --
      setStatus('Page turns: opening Crime and Punishment…');
      const asset = await Asset.fromModule(BOOKS[2].module).downloadAsync();
      const book = await Book.open(await readFileBytes(asset.localUri ?? asset.uri));
      const ready = new Promise<void>((resolve) => (readyResolve.current = resolve));
      setTurnBook(book);
      await ready;
      await new Promise((r) => setTimeout(r, 800)); // let prefetch settle
      if (cancelled) return;

      // JS frame monitor
      const frames: number[] = [];
      let running = true;
      let last = perfNow();
      const loop = () => {
        const t = perfNow();
        frames.push(t - last);
        last = t;
        if (running) requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);

      const nextLocation = () => new Promise<ReaderLocation>((resolve) => locationWaiters.current.push(resolve));
      const latencies: number[] = [];
      const crossings: number[] = [];
      let prevSection = -1;
      for (let i = 0; i < TURNS; i++) {
        setStatus(`Page turns: ${i + 1}/${TURNS}`);
        const t0 = perfNow();
        const wait = nextLocation();
        reader.current?.next();
        const loc = await Promise.race([wait, new Promise<null>((r) => setTimeout(() => r(null), 3000))]);
        const dt = perfNow() - t0 - ANIMATION_MS;
        if (loc) {
          latencies.push(dt);
          if (prevSection !== -1 && loc.sectionIndex !== prevSection) crossings.push(dt);
          prevSection = loc.sectionIndex;
        }
        await new Promise((r) => setTimeout(r, Math.max(0, TURN_INTERVAL_MS - (perfNow() - t0))));
      }
      running = false;

      // relayout after a font-size change
      setStatus('Relayout: font size 18 → 22');
      const r0 = perfNow();
      const relayout = nextLocation();
      setFontSize(22);
      await Promise.race([relayout, new Promise((r) => setTimeout(r, 5000))]);
      const relayoutMs = perfNow() - r0;

      const busy = frames.slice(2);
      const result: TurnResult = {
        turns: latencies.length,
        latencyMs: { median: r1(pct(latencies, 50)), p95: r1(pct(latencies, 95)), max: r1(Math.max(...latencies)) },
        chapterCrossings: crossings.length,
        crossingLatencyMs: { median: r1(pct(crossings, 50)), max: r1(crossings.length ? Math.max(...crossings) : 0) },
        jsFrames: {
          count: busy.length,
          avgFps: r1(1000 / (sum(busy) / Math.max(1, busy.length))),
          over34ms: busy.filter((f) => f > 34).length,
          over50ms: busy.filter((f) => f > 50).length,
          longestMs: r1(Math.max(...busy)),
        },
        relayoutMs: r1(relayoutMs),
      };
      log('turns', { ...result, heapMB: jsHeapMB() });
      setTurns(result);
      setStatus('Done');
      log('done', {});
    })().catch((e) => {
      setStatus(`Error: ${String(e)}`);
      log('error', { message: String(e) });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.title} testID="bench-status">
          {status}
        </Text>
        <Pressable onPress={onClose} hitSlop={10}>
          <Text style={styles.close}>Close</Text>
        </Pressable>
      </View>
      {turnBook && !turns ? (
        <View style={{ height: readerHeight, borderBottomWidth: 1, borderColor: '#ddd' }}>
          <EpubReader
            ref={reader}
            book={turnBook}
            theme={{ fontSize }}
            initialLocation={6}
            onReady={() => readyResolve.current?.()}
            onLocationChange={(loc) => {
              const w = locationWaiters.current;
              locationWaiters.current = [];
              w.forEach((fn) => fn(loc));
            }}
          />
        </View>
      ) : null}
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
        {books.map((b) => (
          <View key={b.id} style={styles.card}>
            <Text style={styles.h}>{b.id}</Text>
            <Text style={styles.mono}>
              {`read ${b.readMs}ms · open ${b.openMs}ms · ${b.sections} chapters · ${b.pages} pages · ${b.chars} chars\n` +
                `chapter layout median ${b.coldChapterMs.median}ms · p95 ${b.coldChapterMs.p95}ms · max ${b.coldChapterMs.max}ms · total ${b.coldChapterMs.total}ms\n` +
                `stages ${JSON.stringify(b.stageTotalsMs)}\n` +
                `picture median ${b.pictureMs.median}ms · p95 ${b.pictureMs.p95}ms · max ${b.pictureMs.max}ms\n` +
                `typeset ${b.charsPerMs} chars/ms · JS heap ${b.heapAfterMB ?? '?'}MB`}
            </Text>
          </View>
        ))}
        {turns ? (
          <View style={styles.card}>
            <Text style={styles.h}>page turns</Text>
            <Text style={styles.mono}>
              {`${turns.turns} turns · overhead median ${turns.latencyMs.median}ms · p95 ${turns.latencyMs.p95}ms · max ${turns.latencyMs.max}ms\n` +
                `${turns.chapterCrossings} chapter crossings · median ${turns.crossingLatencyMs.median}ms · max ${turns.crossingLatencyMs.max}ms\n` +
                `JS frames ${turns.jsFrames.count} · ${turns.jsFrames.avgFps} fps · >34ms ${turns.jsFrames.over34ms} · >50ms ${turns.jsFrames.over50ms} · longest ${turns.jsFrames.longestMs}ms\n` +
                `relayout (font 18→22) ${turns.relayoutMs}ms`}
            </Text>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#fff', paddingTop: 50 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 8 },
  title: { fontSize: 15, fontWeight: '600', flex: 1 },
  close: { color: '#1a5fb4', fontWeight: '600', fontSize: 16 },
  card: { padding: 12, borderRadius: 10, backgroundColor: '#f4f4f4' },
  h: { fontWeight: '700', marginBottom: 4 },
  mono: { fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }), fontSize: 11, lineHeight: 16 },
});
