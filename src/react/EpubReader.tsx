/**
 * <EpubReader>: owns the ReaderEngine, the reading-position anchor (a CFI) and
 * navigation, and renders either the paginated or the continuous scrolled view.
 * Switching `flow` or `pageTurn` keeps the reading position: whenever the view to render
 * changes (see readerView.ts), the anchor CFI is resolved in the new view, and positions
 * produced by restores never move the anchor (no drift).
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useReducer, useRef, useState } from 'react';
import { StyleSheet, View, useWindowDimensions, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import type { SkTypefaceFontProvider } from 'react-native-skia';

import { PagedView } from './PagedView';
import { PagedViewReanimated, pagerUiThreadAvailable } from './PagedViewReanimated';
import { ScrolledView } from './ScrolledView';
import {
  DEFAULT_SELECTION_COLOR,
  ReaderEngine,
  type BookSearchOptions,
  type Footnote,
  type Highlight,
  type ReaderLocation,
  type ReaderSelection,
  type ResolvedTarget,
  type SearchHit,
  type TextSelection,
} from './engine';
import { ReadAloud, loadSpeech, type ReadAloudMark, type ReadAloudOptions, type ReadAloudState, type SpeechSynthesizer } from './readAloud';
import { readerView, type ReaderViewKind } from './readerView';
import { spreadColumns, type ReaderFlow, type ReaderSpread } from './spread';
import type { HighlightPressHandler, Jump, PageTurn, ViewHandle, ViewProps, ViewRect } from './viewTypes';
import type { Book } from '../core/book';
import { EpubCFI } from '../core/epubcfi';
import { isEpubError } from '../core/errors';
import { isAbsoluteUrl } from '../core/utils/path';
import { resolveExperiments, type ExperimentFlags } from '../experiments';
import { mergeTheme, type ReaderTheme } from '../layout/theme';
import type { Hyphenator } from '../layout/typesetter';
import { now, type MetricListener } from '../perf';

export type { ReaderFlow, ReaderSpread } from './spread';
export { AUTO_SPREAD_MIN, spreadColumns } from './spread';

export interface EpubReaderProps {
  book: Book;
  /** 'paginated' (default): pages you swipe/tap through; 'scrolled': one continuous vertical column. */
  flow?: ReaderFlow;
  /**
   * Two-page spreads in the paginated flow: each page turn shows two pages side by side,
   * like an open book (text runs from the left page to the right one; each has the
   * theme's margins). 'none' (default): one page; 'auto': two pages when the reader is
   * landscape and at least 760×500 (tablets, an unfolded phone; not a phone on its side);
   * 'always': two pages. The scrolled flow always shows one column.
   */
  spread?: ReaderSpread;
  theme?: Partial<ReaderTheme>;
  /**
   * Apply the book's own stylesheets (default true): heading alignment, indents,
   * margins, font sizes and styles. Colours, font families and page margins always
   * follow `theme`.
   */
  publisherStyles?: boolean;
  /** Custom fonts (e.g. from Skia's `useFonts`). System fonts are used as fallback. */
  fontProvider?: SkTypefaceFontProvider | null;
  /** CFI, href (with optional #fragment) or spine index to open at. */
  initialLocation?: string | number;
  onLocationChange?: (location: ReaderLocation) => void;
  /** Tap outside links (paginated: middle zone; scrolled: anywhere). Typically toggles chrome. */
  onPress?: () => void;
  /** External link tapped (http:, mailto:, …). Internal links navigate automatically. */
  onLinkPress?: (href: string) => void;
  /**
   * Show footnotes in a popup: a tapped note reference (`epub:type="noteref"`, or a
   * superscript "1"/"*" link to a note) calls this with the note's text instead of
   * jumping to it, and `<aside epub:type="footnote">` notes are left out of the text.
   * Without it, note references are followed like any other link.
   */
  onFootnote?: (note: Footnote) => void;
  onReady?: () => void;
  onError?: (error: Error) => void;
  /** Timing metrics for each pipeline stage (parse, blocks, images, typeset, paginate, picture, tile…). */
  onMetric?: MetricListener;
  /** Performance experiments (benchmarking only; see src/experiments.ts). */
  experimental?: Partial<ExperimentFlags>;
  /** Paginated flow: fraction of the width used by the left/right tap-to-turn zones (default 0.28). */
  tapZoneWidth?: number;
  /**
   * Text ranges drawn behind the text (search hits, user highlights). Controlled: pass a
   * new array to change them; keep the same array between renders otherwise.
   */
  highlights?: readonly Highlight[];
  /**
   * Text selection (long-press a word, drag to extend, adjust with the handles; a tap
   * clears it). Called with the selection as it changes, and null when it's cleared.
   * Show your own menu (copy, highlight, share…) from it.
   */
  onSelectionChange?: (selection: ReaderSelection | null) => void;
  /** Colour of the selection (default translucent blue). */
  selectionColor?: string;
  /**
   * A tap on one of your `highlights` (links in it still work as links). You get your own
   * highlight object back, and `rect`, the highlighted text's bounds in the reader's
   * coordinates, to place a menu next to it. Without it, taps on highlights turn pages or
   * call `onPress` as usual.
   */
  onHighlightPress?: (event: HighlightPress) => void;
  /**
   * Book-wide progress by text (default true): after the first page, the text of every
   * chapter is counted in the background (once per book; the counts are cached), making
   * `progress` exact and `minutesLeftInBook` available. Until then `progress` is an
   * estimate (`progressIsEstimate`).
   */
  bookProgress?: boolean;
  /** Reading speed for the `minutesLeft…` estimates (default 230 words per minute). */
  wordsPerMinute?: number;
  /**
   * Scale `theme.fontSize` by the system text size setting (Dynamic Type / Android font
   * size), updating when it changes. Off by default: most reading apps offer their own
   * font-size control.
   */
  respectSystemFontScale?: boolean;
  /**
   * Hyphenation: a function that inserts soft hyphens (U+00AD) into text, e.g.
   * `hyphenateSync` from the `hyphen` package (`import { hyphenateSync } from 'hyphen/en'`).
   * Applied to body paragraphs at layout time; the book's text, positions and search are
   * unchanged. Keep the function identity stable (changing it re-lays out the book).
   */
  hyphenate?: Hyphenator | null;
  /**
   * Use the fonts embedded in the book where its stylesheets ask for them (default false:
   * the theme's fonts everywhere). Obfuscated fonts are decoded. With `fontProvider`, the
   * book's fonts are registered in it.
   */
  publisherFonts?: boolean;
  /**
   * Invisible accessible elements over the page text, so VoiceOver / TalkBack can read
   * it (the page itself is a canvas). 'auto' (default): only while a screen reader is
   * running; 'always': also for Switch Control / Voice Control users (and testing);
   * 'off': never.
   */
  accessibilityLayer?: 'auto' | 'always' | 'off';
  /**
   * How pages turn in the paginated flow: 'slide' (default), or 'curl': the page curls
   * like paper, its corner following your finger (taps and `next()`/`prev()` curl it too).
   * The curl runs on the UI thread and needs the optional react-native-reanimated,
   * react-native-worklets and react-native-gesture-handler; without them pages slide.
   * With reduce motion on, pages change without animating either way.
   */
  pageTurn?: PageTurn;
  /** Read aloud (`ref.readAloud`): called when reading starts, pauses, moves to another sentence or stops. */
  onReadAloudChange?: (state: ReadAloudState) => void;
  /**
   * Colours of the sentence and the word being read aloud, drawn like highlights
   * (null: don't draw). Defaults: translucent blue, stronger for the word.
   */
  readAloudColors?: { sentence?: string | null; word?: string | null };
  /** The speech engine for read aloud (default `expo-speech`), e.g. a cloud voice with the same API. */
  speechSynthesizer?: SpeechSynthesizer;
  style?: StyleProp<ViewStyle>;
}

