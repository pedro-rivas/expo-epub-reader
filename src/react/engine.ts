/**
 * Non-React reader engine: caches chapter content/layouts/pictures for one book and
 * resolves navigation targets (CFI, href#fragment, spine index) to pages.
 */
import { PixelRatio } from 'react-native';
import { Skia, type SkImage, type SkPicture, type SkTypefaceFontProvider } from 'react-native-skia';

import { StyleResolver, parseStyleSheet, stylesheetRefs, type StyleSheet } from '../content/css';
import { htmlToBlocks, locateDomPosition, type ChapterContent } from '../content/htmlToBlocks';
import type { Book } from '../core/book';
import { EpubCFI } from '../core/epubcfi';
import type { Section } from '../core/section';
import { isAbsoluteUrl, resolveFrom, splitFragment } from '../core/utils/path';
import type { Document } from '../core/utils/xml';
import { layoutExperimentKey, resolveExperiments, type ExperimentFlags } from '../experiments';
import { disposeLater } from '../layout/dispose';
import { ImageCache } from '../layout/images';
import type { PagePosition } from '../layout/paginator';
import { layoutKey, type ReaderTheme } from '../layout/theme';
import { ChapterLayout, layoutChapter } from '../layout/typesetter';
import { now, type Metric, type MetricListener } from '../perf';

export interface EngineOptions {
  /** Receives timing metrics for each pipeline stage (parse, layout, picture…). */
  onMetric?: MetricListener;
  theme: ReaderTheme;
  width: number;
  height: number;
  fontProvider?: SkTypefaceFontProvider | null;
  /** Performance experiments (see src/experiments.ts). */
  experiments?: Partial<ExperimentFlags>;
  /**
   * Apply the book's own stylesheets (default true): alignment, indents, margins, font
   * sizes/styles. Colours, font families and page margins stay under the reader's control.
   */
  publisherStyles?: boolean;
}

/** What the pager draws for one page. */
export interface PageDrawable {
  picture?: SkPicture;
  image?: SkImage;
}

/** Live object counts, for benchmarks and debugging. */
export interface EngineStats {
  layouts: number;
  contents: number;
  pictures: number;
  pageImages: number;
  paragraphs: number;
  decodedImages: number;
}

export interface ResolvedTarget {
  section: number;
  /** Page index inside the section, or -1 for "last page". */
  page: number;
  /** Exact block/char position of the target (used by the scrolled flow). */
  pos?: PagePosition;
}

/** Location reported to the app. */
export interface ReaderLocation {
  cfi: string;
  href: string;
  sectionIndex: number;
  page: number;
  totalPagesInSection: number;
  /** 0..1 progress through the whole book (spine-weighted). */
  progress: number;
  atStart: boolean;
  atEnd: boolean;
}

/** Parsed chapters (DOM + blocks) kept for fast relayout/CFI resolution. */
const MAX_CONTENTS = 6;

export class ReaderEngine {
  readonly images: ImageCache;
  private opts: EngineOptions;
  private key: string;
  private contents = new Map<number, Promise<ChapterContent>>();
  private layouts = new Map<number, Promise<ChapterLayout>>();
  private ready = new Map<number, ChapterLayout>();
  private pictures = new Map<string, PageDrawable>();
  private flags: ExperimentFlags;
  private lru: number[] = [];
  private contentLru: number[] = [];
  private generation = 0;

  constructor(
    readonly book: Book,
    opts: EngineOptions,
  ) {
    this.opts = opts;
    this.flags = resolveExperiments(opts.experiments);
    this.key = this.computeKey(opts);
    this.images = new ImageCache(book);
    // Forward the book's read/parse timings to this engine's listener.
    const previous = book.onMetric;
    book.onMetric = (m) => {
      previous?.(m);
      this.emit(m);
    };
  }

  private computeKey(opts: EngineOptions): string {
    return `${layoutKey(opts.theme, opts.width, opts.height)}|${layoutExperimentKey(resolveExperiments(opts.experiments))}|css:${opts.publisherStyles !== false}`;
  }

