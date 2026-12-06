/** Compute-only benchmark phases (no React): open, pipeline, search. */
import { Asset } from 'expo-asset';
import {
  Book,
  ReaderEngine,
  lightTheme,
  mergeTheme,
  perfNow,
  readFileBytes,
  type ExperimentFlags,
  type Metric,
} from 'expo-epub-reader';

import { hash, hermes, median, quantile, sum } from './stats';

export const BOOKS = [
  { id: 'alice', module: require('../assets/books/alice-illustrated.epub') },
  { id: 'wuthering', module: require('../assets/books/wuthering-heights-epub2.epub') },
  { id: 'crime', module: require('../assets/books/crime-and-punishment.epub') },
] as const;

export type BookId = (typeof BOOKS)[number]['id'];
export type Metrics = Record<string, number>;

const bytesCache = new Map<string, Uint8Array>();

/** Book bytes, read once per app session (file I/O is not what we measure). */
export async function bookBytes(id: string): Promise<Uint8Array> {
  const hit = bytesCache.get(id);
  if (hit) return hit;
  const b = BOOKS.find((x) => x.id === id)!;
  const asset = await Asset.fromModule(b.module).downloadAsync();
  const bytes = await readFileBytes(asset.localUri ?? asset.uri);
  bytesCache.set(id, bytes);
  return bytes;
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

/** Book.open with per-stage timings. */
export async function runOpen(id: string, flags: Partial<ExperimentFlags>): Promise<Metrics> {
  const bytes = await bookBytes(id);
  const stages: Record<string, number> = {};
  const t0 = perfNow();
  const book = await Book.open(bytes, { experiments: flags, onMetric: (m) => (stages[m.name] = (stages[m.name] ?? 0) + m.ms) });
  const total = perfNow() - t0;
  book.destroy();
  return {
    [`${id}.open.ms`]: total,
    [`${id}.open.index`]: stages.index ?? 0,
    [`${id}.open.opf`]: stages.opf ?? 0,
    [`${id}.open.nav`]: stages.nav ?? 0,
  };
}

export interface PipelineResult {
  metrics: Metrics;
  fingerprint: string;
}

/** Lay out every chapter and draw every page with one engine; collect stage timings. */
export async function runPipeline(
  id: string,
  flags: Partial<ExperimentFlags>,
  size: { width: number; height: number },
): Promise<PipelineResult> {
  const bytes = await bookBytes(id);
  const metrics: Metric[] = [];
  const book = await Book.open(bytes, { experiments: flags });
  const engine = new ReaderEngine(book, {
    theme: mergeTheme(lightTheme),
    width: size.width,
    height: size.height,
    experiments: flags,
    publisherStyles: (flags as { publisherStyles?: boolean }).publisherStyles,
    onMetric: (m) => metrics.push(m),
  });
  const gc0 = hermes();
  let heapPeak = gc0.heapMB;
  let paragraphsPeak = 0;
  let surfacesPeak = 0;
  let pages = 0;
  const perChapter: number[] = [];
  const fp: string[] = [];
  for (const section of book.spine.spineItems) {
    const c0 = perfNow();
    const layout = await engine.layout(section.index);
    const cfis: string[] = [];
    for (let p = 0; p < layout.pageCount; p++) {
      engine.page(section.index, p);
      cfis.push(layout.cfiForPage(p));
    }
    perChapter.push(perfNow() - c0);
    pages += layout.pageCount;
    fp.push(`${layout.pageCount}:${hash(cfis.join('|'))}`);
    const st = engine.stats();
    paragraphsPeak = Math.max(paragraphsPeak, st.paragraphs);
    surfacesPeak = Math.max(surfacesPeak, st.pictures + st.pageImages);
    heapPeak = Math.max(heapPeak, hermes().heapMB);
    await tick();
  }
  await engine.flushContentCache(); // so the next iteration reads the content cache
  const gc1 = hermes();
  const byStage: Record<string, number> = {};
  for (const m of metrics) byStage[m.name] = (byStage[m.name] ?? 0) + m.ms;
  const pics = metrics.filter((m) => m.name === 'picture' || m.name === 'pageImage').map((m) => m.ms);
  const typesetMs = byStage.typeset ?? 0;
  const chars = metrics.filter((m) => m.name === 'typeset').reduce((a, m) => a + (m.detail?.chars ?? 0), 0);
  engine.dispose();
  book.destroy();
  const out: Metrics = {
    [`${id}.pipeline.total`]: sum(perChapter),
    [`${id}.pipeline.chapterP50`]: median(perChapter),
    [`${id}.pipeline.chapterP95`]: quantile(perChapter, 0.95),
    [`${id}.pipeline.chapterMax`]: Math.max(...perChapter),
    [`${id}.pipeline.pageDrawP50`]: median(pics),
    [`${id}.pipeline.pageDrawP95`]: quantile(pics, 0.95),
    [`${id}.pipeline.charsPerMs`]: chars / Math.max(1, typesetMs),
    [`${id}.pipeline.pages`]: pages,
    [`${id}.pipeline.gcCount`]: gc1.gcCount - gc0.gcCount,
    [`${id}.pipeline.gcMs`]: gc1.gcMs - gc0.gcMs,
    [`${id}.pipeline.heapPeakMB`]: heapPeak,
    [`${id}.pipeline.liveParagraphsPeak`]: paragraphsPeak,
    [`${id}.pipeline.livePagesPeak`]: surfacesPeak,
  };
  for (const [stage, ms] of Object.entries(byStage)) out[`${id}.stage.${stage}`] = ms;
  return { metrics: out, fingerprint: hash(fp.join(',')) };
}

/** Full-text search over every chapter. */
export async function runSearch(id: string, flags: Partial<ExperimentFlags>, query = 'the'): Promise<Metrics> {
  const bytes = await bookBytes(id);
  const book = await Book.open(bytes, { experiments: flags });
  const t0 = perfNow();
  let hits = 0;
  for (const s of book.spine.spineItems) {
    hits += (await s.find(query)).length;
    s.unload();
  }
  const ms = perfNow() - t0;
  book.destroy();
  return { [`${id}.search.ms`]: ms, [`${id}.search.hits`]: hits };
}
