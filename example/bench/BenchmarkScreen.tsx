/**
 * Automated A/B benchmark. Started from the library screen or a deep link:
 *   epubbench://run?variants=baseline,builderReuse&iterations=3&phases=open,pipeline,reader,search
 * Iteration 0 is a warm-up and is discarded; variant order alternates per iteration
 * (rotated: A B C, B C A, C A B, …) to cancel drift. Results are written to
 * Documents/bench-<timestamp>.json and `[perf]` markers are logged for the host script.
 */
import { Book } from 'expo-epub-reader';
import { File, Paths } from 'expo-file-system';
import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { ReaderHarness } from './ReaderHarness';
import { BOOKS, bookBytes, runOpen, runPipeline, runSearch, type Metrics } from './compute';
import { runCoverage, type QaIssue } from './coverage';
import { calibrate, median } from './stats';
import { flagsFor } from './variants';

export type Phase = 'open' | 'pipeline' | 'reader' | 'scroll' | 'load' | 'busy' | 'search' | 'coverage';

export interface BenchConfig {
  variants: string[];
  iterations: number;
  phases: Phase[];
  label?: string;
}

export const DEFAULT_CONFIG: BenchConfig = {
  variants: ['baseline'],
  iterations: 3,
  phases: ['open', 'pipeline', 'reader', 'search'],
};

export function parseBenchUrl(url: string): BenchConfig | null {
  const m = url.match(/^epubbench:\/\/run\??(.*)$/);
  if (!m) return null;
  const params = new Map<string, string>();
  for (const pair of m[1].split('&').filter(Boolean)) {
    const [k, v = ''] = pair.split('=');
    params.set(decodeURIComponent(k), decodeURIComponent(v));
  }
  return {
    variants: (params.get('variants') ?? 'baseline').split(',').filter(Boolean),
    iterations: Math.max(1, parseInt(params.get('iterations') ?? '3', 10)),
    phases: (params.get('phases') ?? DEFAULT_CONFIG.phases.join(',')).split(',').filter(Boolean) as Phase[],
    label: params.get('label') ?? undefined,
  };
}