  get experiments(): ExperimentFlags {
    return this.flags;
  }

  private emit(metric: Metric): void {
    try {
      this.opts.onMetric?.(metric);
    } catch {
      // listener errors must not break rendering
    }
  }

  get theme(): ReaderTheme {
    return this.opts.theme;
  }

  /** Update theme/size. Returns true when existing layouts were invalidated. */
  setOptions(opts: EngineOptions): boolean {
    const key = this.computeKey(opts);
    this.flags = resolveExperiments(opts.experiments);
    const spacingChanged =
      opts.theme.paragraphSpacing !== this.opts.theme.paragraphSpacing || (opts.publisherStyles !== false) !== (this.opts.publisherStyles !== false);
    const fontChanged = opts.fontProvider !== this.opts.fontProvider;
    this.opts = opts;
    if (key === this.key && !fontChanged) return false;
    this.key = key;
    if (spacingChanged) this.contents.clear();
    this.invalidateLayouts();
    return true;
  }

  private invalidateLayouts(): void {
    this.generation++;
    for (const l of this.ready.values()) l.dispose();
    for (const d of this.pictures.values()) disposeLater(d.picture, d.image);
    this.ready.clear();
    this.layouts.clear();
    this.pictures.clear();
    this.lru = [];
  }

  get sectionCount(): number {
    return this.book.spine.length;
  }

  section(index: number): Section | undefined {
    return this.book.spine.get(index);
  }

  /** Parsed stylesheet files, by archive path (shared by every chapter that links them). */
  private sheets = new Map<string, Promise<StyleSheet | null>>();
  /** Resolvers by the list of linked sheets (most chapters link the same ones). */
  private resolvers = new Map<string, StyleResolver>();

  private sheet(path: string): Promise<StyleSheet | null> {
    let p = this.sheets.get(path);
    if (!p) {
      p = (this.book.has(path) ? this.book.getText(path) : Promise.resolve(''))
        .then((text) => (text ? parseStyleSheet(text) : null))
        .catch(() => null); // a broken or missing stylesheet must not break the chapter
      this.sheets.set(path, p);
    }
    return p;
  }

  /** The book's stylesheets for a chapter, or null when it has none. */
  private async stylesFor(section: Section, doc: Document): Promise<StyleResolver | null> {
    const refs = stylesheetRefs(doc);
    if (!refs.length) return null;
    const embedded = refs.some((r) => 'text' in r);
    const key = refs.map((r) => ('href' in r ? resolveFrom(section.href, r.href) : '')).join('|');
    if (!embedded) {
      const hit = this.resolvers.get(key);
      if (hit) return hit;
    }
    const sheets: StyleSheet[] = [];
    for (const r of refs) {
      const s = 'href' in r ? await this.sheet(resolveFrom(section.href, r.href.split('#')[0])) : parseStyleSheet(r.text);
      if (s) sheets.push(s);
    }
    const resolver = new StyleResolver(sheets);
    if (!embedded) this.resolvers.set(key, resolver);
    return resolver;
  }

  content(index: number): Promise<ChapterContent> {
    this.touchContent(index);
    let p = this.contents.get(index);
    if (!p) {
      const section = this.section(index);
      if (!section) return Promise.reject(new Error(`No section ${index}`));
      p = section.load().then(async (doc) => {
        const styles = this.opts.publisherStyles === false ? null : await this.stylesFor(section, doc);
        const t1 = now();
        const content = htmlToBlocks(doc, { href: section.href, paragraphSpacing: this.opts.theme.paragraphSpacing, styles });
        this.emit({ name: 'blocks', section: index, ms: now() - t1, detail: { blocks: content.blocks.length, cssRules: styles?.size ?? 0 } });
        return content;
      });
      p.catch(() => this.contents.delete(index));
      this.contents.set(index, p);
    }
    return p;
  }

  peekLayout(index: number): ChapterLayout | undefined {
    return this.ready.get(index);
  }