export interface HighlightPress {
  /** The highlight from your `highlights` prop (the same object). */
  highlight: Highlight;
  /** The highlighted text. */
  text: string;
  /** Bounds of the highlighted text on screen, relative to the reader's top-left corner. */
  rect: ViewRect;
}

/** Read the book aloud with the system voice (needs `expo-speech`). */
export interface ReadAloudControls {
  /**
   * Start reading at `from` (a CFI), else at the selection, else at the top of the
   * current page, and go on through the following chapters. The page follows the voice.
   */
  start(options?: ReadAloudOptions & { from?: string }): Promise<void>;
  /** Stop the voice; `resume()` goes on from the current word. */
  pause(): Promise<void>;
  resume(): void;
  /** Stop reading. */
  stop(): Promise<void>;
  /** Skip sentences forward (or back, negative); default 1. */
  skip(sentences?: number): Promise<void>;
  /** Change rate, pitch, voice or language (a playing sentence restarts at its current word). */
  setOptions(options: ReadAloudOptions): void;
  getState(): ReadAloudState;
}

export const DEFAULT_READ_ALOUD_SENTENCE_COLOR = 'rgba(64, 132, 255, 0.16)';
export const DEFAULT_READ_ALOUD_WORD_COLOR = 'rgba(64, 132, 255, 0.34)';