function log(tag: string, data: object = {}) {
   
  console.log(`[perf] ${JSON.stringify({ tag, ...data })}`);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const READER_BOOK = 'crime';

interface Run {
  iter: number;
  metrics: Metrics;
}

interface VariantResult {
  flags: object;
  fingerprint: Record<string, string>;
  runs: Run[];
}

export default function BenchmarkScreen({ config, onClose }: { config: BenchConfig; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const readerHeight = height - 180;
  const [status, setStatus] = useState('Starting…');
  const [harness, setHarness] = useState<{
    key: string;
    book: Book;
    flags: object;
    scroll: boolean;
    loadBook?: Book;
    busy: boolean;
    resolve: (m: Metrics) => void;
    reject: (e: unknown) => void;
  } | null>(
    null,
  );
  const [summary, setSummary] = useState<string>('');
  const cancelled = useRef(false);

  useEffect(() => {
    cancelled.current = false;
    (async () => {
      const results: Record<string, VariantResult> = {};
      let qa: QaIssue[] = [];
      for (const v of config.variants) results[v] = { flags: flagsFor(v), fingerprint: {}, runs: [] };
      log('start', { config, platform: Platform.OS, osVersion: String(Platform.Version), dev: __DEV__, width, readerHeight });
      for (const b of BOOKS) await bookBytes(b.id);

      for (let iter = 0; iter <= config.iterations; iter++) {
        // Rotate the order every iteration so each variant runs in every position equally
        // (alternating A..F / F..A put the first variant at both ends, back to back).
        const k = iter % config.variants.length;
        const order = [...config.variants.slice(k), ...config.variants.slice(0, k)];
        for (const variant of order) {
          if (cancelled.current) return;
          const flags = flagsFor(variant);
          const metrics: Metrics = {};
          const calStart = calibrate();
          const phase = async (name: Phase, fn: () => Promise<void>) => {
            if (!config.phases.includes(name)) return;
            setStatus(`${iter === 0 ? 'warm-up' : `iteration ${iter}/${config.iterations}`} · ${variant} · ${name}`);
            log('phase', { variant, iter, phase: name, state: 'start' });
            await fn();
            log('phase', { variant, iter, phase: name, state: 'end' });
            await sleep(700); // give the host script time to sample memory
          };

          await phase('open', async () => {
            for (const b of BOOKS) Object.assign(metrics, await runOpen(b.id, flags));
          });
          await phase('pipeline', async () => {
            for (const b of BOOKS) {
              const r = await runPipeline(b.id, flags, { width, height: readerHeight });
              Object.assign(metrics, r.metrics);
              results[variant].fingerprint[b.id] = r.fingerprint;
            }
          });
          await phase('reader', async () => {
            const book = await Book.open(await bookBytes(READER_BOOK), { experiments: flags });
            const loadBook = config.phases.includes('load') ? await Book.open(await bookBytes(READER_BOOK), { experiments: flags }) : undefined;
            const m = await new Promise<Metrics>((resolve, reject) =>
              setHarness({ key: `${variant}-${iter}`, book, flags, scroll: config.phases.includes('scroll'), loadBook, busy: config.phases.includes('busy'), resolve, reject }),
            );
            setHarness(null);
            await sleep(300);
            book.destroy();
            loadBook?.destroy();
            Object.assign(metrics, m);
          });
          await phase('coverage', async () => {
            const r = await runCoverage(width, readerHeight);
            Object.assign(metrics, r.metrics);
            qa = r.issues;
          });
          await phase('search', async () => {
            Object.assign(metrics, await runSearch(READER_BOOK, flags));
          });

          // control workload before and after: the slower one tells if the device was busy
          metrics['env.calibrationMs'] = Math.max(calStart, calibrate());
          if (iter > 0) results[variant].runs.push({ iter, metrics });
          log('variant', { variant, iter, keys: Object.keys(metrics).length });
        }
      }

      const doc = {
        startedAt: new Date().toISOString(),
        platform: Platform.OS,
        osVersion: String(Platform.Version),
        dev: __DEV__,
        window: { width, height, readerHeight },
        config,
        results,
        qa: qa.slice(0, 600),
        qaTotal: qa.length,
      };
      const name = `bench-${Date.now()}.json`;
      const file = new File(Paths.document, name);
      file.create({ overwrite: true });
      file.write(JSON.stringify(doc));
      log('saved', { file: name });
      // Release Android builds can't be read with run-as, so also stream the result
      // through the log in chunks (logcat truncates lines around 4 KB).
      const json = JSON.stringify(doc);
      const CHUNK = 2500;
      const total = Math.ceil(json.length / CHUNK);
      for (let i = 0; i < total; i++) {
        log('chunk', { i, n: total, d: json.slice(i * CHUNK, (i + 1) * CHUNK) });
        if (i % 20 === 19) await sleep(20); // avoid log rate limiting
      }

      // short on-screen summary: median of a few headline metrics
      const keys = ['crime.pipeline.total', 'turn.latencyP50', 'turn.commitP50', 'frame.over16pct', 'relayout.to24Ms'];
      setSummary(
        config.variants
          .map((v) => {
            const runs = results[v].runs;
            return `${v}\n` + keys.map((k) => `  ${k}: ${median(runs.map((r) => r.metrics[k]).filter((x) => x !== undefined)).toFixed(1)}`).join('\n');
          })
          .join('\n'),
      );
      setStatus('Done');
      log('done', { file: name });
    })().catch((e) => {
      setStatus(`Error: ${String(e)}`);
      log('error', { message: String(e) });
    });
    return () => {
      cancelled.current = true;
    };
     
  }, []);

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.title} numberOfLines={2}>
          {status}
        </Text>
        <Pressable onPress={onClose} hitSlop={10}>
          <Text style={styles.close}>Close</Text>
        </Pressable>
      </View>
      {harness ? (
        <ReaderHarness
          key={harness.key}
          book={harness.book}
          flags={harness.flags}
          scroll={harness.scroll}
          loadBook={harness.loadBook}
          busy={harness.busy}
          height={readerHeight}
          onDone={harness.resolve}
          onError={harness.reject}
        />
      ) : null}
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        <Text style={styles.mono}>{summary}</Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#fff', paddingTop: 50 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 8, gap: 8 },
  title: { fontSize: 14, fontWeight: '600', flex: 1 },
  close: { color: '#1a5fb4', fontWeight: '600', fontSize: 16 },
  mono: { fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }), fontSize: 11, lineHeight: 16 },
});
