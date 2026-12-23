/**
 * Non-React reader engine: caches chapter content/layouts/pictures for one book and
 * resolves navigation targets (CFI, href#fragment, spine index) to pages.
 */
import { PixelRatio } from 'react-native';
import { Skia, type SkImage, type SkPath, type SkPicture, type SkRect, type SkTypeface, type SkTypefaceFontProvider } from 'react-native-skia';

import { diskContentStore, type ContentStore } from './contentStore';
import { parseRuntimeAvailable, runParseJob } from './parseRuntime';
import type { ViewRect } from './viewTypes';
import { StyleResolver, parseStyleSheet, stylesheetRefs, type StyleSheet } from '../content/css';
import { htmlToBlocks, locateDomPosition, locateStepPosition, type ChapterContent } from '../content/htmlToBlocks';
import { noteElement, noteText } from '../content/notes';
import { linkedStylesheets } from '../content/parseWorker';
import { cfiForRange, locateRange, rangeText, wordRangeAt, type ContentRange } from '../content/ranges';
import { searchContent, type SearchOptions } from '../content/search';
import { CONTENT_FORMAT, deserializeContent, serializeContent } from '../content/serialize';
import { charsBefore, textStats, type TextStats } from '../content/stats';
import type { Book } from '../core/book';
import { EpubCFI } from '../core/epubcfi';
import type { Section } from '../core/section';
import { isAbsoluteUrl, resolveFrom, splitFragment } from '../core/utils/path';
import type { Document } from '../core/utils/xml';
import { sfntFromWebFont, webFontFormat } from '../core/woff';
import { layoutExperimentKey, resolveExperiments, type ExperimentFlags } from '../experiments';
import { disposeLater } from '../layout/dispose';
import { ImageCache } from '../layout/images';
import type { PagePosition } from '../layout/paginator';
import { layoutKey, type ReaderTheme } from '../layout/theme';
import { ChapterLayout, StaleLayoutError, layoutChapter, type AccessibilityItem, type Hyphenator } from '../layout/typesetter';
import { now, type Metric, type MetricListener } from '../perf';

export interface EngineOptions {
  /** Receives timing metrics for each pipeline stage (read, parse, blocks, typeset, paginate, picture…). */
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
  /** Reading speed for the `minutesLeft…` estimates (default 230 words per minute). */
  wordsPerMinute?: number;
  /** Inserts soft hyphens into body text (see `Hyphenator`); null/undefined: no hyphenation. */
  hyphenate?: Hyphenator | null;
  /**
   * Use the fonts embedded in the book (`@font-face`) where its CSS asks for them; other
   * text keeps the theme's fonts. Fonts are registered in `fontProvider` when given, or in a
   * provider of the engine's own.
   */
  publisherFonts?: boolean;
  /**
   * Notes are shown in popups: leave `<aside epub:type="footnote">` notes out of the
   * text (they'd otherwise appear inline after their paragraph).
   */
  footnotePopups?: boolean;
  /**
   * Columns per page (default 1). With 2 each page is a two-page spread: the left and
   * right halves each have the theme's margins. For the paginated flow only.
   */
  columns?: number;
  /**
   * Lay out chapters written vertically (CSS `writing-mode: vertical-rl`) in vertical
   * columns (default true). For the paginated flow; scrolled reading lays them out
   * horizontally.
   */
  verticalWriting?: boolean;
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
  /** Where the page (or the scrolled view) starts: save it to come back here. */
  cfi: string;
  /**
   * Where it ends, exclusive: the start of the next page, or the end of the chapter on its
   * last page. A saved position is on screen when it lies between `cfi` and `endCfi`
   * (`EpubCFI.compare`), whatever the font size it was saved at.
   */
  endCfi: string;
  href: string;
  sectionIndex: number;
  page: number;
  totalPagesInSection: number;
  /**
   * 0..1 progress through the book's text (linear chapters, by characters): stable across
   * font sizes, themes, screens and flows. Until the book's text index is built (in the
   * background after the first page) it is an estimate: see `progressIsEstimate`.
   */
  progress: number;
  /** `progress` is still estimated from chapter positions (the text index isn't ready). */
  progressIsEstimate: boolean;
  /** 0..1 progress through the current chapter's text. */
  chapterProgress: number;
  /** Estimated reading time left in the chapter, in minutes (at `wordsPerMinute`). */
  minutesLeftInChapter: number;
  /** Estimated reading time left in the book, in minutes; undefined until the text index is ready. */
  minutesLeftInBook?: number;
  atStart: boolean;
  atEnd: boolean;
}

/** A text range drawn behind the text: a search hit, a user highlight, a note… */
export interface Highlight {
  /** Range CFI (`epubcfi(…,…,…)`), e.g. from a search hit or a selection. */
  cfiRange: string;
  /** Any CSS colour; translucent colours work best (default soft yellow). */
  color?: string;
  /** Your id, passed back by press events. */
  id?: string;
}

/** A highlight under a tap, with its rectangles (page or strip coordinates). */
export interface HighlightHit {
  highlight: Highlight;
  /** The highlighted text. */
  text: string;
  rects: SkRect[];
}

/** Taps this close to a highlight (px) count as on it. */
const HIGHLIGHT_SLOP = 4;

/** Highlight geometry for one page or scroll tile: one path per colour. */
export interface HighlightShape {
  color: string;
  path: SkPath;
}

export interface SearchHit {
  /** Range CFI of the match: pass it to `display()` or use it as a highlight. */
  cfi: string;
  sectionIndex: number;
  href: string;
  /** The match with surrounding text (`…` marks cuts). */
  excerpt: string;
  /** Position of the match inside `excerpt`. */
  excerptMatch: { start: number; end: number };
}

/** A footnote or endnote, for showing in a popup. */
export interface Footnote {
  /** Where the note lives (archive path#id): `display()` it to read it in context. */
  href: string;
  /** The note's text (paragraphs separated by newlines), without the link back. */
  text: string;
  /** The reference's marker as shown in the text ("1", "*"), when known. */
  label?: string;
  sectionIndex: number;
}

export interface BookSearchOptions extends SearchOptions {
  /** Stop searching (the iterator then ends). */
  signal?: AbortSignal;
}

/** Characters and words of every spine item (book-wide progress and reading time). */
export interface BookTextIndex {
  chars: number[];
  words: number[];
}

export const DEFAULT_WORDS_PER_MINUTE = 230;
export const DEFAULT_HIGHLIGHT_COLOR = 'rgba(255, 196, 0, 0.38)';
export const DEFAULT_SELECTION_COLOR = 'rgba(0, 122, 255, 0.26)';