export interface EpubReaderRef {
  /** Paginated: next page. Scrolled: scroll down one screen. */
  next(): void;
  prev(): void;
  /** Go to a CFI, href (`OEBPS/ch2.xhtml#sec`), `#idref` or spine index. */
  display(target: string | number): Promise<boolean>;
  getLocation(): ReaderLocation | undefined;
  /**
   * Search the whole book (ignores case and accents unless `exact`). Hits arrive chapter
   * by chapter; stop early with `options.signal` or by breaking out of the loop.
   *
   * ```ts
   * for await (const hit of reader.current!.search('raskolnikov')) results.push(hit);
   * ```
   */
  search(query: string, options?: BookSearchOptions): AsyncGenerator<SearchHit>;
  /** Book progress (0..1) at a CFI, e.g. to label bookmarks; builds the text index if needed. */
  progressOf(cfi: string): Promise<number | undefined>;
  /** The current text selection, if any. */
  getSelection(): ReaderSelection | undefined;
  clearSelection(): void;
  /** Read the book aloud with the system voice (needs `expo-speech`). */
  readAloud: ReadAloudControls;
}

const isCfi = (t: unknown): t is string => typeof t === 'string' && t.startsWith('epubcfi(');

async function* noResults(): AsyncGenerator<SearchHit> {}