  layout(index: number): Promise<ChapterLayout> {
    let p = this.layouts.get(index);
    if (!p) {
      const gen = this.generation;
      const section = this.section(index);
      if (!section) return Promise.reject(new Error(`No section ${index}`));
      p = this.content(index).then(async (content) => {
        const { theme, width, height, fontProvider } = this.opts;
        const layout = await layoutChapter(section, content, {
          theme,
          width,
          height,
          fontProvider,
          images: this.images,
          experiments: this.flags,
        });
        if (gen !== this.generation) {
          layout.dispose();
          throw new Error('stale layout');
        }
        this.ready.set(index, layout);
        this.touch(index);
        const st = layout.stats;
        if (st) {
          this.emit({ name: 'images', section: index, ms: st.imagesMs, detail: { images: st.images } });
          this.emit({ name: 'typeset', section: index, ms: st.typesetMs, detail: { paragraphs: st.paragraphs, chars: st.chars } });
          this.emit({ name: 'paginate', section: index, ms: st.paginateMs, detail: { pages: st.pages } });
        }
        return layout;
      });
      p.catch(() => {
        if (this.layouts.get(index) === p) this.layouts.delete(index);
      });
      this.layouts.set(index, p);
    } else {
      this.touch(index);
    }
    return p;
  }

  private touchContent(index: number): void {
    this.contentLru = [index, ...this.contentLru.filter((i) => i !== index)];
    for (let i = this.contentLru.length - 1; i >= 0 && this.contentLru.length > MAX_CONTENTS; i--) {
      const evict = this.contentLru[i];
      if (this.lru.includes(evict)) continue; // still laid out – keep its content
      this.contentLru.splice(i, 1);
      this.contents.delete(evict);
      this.section(evict)?.unload();
    }
  }

  private touch(index: number): void {
    this.touchContent(index);
    this.lru = [index, ...this.lru.filter((i) => i !== index)];
    while (this.lru.length > Math.max(1, this.flags.maxLayouts)) {
      const evict = this.lru.pop()!;
      const l = this.ready.get(evict);
      this.ready.delete(evict);
      this.layouts.delete(evict);
      for (const [k, d] of this.pictures) {
        if (k.startsWith(`${evict}:`) || k.startsWith(`t:${evict}:`)) {
          disposeLater(d.picture, d.image);
          this.pictures.delete(k);
        }
      }
      l?.dispose();
    }
  }

  /** What to draw for a page: a recorded picture, or a rasterized image (experiment). */
  page(sectionIndex: number, page: number): PageDrawable | undefined {
    const layout = this.ready.get(sectionIndex);
    if (!layout || page < 0 || page >= layout.pageCount) return undefined;
    const key = `${sectionIndex}:${page}`;
    let d = this.pictures.get(key);
    if (d) {
      // refresh LRU position
      this.pictures.delete(key);
      this.pictures.set(key, d);
      return d;
    }
    const t0 = now();
    const recorder = Skia.PictureRecorder();
    const canvas = recorder.beginRecording(Skia.XYWHRect(0, 0, layout.width, layout.height));
    layout.paintPage(canvas, page);
    const picture = recorder.finishRecordingAsPicture();
    this.emit({ name: 'picture', section: sectionIndex, ms: now() - t0, detail: { page } });
    d = { picture };
    if (this.flags.pageSurface === 'image') {
      const image = this.rasterize(picture, layout.width, layout.height, sectionIndex, page);
      if (image) {
        disposeLater(picture);
        d = { image };
      }
    }
    this.pictures.set(key, d);
    while (this.pictures.size > Math.max(3, this.flags.maxPictures)) {
      const [oldKey, old] = this.pictures.entries().next().value as [string, PageDrawable];
      this.pictures.delete(oldKey);
      disposeLater(old.picture, old.image);
    }
    return d;
  }

  /** Back-compat: the recorded picture for a page (undefined in image mode). */
  picture(sectionIndex: number, page: number): SkPicture | undefined {
    return this.page(sectionIndex, page)?.picture;
  }