/** A text selection inside one chapter. */
export interface TextSelection {
  section: number;
  range: ContentRange;
}

/** The selection reported to the app. */
export interface ReaderSelection {
  /** Range CFI: store it, highlight it (`highlights`), or `display()` it. */
  cfiRange: string;
  text: string;
  sectionIndex: number;
  /**
   * Bounds of the selected text on screen, relative to the reader's top-left corner, to
   * place a menu next to it. Undefined when none of it is on screen.
   */
  rect?: ViewRect;
}

/** Where to draw a selection handle: a caret line at (x, y), `height` tall. */
export interface CaretRect {
  x: number;
  y: number;
  height: number;
}
const NO_SHAPES: HighlightShape[] = [];
const NO_FONTS: ReadonlySet<string> = new Set();

/** Parsed chapters (DOM + blocks) kept for fast relayout/CFI resolution. */
const MAX_CONTENTS = 6;

/** Wait for an idle moment (background work must not delay frames or input). */
const idle = () =>
  new Promise<void>((r) => {
    const ric = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
    if (typeof ric === 'function') ric(() => r(), { timeout: 500 });
    else setTimeout(r, 16);
  });

const nextChar = (p: PagePosition): PagePosition => ({ block: p.block, index: p.index + 1 });
const prevChar = (p: PagePosition): PagePosition => ({ block: p.block, index: Math.max(0, p.index - 1) });