export const EpubReader = forwardRef<EpubReaderRef, EpubReaderProps>(function EpubReader(props, ref) {
  const { book, fontProvider, initialLocation, tapZoneWidth = 0.28, style } = props;
  const publisherStyles = props.publisherStyles !== false;
  const footnotePopups = !!props.onFootnote;
  const hyphenate = props.hyphenate ?? null;
  const publisherFonts = !!props.publisherFonts;
  const wordsPerMinute = props.wordsPerMinute;
  const flow: ReaderFlow = props.flow ?? 'paginated';
  const spread: ReaderSpread = props.spread ?? 'none';
  const { fontScale } = useWindowDimensions();
  const scale = props.respectSystemFontScale ? fontScale || 1 : 1;
  const theme = useMemo(() => {
    const t = mergeTheme(props.theme);
    return scale === 1 ? t : { ...t, fontSize: Math.round(t.fontSize * scale * 10) / 10 };
  }, [props.theme, scale]);

  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [version, setVersion] = useState(0);
  const [jump, setJump] = useState<Jump | null>(null);
  const [highlightsVersion, setHighlightsVersion] = useState(0);
  const [selection, setSelection] = useState<TextSelection | null>(null);
  const jumpId = useRef(0);
  const viewRef = useRef<ViewHandle>(null);
  const readAloudRef = useRef<{ engine: ReaderEngine; controller: ReadAloud } | null>(null);

  const callbacks = useRef(props);
  callbacks.current = props;
  const onMetric = useCallback<MetricListener>((m) => callbacks.current.onMetric?.(m), []);
  const experimentsKey = JSON.stringify(props.experimental ?? {});
  const experiments = useMemo(() => resolveExperiments(props.experimental), [experimentsKey]);
  /** The view the props ask for, and the one showing (they differ while a switch restores the position). */
  const wantedView = readerView(flow, props.pageTurn ?? 'slide', experiments.pager === 'reanimated', pagerUiThreadAvailable());
  const [activeView, setActiveView] = useState<ReaderViewKind>(wantedView);
  const mountedAt = useRef(now());

  // ---- engine ------------------------------------------------------------------
  const engineRef = useRef<ReaderEngine | null>(null);
  const engineBook = useRef<Book | null>(null);
  if (size && (!engineRef.current || engineBook.current !== book)) {
    engineRef.current?.dispose();
    engineRef.current = new ReaderEngine(book, {
      theme,
      width: size.width,
      height: size.height,
      fontProvider,
      onMetric,
      experiments,
      publisherStyles,
      footnotePopups,
      wordsPerMinute,
      hyphenate,
      publisherFonts,
      columns: spreadColumns(spread, flow, size.width, size.height),
      verticalWriting: flow === 'paginated',
    });
    engineBook.current = book;
  }
  const engine = engineRef.current;
  // disposed on unmount; StrictMode unmounts and mounts again, so a remount makes a new one
  const [, remake] = useReducer((n: number) => n + 1, 0);
  const unmounted = useRef(false);
  useEffect(() => {
    if (unmounted.current) {
      unmounted.current = false;
      remake();
    }
    return () => {
      unmounted.current = true;
      engineRef.current?.dispose();
      engineRef.current = null;
      engineBook.current = null;
    };
  }, []);
  // two-page spreads follow the requested flow (not the view still showing), so a flow
  // switch re-lays out once and the switch below lands on the new layout
  const columns = size ? spreadColumns(spread, flow, size.width, size.height) : 1;

  // ---- highlights (the app's, plus the sentence and word being read aloud) -----------
  const highlights = props.highlights;
  const [speechMark, setSpeechMark] = useState<ReadAloudMark | null>(null);
  const sentenceColor = props.readAloudColors?.sentence === undefined ? DEFAULT_READ_ALOUD_SENTENCE_COLOR : props.readAloudColors.sentence;
  const wordColor = props.readAloudColors?.word === undefined ? DEFAULT_READ_ALOUD_WORD_COLOR : props.readAloudColors.word;
  useEffect(() => {
    if (!engine) return;
    const list: Highlight[] = [...(highlights ?? [])];
    if (speechMark && sentenceColor) list.push({ cfiRange: speechMark.sentenceCfi, color: sentenceColor });
    if (speechMark?.wordCfi && wordColor) list.push({ cfiRange: speechMark.wordCfi, color: wordColor });
    engine.setHighlights(list);
    setHighlightsVersion((v) => v + 1);
  }, [engine, highlights, speechMark, sentenceColor, wordColor]);

  /** CFI of the reading position. Only user navigation moves it; restores don't. */
  const lastCfi = useRef<string | undefined>(undefined);
  /** Newest restore wins (theme changes and mode switches can overlap). */
  const restoreToken = useRef(0);
  const lastReported = useRef<string | undefined>(undefined);
  const readyFired = useRef(false);

  const reportError = useCallback((e: unknown) => {
    if (e instanceof Error && e.message === 'stale layout') return;
    if (isEpubError(e, 'BOOK_CLOSED')) return; // a chapter was still loading
    callbacks.current.onError?.(e instanceof Error ? e : new Error(String(e)));
  }, []);

  // ---- selection ---------------------------------------------------------------------
  const selectionRef = useRef<TextSelection | null>(null);
  const reportSelection = useCallback((sel: TextSelection | null) => {
    const described = sel ? engineRef.current?.describeSelection(sel) : undefined;
    callbacks.current.onSelectionChange?.(sel && described ? { ...described, rect: viewRef.current?.selectionRect(sel) } : null);
  }, []);
  const select = useCallback((sel: TextSelection | null) => {
    const prev = selectionRef.current;
    if (!sel && !prev) return;
    if (
      sel &&
      prev &&
      sel.section === prev.section &&
      sel.range.start.block === prev.range.start.block &&
      sel.range.start.index === prev.range.start.index &&
      sel.range.end.block === prev.range.end.block &&
      sel.range.end.index === prev.range.end.index
    )
      return;
    selectionRef.current = sel;
    setSelection(sel);
    reportSelection(sel);
  }, [reportSelection]);
  const selectionMoved = useCallback(() => reportSelection(selectionRef.current), [reportSelection]);

  const go = useCallback(
    (target: ResolvedTarget, anchored: boolean) => {
      select(null); // a jump or relayout moves away from the selected text
      setJump({ id: ++jumpId.current, target, anchored });
    },
    [select],
  );

  // ---- theme / size changes: re-layout and keep the reading position ------------
  useEffect(() => {
    if (!engine || !size) return;
    const changed = engine.setOptions({
      theme,
      width: size.width,
      height: size.height,
      fontProvider,
      onMetric,
      experiments,
      publisherStyles,
      footnotePopups,
      wordsPerMinute,
      hyphenate,
      publisherFonts,
      columns,
      verticalWriting: flow === 'paginated',
    });
    if (!changed) {
      viewRef.current?.refresh(); // e.g. a new reading speed changes the time estimates
      return;
    }
    readAloudRef.current?.controller.reset(); // sentences come from the (maybe changed) content
    select(null);
    const cfi = lastCfi.current;
    if (!cfi) {
      setVersion((v) => v + 1);
      return;
    }
    const token = ++restoreToken.current;
    engine
      .resolve(cfi)
      .then((t) => {
        if (t && token === restoreToken.current) go(t, true);
      })
      .catch(reportError);
  }, [engine, theme, size, fontProvider, onMetric, experiments, publisherStyles, footnotePopups, wordsPerMinute, hyphenate, publisherFonts, columns, flow, go, reportError, select]);

  // ---- book-wide progress: count the book's text in the background ------------------
  useEffect(() => {
    if (!engine) return;
    // re-report the location when progress becomes exact
    return engine.onTextIndex(() => viewRef.current?.refresh());
  }, [engine]);

  // ---- initial location -------------------------------------------------------------
  const initialisedFor = useRef<Book | null>(null);
  useEffect(() => {
    if (!engine || initialisedFor.current === book) return;
    // first mount, or a different book passed to the same reader (its first page is timed
    // from now)
    if (initialisedFor.current) mountedAt.current = now();
    initialisedFor.current = book;
    lastCfi.current = isCfi(initialLocation) ? initialLocation : undefined;
    lastReported.current = undefined;
    readyFired.current = false;
    const first: ResolvedTarget = { section: book.spine.first()?.index ?? 0, page: 0, pos: { block: 0, index: 0 } };
    if (initialLocation === undefined) {
      go(first, false);
      return;
    }
    engine
      .resolve(initialLocation)
      .then((t) => go(t ?? first, !!t && isCfi(initialLocation)))
      .catch((e) => {
        reportError(e);
        go(first, false);
      });
  }, [engine, book, initialLocation, go, reportError]);

  // ---- view switch (flow, or slide <-> curl): resolve the anchor in the new view --------
  // The new view mounts with the last jump, which page turns never update: without a fresh
  // jump it would open wherever the reader last jumped to (often the start of the book).
  // A newer run supersedes a pending switch (switching back before it landed drops it); a
  // jump made meanwhile only cancels the restore, the switch still lands.
  const switchToken = useRef(0);
  useEffect(() => {
    const token = ++switchToken.current;
    if (wantedView === activeView) return;
    const cfi = lastCfi.current;
    const restore = ++restoreToken.current;
    lastReported.current = undefined; // page numbers differ per flow: always re-emit the location
    select(null);
    if (!engine || !cfi) {
      setActiveView(wantedView);
      return;
    }
    engine
      .resolve(cfi)
      .then(
        (t) => {
          if (token !== switchToken.current) return;
          setActiveView(wantedView);
          if (t && restore === restoreToken.current) go(t, true);
        },
        (e) => {
          reportError(e);
          if (token === switchToken.current) setActiveView(wantedView);
        },
      );
  }, [wantedView, activeView, engine, go, reportError, select]);

  // ---- callbacks shared by both views -----------------------------------------------
  const report = useCallback((loc: ReaderLocation, anchored: boolean) => {
    if (!anchored || !lastCfi.current) lastCfi.current = loc.cfi;
    const key = `${loc.cfi}|${loc.endCfi}|${loc.page}|${loc.totalPagesInSection}|${loc.progress.toFixed(5)}|${loc.progressIsEstimate}|${Math.round(loc.minutesLeftInChapter)}`;
    if (key === lastReported.current) return;
    lastReported.current = key;
    callbacks.current.onLocationChange?.(loc);
  }, []);

  const ready = useCallback(
    (section: number) => {
      if (readyFired.current) return;
      readyFired.current = true;
      onMetric({ name: 'firstPage', section, ms: now() - mountedAt.current });
      callbacks.current.onReady?.();
      // after the first page has settled, count the book's text for exact progress
      if (callbacks.current.bookProgress !== false) {
        const e = engineRef.current;
        setTimeout(() => e?.buildTextIndex().catch(() => {}), 1500);
      }
    },
    [onMetric],
  );

  const display = useCallback(
    async (target: string | number): Promise<boolean> => {
      if (!engine) return false;
      try {
        const t = await engine.resolve(target);
        if (!t) return false;
        ++restoreToken.current; // a user jump supersedes pending restores
        // remember the exact CFI, not just the page start (a range's start for ranges)
        if (isCfi(target)) lastCfi.current = new EpubCFI(target).collapse().toString();
        go(t, isCfi(target));
        return true;
      } catch (e) {
        reportError(e);
        return false;
      }
    },
    [engine, go, reportError],
  );

  const onLink = useCallback(
    (href: string, note?: { label?: string }) => {
      if (isAbsoluteUrl(href)) {
        callbacks.current.onLinkPress?.(href);
        return;
      }
      const onFootnote = callbacks.current.onFootnote;
      if (note && onFootnote && engine) {
        engine
          .footnote(href, note.label)
          .then((n) => {
            if (n) onFootnote(n);
            else display(href); // no note text found: follow the link
          })
          .catch(reportError);
        return;
      }
      display(href);
    },
    [display, engine, reportError],
  );
  const onPress = useCallback(() => callbacks.current.onPress?.(), []);

  // ---- read aloud --------------------------------------------------------------------
  const readAloudState = useRef<ReadAloudState>({ status: 'idle' });
  const followMark = useCallback(
    (m: ReadAloudMark) => {
      const at = m.word?.start ?? m.sentence.start;
      if (viewRef.current?.reveal(m.sectionIndex, at)) return;
      display(m.wordCfi ?? m.sentenceCfi); // not laid out yet: jump there
    },
    [display],
  );
  const followRef = useRef(followMark);
  followRef.current = followMark;
  const readAloudController = useCallback((): ReadAloud | null => {
    if (!engine) return null;
    if (readAloudRef.current?.engine === engine) return readAloudRef.current.controller;
    readAloudRef.current?.controller.dispose();
    const speech = callbacks.current.speechSynthesizer ?? loadSpeech();
    const controller = new ReadAloud(
      engine,
      speech,
      {
        onState: (state) => {
          readAloudState.current = state;
          callbacks.current.onReadAloudChange?.(state);
        },
        onMark: (m) => {
          setSpeechMark(m);
          if (m) followRef.current(m);
        },
        onError: reportError,
      },
      book.metadata.language || undefined,
    );
    readAloudRef.current = { engine, controller };
    return controller;
  }, [engine, book, reportError]);
  // a new book or engine (and unmounting) stops reading
  useEffect(
    () => () => {
      readAloudRef.current?.controller.dispose();
      readAloudRef.current = null;
      setSpeechMark(null);
      if (readAloudState.current.status !== 'idle') {
        readAloudState.current = { status: 'idle' };
        callbacks.current.onReadAloudChange?.(readAloudState.current);
      }
    },
    [engine],
  );

  const readAloud = useMemo<ReadAloudControls>(
    () => ({
      start: async (options = {}) => {
        const controller = readAloudController();
        if (!controller || !engine) return;
        const { from, ...speechOptions } = options;
        let section: number | undefined;
        let pos: TextSelection['range']['start'] | undefined;
        const sel = selectionRef.current;
        if (from) {
          const t = await engine.resolve(from);
          if (t) ({ section, pos } = { section: t.section, pos: t.pos });
        } else if (sel) {
          section = sel.section;
          pos = sel.range.start;
          select(null);
        } else {
          const loc = viewRef.current?.getLocation();
          const t = loc ? await engine.resolve(loc.cfi) : undefined;
          if (t) ({ section, pos } = { section: t.section, pos: t.pos });
        }
        if (section === undefined) section = book.spine.first()?.index ?? 0;
        await controller.start(section, pos ?? { block: 0, index: 0 }, speechOptions);
      },
      pause: async () => readAloudRef.current?.controller.pause(),
      resume: () => readAloudRef.current?.controller.resume(),
      stop: async () => readAloudRef.current?.controller.stop(),
      skip: async (sentences = 1) => readAloudRef.current?.controller.skip(sentences),
      setOptions: (options) => readAloudRef.current?.controller.setOptions(options),
      getState: () => readAloudState.current,
    }),
    [engine, book, readAloudController, select],
  );

  useImperativeHandle(
    ref,
    () => ({
      next: () => viewRef.current?.next(),
      prev: () => viewRef.current?.prev(),
      display,
      getLocation: () => viewRef.current?.getLocation(),
      search: (query: string, options?: BookSearchOptions) => (engine ? engine.search(query, options) : noResults()),
      progressOf: async (cfi: string) => (engine ? engine.progressOf(cfi) : undefined),
      getSelection: () => (selectionRef.current ? engine?.describeSelection(selectionRef.current) : undefined),
      clearSelection: () => select(null),
      readAloud,
    }),
    [display, engine, select, readAloud],
  );

  // ---- pressable highlights: only the app's own (not search or read-aloud marks we add) --
  const hasHighlightPress = !!props.onHighlightPress;
  const pressHighlight = useMemo<HighlightPressHandler | null>(() => {
    if (!hasHighlightPress || !highlights?.length) return null;
    const own = new Set(highlights);
    return {
      accept: (h) => own.has(h),
      press: (highlight, text, rect) => callbacks.current.onHighlightPress?.({ highlight, text, rect }),
    };
  }, [hasHighlightPress, highlights]);

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize((s) => (s && Math.abs(s.width - width) < 1 && Math.abs(s.height - height) < 1 ? s : { width, height }));
  }, []);

  // the curl needs the UI-thread pager (and its optional dependencies)
  const curl = props.pageTurn === 'curl' && activeView === 'pagedUI';
  const viewProps: ViewProps | null =
    size && engine
      ? {
          engine,
          theme,
          width: size.width,
          height: size.height,
          version,
          jump,
          report,
          ready,
          onPress,
          onLink,
          onError: reportError,
          onMetric,
          tapZoneWidth,
          highlightsVersion,
          selection,
          select,
          selectionMoved,
          selectionColor: props.selectionColor ?? DEFAULT_SELECTION_COLOR,
          accessibilityLayer: props.accessibilityLayer ?? 'auto',
          pageTurn: curl ? 'curl' : 'slide',
          pressHighlight,
        }
      : null;

  return (
    <View style={[styles.root, { backgroundColor: theme.backgroundColor }, style]} onLayout={onLayout}>
      {viewProps ? (
        activeView === 'scrolled' ? (
          <ScrolledView ref={viewRef} {...viewProps} />
        ) : activeView === 'pagedUI' ? (
          <PagedViewReanimated ref={viewRef} {...viewProps} />
        ) : (
          <PagedView ref={viewRef} {...viewProps} />
        )
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  root: { flex: 1, overflow: 'hidden' },
});