  private rasterize(picture: SkPicture, width: number, height: number, section: number, page: number): SkImage | undefined {
    const t0 = now();
    try {
      const scale = PixelRatio.get();
      const surface = Skia.Surface.MakeOffscreen(Math.ceil(width * scale), Math.ceil(height * scale));
      if (!surface) return undefined;
      const canvas = surface.getCanvas();
      canvas.scale(scale, scale);
      canvas.drawPicture(picture);
      surface.flush();
      const image = surface.makeImageSnapshot();
      this.emit({ name: 'pageImage', section, ms: now() - t0, detail: { page } });
      return image;
    } catch {
      return undefined;
    }
  }

  /** Record the next `count` pages after (section, page) ahead of time. */
  prerecord(sectionIndex: number, page: number, count: number): void {
    let s = sectionIndex;
    let p = page;
    for (let i = 0; i < count; i++) {
      const layout = this.ready.get(s);
      if (!layout) return;
      p++;
      if (p >= layout.pageCount) {
        const next = this.nextLinear(s);
        if (next === undefined || !this.ready.get(next)) return;
        s = next;
        p = 0;
      }
      this.page(s, p);
    }
  }

  stats(): EngineStats {
    let paragraphs = 0;
    for (const l of this.ready.values()) paragraphs += l.stats?.paragraphs ?? 0;
    let pictures = 0;
    let pageImages = 0;
    for (const d of this.pictures.values()) {
      if (d.picture) pictures++;
      if (d.image) pageImages++;
    }
    return {
      layouts: this.ready.size,
      contents: this.contents.size,
      pictures,
      pageImages,
      paragraphs,
      decodedImages: this.images.size,
    };
  }

  /** Scroll tile `k` (strip range [k·h, (k+1)·h)) of a chapter, recorded once and cached. */
  tile(sectionIndex: number, k: number, tileHeight: number): SkPicture | undefined {
    const layout = this.ready.get(sectionIndex);
    if (!layout || k < 0) return undefined;
    const key = `t:${sectionIndex}:${k}:${tileHeight}`;
    const hit = this.pictures.get(key);
    if (hit) {
      this.pictures.delete(key);
      this.pictures.set(key, hit);
      return hit.picture;
    }
    const t0 = now();
    const recorder = Skia.PictureRecorder();
    const canvas = recorder.beginRecording(Skia.XYWHRect(0, 0, layout.width, tileHeight));
    layout.paintRange(canvas, k * tileHeight, (k + 1) * tileHeight);
    const picture = recorder.finishRecordingAsPicture();
    this.emit({ name: 'tile', section: sectionIndex, ms: now() - t0, detail: { tile: k } });
    this.pictures.set(key, { picture });
    // the scrolled list shows ~2 tiles and keeps a few around; allow a little more room
    while (this.pictures.size > Math.max(6, this.flags.maxPictures)) {
      const [oldKey, old] = this.pictures.entries().next().value as [string, PageDrawable];
      this.pictures.delete(oldKey);
      disposeLater(old.picture, old.image);
    }
    return picture;
  }

  /** Location for a scroll offset inside a chapter strip (scrolled flow). */
  scrollLocation(sectionIndex: number, offset: number, viewportHeight: number): ReaderLocation | undefined {
    const layout = this.ready.get(sectionIndex);
    const section = this.section(sectionIndex);
    if (!layout || !section) return undefined;
    const total = this.sectionCount || 1;
    const height = layout.scrollHeight;
    const y = Math.max(0, Math.min(offset, height));
    const pages = Math.max(1, Math.ceil(height / Math.max(1, viewportHeight)));
    return {
      cfi: layout.cfiAtOffset(y),
      href: section.href,
      sectionIndex,
      page: Math.min(pages - 1, Math.floor(y / Math.max(1, viewportHeight))),
      totalPagesInSection: pages,
      progress: Math.min(1, (sectionIndex + y / Math.max(1, height)) / total),
      atStart: y <= 1 && this.prevLinear(sectionIndex) === undefined,
      atEnd: y + viewportHeight >= height - 1 && this.nextLinear(sectionIndex) === undefined,
    };
  }