export class ReaderEngine {
  readonly images: ImageCache;
  private opts: EngineOptions;
  private key: string;
  private contents = new Map<number, Promise<ChapterContent>>();
  private layouts = new Map<number, Promise<ChapterLayout>>();
  private ready = new Map<number, ChapterLayout>();
  /** Layouts still being built progressively (time-sliced); pages listed are final. */
  private partial = new Map<number, ChapterLayout>();
  /** Listeners waiting for progress on a section's layout. */
  private progress = new Map<number, Set<() => void>>();
  /** Sections requested in the foreground: their sliced layout doesn't yield. */
  private urgent = new Set<number>();
  private pictures = new Map<string, PageDrawable>();
  private flags: ExperimentFlags;
  private lru: number[] = [];
  /** Scroll tiles on display (`t:section:tile`), once per holder. */
  private held: string[] = [];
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
    // Forward the book's read/parse timings to this engine's listener (unhooked on dispose).
    const previous = book.onMetric;
    const forward: MetricListener = (m) => {
      previous?.(m);
      if (!this.disposed) this.emit(m);
    };
    book.onMetric = forward;
    this.unhookMetrics = () => {
      if (book.onMetric === forward) book.onMetric = previous;
    };
  }

  private unhookMetrics: () => void;

  private computeKey(opts: EngineOptions): string {
    return `${layoutKey(opts.theme, opts.width, opts.height)}|${layoutExperimentKey(resolveExperiments(opts.experiments))}|css:${opts.publisherStyles !== false}|fn:${!!opts.footnotePopups}|pf:${!!opts.publisherFonts}|cols:${opts.columns ?? 1}|vw:${opts.verticalWriting !== false && this.verticalBook}`;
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
    // these change htmlToBlocks' output (see contentKey)
    const contentChanged =
      opts.theme.paragraphSpacing !== this.opts.theme.paragraphSpacing ||
      (opts.publisherStyles !== false) !== (this.opts.publisherStyles !== false) ||
      !!opts.footnotePopups !== !!this.opts.footnotePopups;
    const fontChanged = opts.fontProvider !== this.opts.fontProvider || (opts.hyphenate ?? null) !== (this.opts.hyphenate ?? null);
    if (opts.fontProvider !== this.opts.fontProvider || !!opts.publisherFonts !== !!this.opts.publisherFonts) {
      // embedded fonts live in the font provider: register them again
      this.bookFonts = undefined;
      this.fontHost = undefined;
      if (!!opts.publisherFonts !== !!this.opts.publisherFonts) this.contents.clear();
    }
    this.opts = opts;
    if (key === this.key && !fontChanged) return false;
    this.key = key;
    if (contentChanged) this.contents.clear();
    this.invalidateLayouts();
    return true;
  }

  private invalidateLayouts(): void {
    this.generation++;
    this.highlightRanges.clear();
    this.highlightShapes.clear();
    for (const l of this.ready.values()) l.dispose();
    for (const d of this.pictures.values()) disposeLater(d.picture, d.image);
    this.ready.clear();
    this.layouts.clear();
    // in-flight progressive layouts see the new generation and dispose themselves
    this.partial.clear();
    this.urgent.clear();
    this.pictures.clear();
    this.lru = [];
  }

  /** Changes whenever the pages are made anew: a page number only counts within one generation. */
  get layoutGeneration(): number {
    return this.generation;
  }

  get sectionCount(): number {
    return this.book.spine.length;
  }

  section(index: number): Section | undefined {
    return this.book.spine.get(index);
  }

  /** Content store override (tests); defaults to the on-disk store. */
  store?: ContentStore;
  private pendingWrites = new Set<Promise<void>>();

  /**
   * Book identity for cached content and text indexes: identifier + modification date +
   * spine/manifest sizes (editions sharing an identifier usually differ in one of them).
   */
  private editionKey(): string {
    const b = this.book;
    return `${b.key()}|${b.metadata.modified_date}|${b.spine.length}|${Object.keys(b.manifest).length}`;
  }

  /** Everything that changes htmlToBlocks output is part of the key. */
  private contentKey(section: Section): string {
    return `${CONTENT_FORMAT}|${this.editionKey()}|${section.href}|ps=${this.opts.theme.paragraphSpacing}|css=${this.opts.publisherStyles !== false}|fn=${!!this.opts.footnotePopups}|pf=${!!this.opts.publisherFonts}`;
  }

  /** Serialize + write after the current work (the first page) is done. */
  private writeLater(store: ContentStore, key: string, content: ChapterContent, index: number): void {
    const w = new Promise<void>((r) => setTimeout(r, 300))
      .then(() => {
        const t0 = now();
        const json = serializeContent(content);
        const done = store.set(key, json);
        this.emit({ name: 'cacheWrite', section: index, ms: now() - t0, detail: { bytes: json.length } });
        return done;
      })
      .catch(() => {});
    this.pendingWrites.add(w);
    w.finally(() => this.pendingWrites.delete(w));
  }

  private workerFailed = false;
  private cssTexts = new Map<string, Promise<string | null>>();

  /** Parse a chapter on the background runtime (read + CSS loading stay here). */
  private async parseOffThread(section: Section, index: number): Promise<ChapterContent> {
    const t0 = now();
    const text = await this.book.getText(section.href);
    let css: Record<string, string> | null = null;
    if (this.opts.publisherStyles !== false) {
      css = {};
      for (const href of linkedStylesheets(text)) {
        const path = resolveFrom(section.href, href.split('#')[0]);
        let p = this.cssTexts.get(path);
        if (!p) {
          p = this.book.has(path) ? this.book.getText(path).catch(() => null) : Promise.resolve(null);
          this.cssTexts.set(path, p);
        }
        const t = await p;
        if (t) css[path] = t;
      }
    }
    const t1 = now();
    const json = await runParseJob({
      text,
      mime: section.mediaType === 'text/html' ? 'text/html' : 'application/xhtml+xml',
      href: section.href,
      paragraphSpacing: this.opts.theme.paragraphSpacing,
      hideFootnotes: !!this.opts.footnotePopups,
      embeddedFonts: [...(await this.embeddedFonts())],
      css,
    });
    const t2 = now();
    const content = deserializeContent(json);
    if (!content) throw new Error('worker returned unreadable content');
    // read: JS thread; blocks: JS-thread cost of receiving the result; worker: wall time off-thread
    this.emit({ name: 'read', section: index, ms: t1 - t0 });
    this.emit({ name: 'blocks', section: index, ms: now() - t2, detail: { blocks: content.blocks.length, worker: 1, workerWallMs: t2 - t1 } });
    return content;
  }

  /** Wait for pending content-cache writes (benchmarks, tests). */
  async flushContentCache(): Promise<void> {
    while (this.pendingWrites.size) await Promise.all([...this.pendingWrites]);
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

  // ------------------------------------------------------------ page direction --

  private bookDirection?: Promise<'ltr' | 'rtl'>;
  private knownDirection?: 'ltr' | 'rtl';
  /**
   * The book writes vertically somewhere (its CSS, or a chapter parsed so far): only then do
   * layouts depend on `verticalWriting` (horizontal books keep theirs across a flow switch).
   */
  private verticalBook = false;

  /**
   * The order pages turn in: right to left when the spine says so
   * (`page-progression-direction="rtl"`) or the book's CSS writes vertically
   * (`writing-mode: vertical-rl`, Japanese and Chinese books); else left to right. Known
   * once the first chapter is laid out.
   */
  get pageDirection(): 'ltr' | 'rtl' {
    return this.knownDirection ?? (this.book.packaging.metadata.direction === 'rtl' ? 'rtl' : 'ltr');
  }

  private direction(): Promise<'ltr' | 'rtl'> {
    this.bookDirection ??= this.findDirection()
      .catch((): 'ltr' => 'ltr')
      .then((d) => (this.knownDirection = d));
    return this.bookDirection;
  }

  private async findDirection(): Promise<'ltr' | 'rtl'> {
    if (this.book.packaging.metadata.direction === 'rtl') return 'rtl';
    // vertical writing turns pages right to left, whatever the spine says
    if (this.verticalBook) return 'rtl';
    for (const item of Object.values(this.book.manifest)) {
      if (item.type !== 'text/css' && !item.href.toLowerCase().endsWith('.css')) continue;
      const path = this.book.resolve(item.href);
      const css = this.book.has(path) ? await this.book.getText(path) : '';
      if (/writing-mode\s*:\s*(vertical-rl|tb-rl)\b/i.test(css)) {
        this.foundVertical();
        return 'rtl';
      }
    }
    return 'ltr';
  }

  /** The book writes vertically: from now on its layouts depend on `verticalWriting`. */
  private foundVertical(): void {
    if (this.verticalBook) return;
    this.verticalBook = true;
    this.key = this.computeKey(this.opts);
  }

  // ------------------------------------------------------------ embedded fonts --

  private bookFonts?: Promise<ReadonlySet<string>>;
  /** The provider holding the book's fonts (the app's `fontProvider`, or our own). */
  private fontHost?: SkTypefaceFontProvider;

  /**
   * Families of the book's embedded fonts (lower-case), loaded and registered once per
   * book when `publisherFonts` is on; an empty set otherwise.
   */
  private embeddedFonts(): Promise<ReadonlySet<string>> {
    if (!this.opts.publisherFonts) return Promise.resolve(NO_FONTS);
    if (!this.bookFonts) this.bookFonts = this.loadBookFonts().catch(() => NO_FONTS);
    return this.bookFonts;
  }

  private async loadBookFonts(): Promise<ReadonlySet<string>> {
    const families = new Set<string>();
    const t0 = now();
    for (const item of Object.values(this.book.manifest)) {
      if (item.type !== 'text/css' && !item.href.toLowerCase().endsWith('.css')) continue;
      const cssPath = this.book.resolve(item.href);
      const sheet = await this.sheet(cssPath);
      for (const face of sheet?.fontFaces ?? []) {
        // the face's sources in order; WOFF2 (a slow decode in JS) only when no other loads
        const woff2: Uint8Array[] = [];
        let typeface: SkTypeface | null = null;
        for (const url of face.urls) {
          if (isAbsoluteUrl(url) || url.startsWith('data:')) continue;
          const fontPath = resolveFrom(cssPath, url.split('#')[0]);
          if (!this.book.has(fontPath)) continue;
          try {
            const bytes = await this.book.fontBytes(fontPath);
            const format = webFontFormat(bytes);
            if (format === 'woff2') {
              woff2.push(bytes);
              continue;
            }
            const sfnt = format ? sfntFromWebFont(bytes) : bytes;
            typeface = sfnt && Skia.Typeface.MakeFromData(Skia.Data.fromBytes(sfnt));
            if (typeface) break; // else an unsupported format: try the next url
          } catch {
            // a broken font file only loses that source
          }
        }
        for (const bytes of typeface ? [] : woff2) {
          const sfnt = sfntFromWebFont(bytes);
          typeface = sfnt && Skia.Typeface.MakeFromData(Skia.Data.fromBytes(sfnt));
          if (typeface) break;
        }
        if (!typeface) continue;
        this.fontHost ??= this.opts.fontProvider ?? Skia.TypefaceFontProvider.Make();
        this.fontHost.registerFont(typeface, face.family);
        families.add(face.family.toLowerCase());
      }
    }
    this.emit({ name: 'fonts', section: -1, ms: now() - t0, detail: { families: families.size } });
    return families;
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
      const store = this.flags.contentCache === 'disk' ? (this.store ?? diskContentStore()) : null;
      const key = this.contentKey(section);
      p = (async () => {
        if (store) {
          const t0 = now();
          const json = await store.get(key);
          const cached = json ? deserializeContent(json) : undefined;
          if (cached) {
            this.emit({ name: 'blocks', section: index, ms: now() - t0, detail: { blocks: cached.blocks.length, cached: 1 } });
            return cached;
          }
        }
        if (this.flags.parseThread === 'worklet' && !this.workerFailed && parseRuntimeAvailable()) {
          const fromWorker = await this.parseOffThread(section, index).catch((e) => {
            this.workerFailed = true; // e.g. not bundle mode: stay on the JS thread
            this.emit({ name: 'blocks', section: index, ms: 0, detail: { workerError: 1 } });
            // opt-in experiment: say once why it fell back (also in release builds)
            console.warn(`[perf] ${JSON.stringify({ tag: 'workerError', message: String(e?.stack ?? e).slice(0, 600) })}`);
            return undefined;
          });
          if (fromWorker) {
            if (store) this.writeLater(store, key, fromWorker, index);
            return fromWorker;
          }
        }
        const doc = await section.load();
        const styles = this.opts.publisherStyles === false ? null : await this.stylesFor(section, doc);
        const t1 = now();
        const content = htmlToBlocks(doc, {
          href: section.href,
          paragraphSpacing: this.opts.theme.paragraphSpacing,
          styles,
          hideFootnotes: !!this.opts.footnotePopups,
          embeddedFonts: await this.embeddedFonts(),
        });
        this.emit({ name: 'blocks', section: index, ms: now() - t1, detail: { blocks: content.blocks.length, cssRules: styles?.size ?? 0 } });
        if (store) this.writeLater(store, key, content, index);
        return content;
      })().then((content) => {
        if (content.vertical) this.foundVertical();
        return content;
      });
      p.catch(() => {
        if (this.contents.get(index) === p) this.contents.delete(index);
      });
      this.contents.set(index, p);
    }
    return p;
  }

  /** The complete layout of a section, if ready. */
  peekLayout(index: number): ChapterLayout | undefined {
    return this.ready.get(index);
  }

  /** The complete layout, or the one still being built (check `complete`). */
  peekPartial(index: number): ChapterLayout | undefined {
    return this.ready.get(index) ?? this.partial.get(index);
  }

  private notifyProgress(index: number): void {
    const set = this.progress.get(index);
    if (set) for (const fn of [...set]) fn();
  }

  /**
   * Resolves as soon as the page (or the page containing `pos`) is final, which with
   * time-sliced layout can be well before the whole chapter is laid out. Callers that
   * need totals must still check `layout.complete` / await `layout.whenComplete`.
   */
  layoutUntil(index: number, need: { page: number } | { pos: PagePosition }): Promise<ChapterLayout> {
    // the waiter (progress listener) keeps the layout from yielding until its page is
    // final; after that the rest of the chapter continues in the background
    const full = this.layout(index, { background: true });
    const ok = (l: ChapterLayout) => l.complete || ('page' in need ? l.pages.length > need.page : l.covers(need.pos));
    const now = this.peekPartial(index);
    if (now && ok(now)) return Promise.resolve(now);
    return new Promise((resolve, reject) => {
      let set = this.progress.get(index);
      if (!set) this.progress.set(index, (set = new Set()));
      const check = () => {
        const l = this.peekPartial(index);
        if (l && ok(l)) finish(() => resolve(l));
      };
      const finish = (fn: () => void) => {
        set!.delete(check);
        fn();
      };
      set.add(check);
      full.then((l) => finish(() => resolve(l)), (e) => finish(() => reject(e)));
    });
  }

  /**
   * Lay out a section. `background: true` (prefetch) lets a time-sliced layout yield to
   * the event loop between slices; any other request — or someone waiting for one of its
   * pages — makes it run straight through.
   */
  layout(index: number, options: { background?: boolean } = {}): Promise<ChapterLayout> {
    if (!options.background) this.urgent.add(index);
    let p = this.layouts.get(index);
    if (!p) {
      const gen = this.generation;
      const section = this.section(index);
      if (!section) return Promise.reject(new Error(`No section ${index}`));
      p = this.content(index).then(async (content) => {
        const fonts = await this.embeddedFonts();
        const direction = await this.direction();
        const { theme, width, height, hyphenate } = this.opts;
        const fontProvider = fonts.size ? this.fontHost : this.opts.fontProvider;
        let started: ChapterLayout | undefined;
        const layout = await layoutChapter(
          section,
          content,
          {
            theme,
            width,
            height,
            fontProvider,
            hyphenate,
            images: this.images,
            experiments: this.flags,
            columns: this.opts.columns,
            vertical: this.opts.verticalWriting !== false,
            rtl: direction === 'rtl',
          },
          {
            onStart: (l) => {
              if (gen !== this.generation) return;
              this.partial.set(index, (started = l));
              l.onProgress(() => this.notifyProgress(index));
              this.notifyProgress(index);
            },
            isStale: () => gen !== this.generation,
            // background work yields; a chapter someone is waiting on runs straight through
            shouldYield: () => !this.urgent.has(index) && !(this.progress.get(index)?.size ?? 0),
          },
        ).catch((e) => {
          // only its own: after a change of size or theme, the chapter's new pages are already there
          if (started && this.partial.get(index) === started) this.partial.delete(index);
          if (gen === this.generation) this.urgent.delete(index);
          throw e instanceof StaleLayoutError ? new Error('stale layout') : e;
        });
        if (this.partial.get(index) === layout) this.partial.delete(index);
        if (gen === this.generation) this.urgent.delete(index);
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
    for (let i = this.lru.length - 1; i > 0 && this.lru.length > this.flags.maxLayouts; i--) {
      const evict = this.lru[i];
      if (this.held.some((h) => h.startsWith(`t:${evict}:`))) continue; // on display
      this.lru.splice(i, 1);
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
    // final pages of a partial layout never change, so they can be recorded and cached
    const layout = this.peekPartial(sectionIndex);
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
    const canvas = recorder.beginRecording(Skia.XYWHRect(0, 0, layout.pageWidth, layout.pageHeight));
    layout.paintPage(canvas, page);
    const picture = recorder.finishRecordingAsPicture();
    this.emit({ name: 'picture', section: sectionIndex, ms: now() - t0, detail: { page } });
    d = { picture };
    if (this.flags.pageSurface === 'image') {
      const image = this.rasterize(picture, layout.pageWidth, layout.pageHeight, sectionIndex, page);
      if (image) {
        disposeLater(picture);
        d = { image };
      }
    }
    this.pictures.set(key, d);
    this.trimPictures(3);
    return d;
  }

  /** Drop the oldest pages and tiles beyond `maxPictures` (and at least `min`). Tiles on display stay, and don't count: a new one, not held yet, mustn't go in their place. */
  private trimPictures(min: number): void {
    if (this.pictures.size <= Math.max(min, this.flags.maxPictures)) return;
    const loose = [...this.pictures.keys()].filter((key) => !this.held.some((h) => key.startsWith(`${h}:`)));
    for (const key of loose.slice(0, -Math.max(min, this.flags.maxPictures))) {
      const old = this.pictures.get(key)!;
      this.pictures.delete(key);
      disposeLater(old.picture, old.image);
    }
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

  /**
   * Keep a scroll tile, and its chapter's layout, while it's on display; call the result to let go.
   * A column of short chapters shows more of them at once than `maxLayouts`: without this they
   * push each other out, and each one that comes back pushes out the next, over and over.
   */
  hold(sectionIndex: number, k: number): () => void {
    const key = `t:${sectionIndex}:${k}`;
    this.held.push(key);
    let holding = true;
    return () => {
      if (holding) this.held.splice(this.held.indexOf(key), 1);
      holding = false;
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
    this.trimPictures(6);
    return picture;
  }

  /** Location for a scroll offset inside a chapter strip (scrolled flow). */
  scrollLocation(sectionIndex: number, offset: number, viewportHeight: number): ReaderLocation | undefined {
    const layout = this.ready.get(sectionIndex);
    const section = this.section(sectionIndex);
    if (!layout || !section) return undefined;
    const height = layout.scrollHeight;
    const y = Math.max(0, Math.min(offset, height));
    const pages = Math.max(1, Math.ceil(height / Math.max(1, viewportHeight)));
    return {
      cfi: layout.cfiAtOffset(y),
      endCfi: y + viewportHeight >= height ? layout.cfiForEnd() : layout.cfiAtOffset(y + viewportHeight),
      href: section.href,
      sectionIndex,
      page: Math.min(pages - 1, Math.floor(y / Math.max(1, viewportHeight))),
      totalPagesInSection: pages,
      ...this.progressAt(sectionIndex, layout, layout.positionAtOffset(y)),
      atStart: y <= 1 && this.prevLinear(sectionIndex) === undefined,
      atEnd: y + viewportHeight >= height - 1 && this.nextLinear(sectionIndex) === undefined,
    };
  }

  // ------------------------------------------------------------ reading progress --

  private statsCache = new WeakMap<ChapterContent, TextStats>();
  private statsOf(content: ChapterContent): TextStats {
    let st = this.statsCache.get(content);
    if (!st) this.statsCache.set(content, (st = textStats(content)));
    return st;
  }

  private textIndex?: { key: string; index: BookTextIndex };
  private textIndexJob?: { key: string; promise: Promise<BookTextIndex | undefined> };
  private textIndexListeners = new Set<() => void>();

  /** Everything that changes the content model's text is part of the key. */
  private textIndexKey(): string {
    return `textindex|${CONTENT_FORMAT}|${this.editionKey()}|css=${this.opts.publisherStyles !== false}|fn=${!!this.opts.footnotePopups}|pf=${!!this.opts.publisherFonts}`;
  }

  /** The book's text index, if built (see `buildTextIndex`). */
  get bookTextIndex(): BookTextIndex | undefined {
    const t = this.textIndex;
    return t && t.key === this.textIndexKey() ? t.index : undefined;
  }

  /** Called when the text index becomes available (locations can then be re-reported). */
  onTextIndex(fn: () => void): () => void {
    this.textIndexListeners.add(fn);
    return () => this.textIndexListeners.delete(fn);
  }

  /**
   * Count the text of every chapter, quietly and in the background (one chapter per idle
   * slot), or load the counts saved by an earlier run. Resolves to the index, or
   * undefined if it was superseded by an options change or the engine was disposed.
   */
  buildTextIndex(): Promise<BookTextIndex | undefined> {
    const key = this.textIndexKey();
    const have = this.bookTextIndex;
    if (have) return Promise.resolve(have);
    if (this.textIndexJob?.key === key) return this.textIndexJob.promise;
    const promise = this.computeTextIndex(key).then(
      (index) => {
        if (!index || key !== this.textIndexKey() || this.disposed) return undefined;
        this.textIndex = { key, index };
        for (const fn of [...this.textIndexListeners]) fn();
        return index;
      },
      () => undefined,
    );
    this.textIndexJob = { key, promise };
    return promise;
  }

  private async computeTextIndex(key: string): Promise<BookTextIndex | undefined> {
    const store = this.flags.contentCache === 'disk' ? (this.store ?? diskContentStore()) : null;
    const n = this.book.spine.length;
    const saved = store ? await store.get(key) : undefined;
    if (saved) {
      try {
        const doc = JSON.parse(saved) as BookTextIndex;
        if (doc.chars?.length === n && doc.words?.length === n) return doc;
      } catch {
        // rebuild
      }
    }
    const chars: number[] = [];
    const words: number[] = [];
    for (const section of this.book.spine.spineItems) {
      if (key !== this.textIndexKey() || this.disposed) return undefined;
      await idle();
      let stats: TextStats;
      try {
        stats = this.statsOf(await this.quietContent(section, store));
      } catch {
        stats = { chars: 0, words: 0, blockStarts: [] }; // unreadable chapter: no weight
      }
      chars[section.index] = stats.chars;
      words[section.index] = stats.words;
    }
    const index = { chars, words };
    if (store) store.set(key, JSON.stringify(index)).catch(() => {});
    return index;
  }

  /**
   * A chapter's content without the side effects of `content()` (no metrics, no LRU
   * churn, no cache writes): from memory, the content cache, or a quiet parse.
   */
  private async quietContent(section: Section, store: ContentStore | null): Promise<ChapterContent> {
    const known = this.contents.get(section.index);
    if (known) return known;
    if (store) {
      const json = await store.get(this.contentKey(section));
      const cached = json ? deserializeContent(json) : undefined;
      if (cached) return cached;
    }
    const wasLoaded = !!section.document;
    const doc = await section.load();
    try {
      const styles = this.opts.publisherStyles === false ? null : await this.stylesFor(section, doc);
      return htmlToBlocks(doc, {
        href: section.href,
        paragraphSpacing: this.opts.theme.paragraphSpacing,
        styles,
        hideFootnotes: !!this.opts.footnotePopups,
        embeddedFonts: await this.embeddedFonts(),
      });
    } finally {
      if (!wasLoaded && !this.contents.has(section.index)) section.unload();
    }
  }

  /** Progress fields of a location at `pos` (a page start or scroll position). */
  private progressAt(
    sectionIndex: number,
    layout: ChapterLayout,
    pos: PagePosition | undefined,
  ): Pick<ReaderLocation, 'progress' | 'progressIsEstimate' | 'chapterProgress' | 'minutesLeftInChapter' | 'minutesLeftInBook'> {
    const wpm = Math.max(1, this.opts.wordsPerMinute ?? DEFAULT_WORDS_PER_MINUTE);
    const stats = this.statsOf(layout.content);
    const before = pos ? charsBefore(stats, pos) : 0;
    // a location is the start of its page: a chapter without text (a cover, a plate) is at 0
    const chapterProgress = stats.chars > 0 ? Math.min(1, before / stats.chars) : 0;
    const chapterWordsLeft = stats.words * (1 - chapterProgress);
    const minutesLeftInChapter = chapterWordsLeft / wpm;
    const index = this.bookTextIndex;
    const section = this.section(sectionIndex);
    if (!index || !section) {
      const total = this.sectionCount || 1;
      return {
        progress: Math.min(1, (sectionIndex + chapterProgress) / total),
        progressIsEstimate: true,
        chapterProgress,
        minutesLeftInChapter,
      };
    }
    let totalChars = 0;
    let charsBeforeSection = 0;
    let wordsAfter = 0;
    for (const s of this.book.spine.spineItems) {
      if (!s.linear) continue;
      const c = index.chars[s.index] ?? 0;
      totalChars += c;
      if (s.index < sectionIndex) charsBeforeSection += c;
      if (s.index > sectionIndex) wordsAfter += index.words[s.index] ?? 0;
    }
    // non-linear chapters (notes, extras) sit at their place in the spine without weight
    const within = section.linear ? chapterProgress * (index.chars[sectionIndex] ?? 0) : 0;
    return {
      progress: totalChars > 0 ? Math.min(1, (charsBeforeSection + within) / totalChars) : 0,
      progressIsEstimate: false,
      chapterProgress,
      minutesLeftInChapter,
      minutesLeftInBook: ((section.linear ? chapterWordsLeft : 0) + wordsAfter) / wpm,
    };
  }

  /**
   * Book progress (0..1) at a CFI — e.g. to label bookmarks or highlights with a
   * percentage. Builds the text index if needed.
   */
  async progressOf(cfi: string): Promise<number | undefined> {
    const index = await this.buildTextIndex();
    const c = new EpubCFI(cfi).collapse();
    const section = this.book.spine.atCfiPosition(c.spinePos);
    if (!index || !section) return undefined;
    const content = await this.content(section.index);
    const pos = locateStepPosition(content, c.path.steps, c.path.terminal.offset ?? 0) ?? { block: 0, index: 0 };
    const stats = this.statsOf(content);
    let totalChars = 0;
    let beforeSection = 0;
    for (const s of this.book.spine.spineItems) {
      if (!s.linear) continue;
      const n = index.chars[s.index] ?? 0;
      totalChars += n;
      if (s.index < section.index) beforeSection += n;
    }
    const within = section.linear && stats.chars > 0 ? (charsBefore(stats, pos) / stats.chars) * (index.chars[section.index] ?? 0) : 0;
    return totalChars > 0 ? Math.min(1, (beforeSection + within) / totalChars) : undefined;
  }

  // --------------------------------------------------------------- navigation --

  nextLinear(sectionIndex: number): number | undefined {
    return this.section(sectionIndex)?.next()?.index;
  }

  prevLinear(sectionIndex: number): number | undefined {
    return this.section(sectionIndex)?.prev()?.index;
  }

  // ---------------------------------------------------------------- highlights --

  private highlights = new Map<number, Highlight[]>();
  /** Highlight positions per section (need the section's content). */
  private highlightRanges = new Map<number, { range: ContentRange; color: string; highlight: Highlight }[]>();
  /** Shapes per page (`p:s:page`) or tile (`t:s:k:h`). */
  private highlightShapes = new Map<string, HighlightShape[]>();

  /** Replace all highlights. Views read them through `pageHighlights` / `tileHighlights`. */
  setHighlights(list: readonly Highlight[]): void {
    this.highlights.clear();
    this.highlightRanges.clear();
    this.highlightShapes.clear();
    for (const h of list) {
      let section: Section | undefined;
      try {
        section = this.book.spine.atCfiPosition(new EpubCFI(h.cfiRange).spinePos);
      } catch {
        continue; // not a CFI
      }
      if (!section) continue;
      let arr = this.highlights.get(section.index);
      if (!arr) this.highlights.set(section.index, (arr = []));
      arr.push(h);
    }
  }

  private rangesFor(sectionIndex: number, layout: ChapterLayout): { range: ContentRange; color: string; highlight: Highlight }[] {
    let ranges = this.highlightRanges.get(sectionIndex);
    if (!ranges) {
      ranges = [];
      for (const h of this.highlights.get(sectionIndex) ?? []) {
        const range = locateRange(layout.content, h.cfiRange);
        if (range) ranges.push({ range, color: h.color ?? DEFAULT_HIGHLIGHT_COLOR, highlight: h });
      }
      this.highlightRanges.set(sectionIndex, ranges);
    }
    return ranges;
  }

  private shapes(key: string, sectionIndex: number, layout: ChapterLayout, rects: (r: ContentRange) => ReturnType<ChapterLayout['rangeRectsOnPage']>): HighlightShape[] {
    if (!this.highlights.has(sectionIndex)) return NO_SHAPES;
    let shapes = this.highlightShapes.get(key);
    if (shapes) return shapes;
    const byColor = new Map<string, ReturnType<typeof Skia.PathBuilder.Make>>();
    for (const { range, color } of this.rangesFor(sectionIndex, layout)) {
      const rs = rects(range);
      if (!rs.length) continue;
      let builder = byColor.get(color);
      if (!builder) byColor.set(color, (builder = Skia.PathBuilder.Make()));
      for (const r of rs) builder.addRRect(Skia.RRectXY(r, 2, 2));
    }
    shapes = [...byColor].map(([color, builder]): HighlightShape => ({ color, path: builder.build() }));
    if (this.highlightShapes.size > 200) this.highlightShapes.clear();
    this.highlightShapes.set(key, shapes);
    return shapes;
  }

  /** Highlight shapes for a page, in page coordinates (draw them before the page picture). */
  pageHighlights(sectionIndex: number, page: number): HighlightShape[] {
    const layout = this.peekPartial(sectionIndex);
    if (!layout || page < 0 || page >= layout.pageCount) return NO_SHAPES;
    return this.shapes(`p:${sectionIndex}:${page}`, sectionIndex, layout, (r) => layout.rangeRectsOnPage(page, r.start, r.end));
  }

  /** Highlight shapes for scroll tile `k`, in tile coordinates. */
  tileHighlights(sectionIndex: number, k: number, tileHeight: number): HighlightShape[] {
    const layout = this.ready.get(sectionIndex);
    if (!layout || k < 0) return NO_SHAPES;
    return this.shapes(`t:${sectionIndex}:${k}:${tileHeight}`, sectionIndex, layout, (r) =>
      layout.rangeRectsInStrip(r.start, r.end, k * tileHeight, (k + 1) * tileHeight),
    );
  }

  /**
   * The highlight under a point on a page (page coordinates), with its rectangles on that
   * page. Where highlights overlap, the one drawn last (later in the list) wins; `accept`
   * skips highlights that can't be pressed.
   */
  highlightAtPage(sectionIndex: number, page: number, x: number, y: number, accept: (h: Highlight) => boolean = () => true): HighlightHit | undefined {
    const layout = this.peekPartial(sectionIndex);
    if (!layout || !this.highlights.has(sectionIndex) || page < 0 || page >= layout.pageCount) return undefined;
    return this.highlightAt(sectionIndex, layout, x, y, accept, (r) => layout.rangeRectsOnPage(page, r.start, r.end));
  }

  /** Like `highlightAtPage`, for a point in a chapter's scroll strip (rects in strip coordinates). */
  highlightAtStrip(sectionIndex: number, x: number, y: number, accept: (h: Highlight) => boolean = () => true): HighlightHit | undefined {
    const layout = this.ready.get(sectionIndex);
    if (!layout || !this.highlights.has(sectionIndex)) return undefined;
    // the highlight's rects within a window around the point, moved back to strip coordinates
    const y0 = Math.max(0, y - layout.height);
    const y1 = y + layout.height;
    return this.highlightAt(sectionIndex, layout, x, y, accept, (r) =>
      layout.rangeRectsInStrip(r.start, r.end, y0, y1).map((rect) => Skia.XYWHRect(rect.x, rect.y + y0, rect.width, rect.height)),
    );
  }

  private highlightAt(
    sectionIndex: number,
    layout: ChapterLayout,
    x: number,
    y: number,
    accept: (h: Highlight) => boolean,
    rects: (r: ContentRange) => SkRect[],
  ): HighlightHit | undefined {
    const ranges = this.rangesFor(sectionIndex, layout);
    for (let i = ranges.length - 1; i >= 0; i--) {
      const { range, highlight } = ranges[i];
      if (!accept(highlight)) continue;
      const rs = rects(range);
      if (rs.some((r) => x >= r.x - HIGHLIGHT_SLOP && x <= r.x + r.width + HIGHLIGHT_SLOP && y >= r.y - HIGHLIGHT_SLOP && y <= r.y + r.height + HIGHLIGHT_SLOP)) {
        return { highlight, text: rangeText(layout.content, range), rects: rs };
      }
    }
    return undefined;
  }

  // ------------------------------------------------------------- accessibility --

  /** What a screen reader reads on a page: paragraphs, headings, images and links. */
  accessibilityOnPage(sectionIndex: number, page: number): AccessibilityItem[] {
    return this.peekPartial(sectionIndex)?.accessibilityOnPage(page) ?? [];
  }

  /** Same for scroll tile `k` (tile coordinates). */
  accessibilityInTile(sectionIndex: number, k: number, tileHeight: number): AccessibilityItem[] {
    return this.ready.get(sectionIndex)?.accessibilityInStrip(k * tileHeight, (k + 1) * tileHeight) ?? [];
  }

  // ----------------------------------------------------------------- selection --

  /** Caret position under (or nearest to) a point on a page. */
  caretOnPage(sectionIndex: number, page: number, x: number, y: number): PagePosition | undefined {
    return this.peekPartial(sectionIndex)?.caretAt(page, x, y);
  }

  /** Caret position under (or nearest to) a point in a chapter's scroll strip. */
  caretInStrip(sectionIndex: number, x: number, y: number): PagePosition | undefined {
    return this.ready.get(sectionIndex)?.caretAtStrip(x, y);
  }

  /** The word at a caret position. */
  wordAt(sectionIndex: number, pos: PagePosition): ContentRange | undefined {
    const layout = this.peekPartial(sectionIndex);
    return layout ? wordRangeAt(layout.content, pos) : undefined;
  }

  /** CFI and text of a selection (undefined if its chapter isn't laid out). */
  describeSelection(sel: TextSelection): ReaderSelection | undefined {
    const layout = this.peekPartial(sel.section);
    const section = this.section(sel.section);
    if (!layout || !section) return undefined;
    const cfiRange = cfiForRange(layout.content, sel.range, section.cfiBase);
    if (!cfiRange) return undefined;
    return { cfiRange, text: rangeText(layout.content, sel.range), sectionIndex: sel.section };
  }

  /** Rectangles of a range on a page (page coordinates); empty when it isn't on it. */
  rangeRectsOnPage(sectionIndex: number, page: number, range: ContentRange): SkRect[] {
    return this.peekPartial(sectionIndex)?.rangeRectsOnPage(page, range.start, range.end) ?? [];
  }

  /** Rectangles of a range inside strip offsets [y0, y1) of a chapter (y relative to y0). */
  rangeRectsInStrip(sectionIndex: number, range: ContentRange, y0: number, y1: number): SkRect[] {
    return this.ready.get(sectionIndex)?.rangeRectsInStrip(range.start, range.end, y0, y1) ?? [];
  }

  private pathOf(rects: ReturnType<ChapterLayout['rangeRectsOnPage']>): SkPath | null {
    if (!rects.length) return null;
    const builder = Skia.PathBuilder.Make();
    for (const r of rects) builder.addRect(r);
    return builder.build();
  }

  /** Selection shape on a page (page coordinates), or null if the range isn't on it. */
  rangePathOnPage(sectionIndex: number, page: number, range: ContentRange): SkPath | null {
    const layout = this.peekPartial(sectionIndex);
    return layout ? this.pathOf(layout.rangeRectsOnPage(page, range.start, range.end)) : null;
  }

  /** Selection shape in scroll tile `k` (tile coordinates). */
  rangePathInTile(sectionIndex: number, k: number, tileHeight: number, range: ContentRange): SkPath | null {
    const layout = this.ready.get(sectionIndex);
    return layout ? this.pathOf(layout.rangeRectsInStrip(range.start, range.end, k * tileHeight, (k + 1) * tileHeight)) : null;
  }

  /** Where the start and end handles of a range go on a page (page coordinates). */
  handlesOnPage(sectionIndex: number, page: number, range: ContentRange): { start?: CaretRect; end?: CaretRect } {
    const layout = this.peekPartial(sectionIndex);
    if (!layout) return {};
    const first = layout.rangeRectsOnPage(page, range.start, nextChar(range.start))[0];
    const lastRects = layout.rangeRectsOnPage(page, prevChar(range.end), range.end);
    const last = lastRects[lastRects.length - 1];
    return {
      start: first && { x: first.x, y: first.y, height: first.height },
      end: last && { x: last.x + last.width, y: last.y, height: last.height },
    };
  }

  /** Like `handlesOnPage`, in strip coordinates of the chapter. */
  handlesInStrip(sectionIndex: number, range: ContentRange): { start?: CaretRect; end?: CaretRect } {
    const layout = this.ready.get(sectionIndex);
    if (!layout) return {};
    const edge = (a: PagePosition, b: PagePosition, pick: 'first' | 'last'): CaretRect | undefined => {
      const top = layout.offsetForPosition(pick === 'first' ? a : b.index > 0 ? { block: b.block, index: b.index - 1 } : b);
      const rects = layout.rangeRectsInStrip(a, b, top - 2, top + this.opts.height);
      const r = pick === 'first' ? rects[0] : rects[rects.length - 1];
      if (!r) return undefined;
      return { x: pick === 'first' ? r.x : r.x + r.width, y: top - 2 + r.y, height: r.height };
    };
    return { start: edge(range.start, nextChar(range.start), 'first'), end: edge(prevChar(range.end), range.end, 'last') };
  }

  // ------------------------------------------------------------------- footnotes --

  /**
   * The note a note-reference link points at (`chapter.xhtml#fn1`), or undefined when the
   * target can't be found or has no text (then follow the link instead).
   */
  async footnote(href: string, label?: string): Promise<Footnote | undefined> {
    const [path, id] = splitFragment(href);
    if (!id) return undefined;
    const section = this.book.spine.get(path);
    if (!section) return undefined;
    const doc = await section.load();
    const el = noteElement(doc, id);
    const text = el ? noteText(el) : '';
    if (!text) return undefined;
    return { href, text, label, sectionIndex: section.index };
  }

  // -------------------------------------------------------------------- search --

  /**
   * Search the whole book in reading order, chapter by chapter (hits arrive as each
   * chapter is searched). Ignores case and accents unless `exact`.
   */
  async *search(query: string, options: BookSearchOptions = {}): AsyncGenerator<SearchHit> {
    if (!query.trim()) return;
    for (const section of this.book.spine.spineItems) {
      if (options.signal?.aborted) return;
      let content: ChapterContent;
      try {
        content = await this.content(section.index);
      } catch {
        continue; // unreadable chapter
      }
      if (options.signal?.aborted) return;
      for (const m of searchContent(content, query, options)) {
        const cfi = cfiForRange(content, m, section.cfiBase);
        if (!cfi) continue;
        yield { cfi, sectionIndex: section.index, href: section.href, excerpt: m.excerpt, excerptMatch: m.excerptMatch };
        if (options.signal?.aborted) return;
      }
      // let rendering and input run between chapters
      await new Promise<void>((r) => setTimeout(r, 0));
    }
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
      const cfi = new EpubCFI(target).collapse(); // a range goes to its start
      const section = this.book.spine.atCfiPosition(cfi.spinePos);
      if (!section) return undefined;
      const content = await this.content(section.index);
      // from the CFI's steps (no DOM needed, so cached content is enough) …
      let pos = locateStepPosition(content, cfi.path.steps, cfi.path.terminal.offset ?? 0);
      if (!pos) {
        // … or, for CFIs that don't match a known path, by resolving them in the DOM
        const doc = await section.load();
        const hit = cfi.resolve(doc);
        if (!hit) return { section: section.index, page: 0, pos: { block: 0, index: 0 } };
        pos = locateDomPosition(content, hit.node, hit.offset) ?? { block: 0, index: 0 };
      }
      const layout = await this.layoutUntil(section.index, { pos });
      return { section: section.index, page: layout.pageForPosition(pos), pos };
    }
    if (isAbsoluteUrl(target)) return undefined;
    const [path, fragment] = splitFragment(target);
    const section = this.book.spine.get(path || target);
    if (!section) return undefined;
    if (!fragment) return { section: section.index, page: 0, pos: { block: 0, index: 0 } };
    const content = await this.content(section.index);
    const anchor = content.anchors.get(fragment);
    if (anchor) {
      const layout = await this.layoutUntil(section.index, { pos: anchor });
      return { section: section.index, page: layout.pageForPosition(anchor), pos: anchor };
    }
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

  /**
   * Location of a page. While a chapter is still being laid out progressively,
   * `totalPagesInSection` is an estimate; it is reported again once complete.
   */
  location(sectionIndex: number, page: number): ReaderLocation | undefined {
    const layout = this.peekPartial(sectionIndex);
    const section = this.section(sectionIndex);
    if (!layout || !section || page >= layout.pageCount) return undefined;
    const pages = layout.estimatedPageCount;
    return {
      cfi: layout.cfiForPage(page),
      endCfi: page + 1 < layout.pageCount ? layout.cfiForPage(page + 1) : layout.cfiForEnd(),
      href: section.href,
      sectionIndex,
      page,
      totalPagesInSection: pages,
      ...this.progressAt(sectionIndex, layout, layout.pages[page]?.start),
      atStart: page === 0 && this.prevLinear(sectionIndex) === undefined,
      atEnd: layout.complete && page === layout.pageCount - 1 && this.nextLinear(sectionIndex) === undefined,
    };
  }

  private disposed = false;

  dispose(): void {
    this.disposed = true;
    this.unhookMetrics();
    this.textIndexListeners.clear();
    this.invalidateLayouts();
    this.images.clear();
    this.contents.clear();
    this.contentLru = [];
    this.sheets.clear();
    this.resolvers.clear();
  }
}