  // --------------------------------------------------------------- navigation --

  nextLinear(sectionIndex: number): number | undefined {
    return this.section(sectionIndex)?.next()?.index;
  }

  prevLinear(sectionIndex: number): number | undefined {
    return this.section(sectionIndex)?.prev()?.index;
  }

  /**
   * Resolve a CFI, an archive href (optionally with #fragment), a `#idref` or a spine
   * index to a section + page.
   */
  async resolve(target: string | number): Promise<ResolvedTarget | undefined> {
    const t0 = now();
    const out = await this.resolveInner(target);
    this.emit({ name: 'resolve', section: out?.section ?? -1, ms: now() - t0, detail: { cfi: typeof target === 'string' && target.startsWith('epubcfi(') ? 1 : 0 } });
    return out;
  }

  private async resolveInner(target: string | number): Promise<ResolvedTarget | undefined> {
    if (typeof target === 'number') return this.section(target) ? { section: target, page: 0, pos: { block: 0, index: 0 } } : undefined;
    if (EpubCFI.isCfiString(target)) {
      const cfi = new EpubCFI(target);
      const section = this.section(cfi.spinePos);
      if (!section) return undefined;
      const [doc, layout] = await Promise.all([section.load(), this.layout(section.index)]);
      const hit = cfi.resolve(doc);
      if (!hit) return { section: section.index, page: 0, pos: { block: 0, index: 0 } };
      const pos = locateDomPosition(layout.content, hit.node, hit.offset) ?? { block: 0, index: 0 };
      return { section: section.index, page: layout.pageForPosition(pos), pos };
    }
    if (isAbsoluteUrl(target)) return undefined;
    const [path, fragment] = splitFragment(target);
    const section = this.book.spine.get(path || target);
    if (!section) return undefined;
    if (!fragment) return { section: section.index, page: 0, pos: { block: 0, index: 0 } };
    const layout = await this.layout(section.index);
    const anchor = layout.content.anchors.get(fragment);
    if (anchor) return { section: section.index, page: layout.pageForPosition(anchor), pos: anchor };
    // Split books sometimes point at the wrong file; look for the id elsewhere.
    const other = await this.findAnchorSection(fragment, section.index);
    if (other !== undefined) {
      const otherLayout = await this.layout(other);
      const a = otherLayout.content.anchors.get(fragment);
      return { section: other, page: a ? otherLayout.pageForPosition(a) : 0, pos: a ?? { block: 0, index: 0 } };
    }
    return { section: section.index, page: 0, pos: { block: 0, index: 0 } };
  }

  private async findAnchorSection(id: string, skip: number): Promise<number | undefined> {
    for (const s of this.book.spine.spineItems) {
      if (s.index === skip) continue;
      try {
        const content = await this.content(s.index);
        if (content.anchors.has(id)) return s.index;
      } catch {
        // unreadable section – keep looking
      }
    }
    return undefined;
  }

  location(sectionIndex: number, page: number): ReaderLocation | undefined {
    const layout = this.ready.get(sectionIndex);
    const section = this.section(sectionIndex);
    if (!layout || !section) return undefined;
    const total = this.sectionCount || 1;
    const within = layout.pageCount > 1 ? page / (layout.pageCount - 1) : 1;
    return {
      cfi: layout.cfiForPage(page),
      href: section.href,
      sectionIndex,
      page,
      totalPagesInSection: layout.pageCount,
      progress: Math.min(1, (sectionIndex + within) / total),
      atStart: page === 0 && this.prevLinear(sectionIndex) === undefined,
      atEnd: page === layout.pageCount - 1 && this.nextLinear(sectionIndex) === undefined,
    };
  }

  dispose(): void {
    this.invalidateLayouts();
    this.images.clear();
    this.contents.clear();
    this.contentLru = [];
    this.sheets.clear();
    this.resolvers.clear();
  }
}
