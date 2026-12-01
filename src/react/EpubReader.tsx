import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Animated,
  PanResponder,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type PanResponderGestureState,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Canvas, Image as SkiaImage, Picture, type SkTypefaceFontProvider } from 'react-native-skia';

import { resolveExperiments, type ExperimentFlags } from '../experiments';
import { now, type MetricListener } from '../perf';
import { ReaderEngine, type ReaderLocation } from './engine';
import type { Book } from '../core/book';
import { isAbsoluteUrl } from '../core/utils/path';
import { mergeTheme, type ReaderTheme } from '../layout/theme';

export interface EpubReaderProps {
  book: Book;
  theme?: Partial<ReaderTheme>;
  /** Custom fonts (e.g. from Skia's `useFonts`). System fonts are used as fallback. */
  fontProvider?: SkTypefaceFontProvider | null;
  /** CFI, href (with optional #fragment) or spine index to open at. */
  initialLocation?: string | number;
  onLocationChange?: (location: ReaderLocation) => void;
  /** Tap in the middle zone of the page (typically toggles reader chrome). */
  onPress?: () => void;
  /** External link tapped (http:, mailto:, …). Internal links navigate automatically. */
  onLinkPress?: (href: string) => void;
  onReady?: () => void;
  onError?: (error: Error) => void;
  /** Timing metrics for each pipeline stage (parse, blocks, images, typeset, paginate, picture). */
  onMetric?: MetricListener;
  /** Performance experiments (benchmarking only; see src/experiments.ts). */
  experimental?: Partial<ExperimentFlags>;
  /** Fraction of the width used by the left/right tap-to-turn zones (default 0.28). */
  tapZoneWidth?: number;
  style?: StyleProp<ViewStyle>;
}

export interface EpubReaderRef {
  next(): void;
  prev(): void;
  /** Go to a CFI, href (`OEBPS/ch2.xhtml#sec`), `#idref` or spine index. */
  display(target: string | number): Promise<boolean>;
  getLocation(): ReaderLocation | undefined;
}

interface Pos {
  section: number;
  /** -1 = last page of the section (resolved once laid out). */
  page: number;
}


export const EpubReader = forwardRef<EpubReaderRef, EpubReaderProps>(function EpubReader(props, ref) {
  const { book, fontProvider, initialLocation, tapZoneWidth = 0.28, style } = props;
  const renderStart = now();
  const theme = useMemo(() => mergeTheme(props.theme), [props.theme]);

  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [pos, setPos] = useState<Pos | null>(null);
  const [, setVersion] = useState(0);
  const bump = useCallback(() => setVersion((v) => v + 1), []);

  const callbacks = useRef(props);
  callbacks.current = props;
  const onMetric = useCallback<MetricListener>((m) => callbacks.current.onMetric?.(m), []);
  const experimentsKey = JSON.stringify(props.experimental ?? {});
   
  const experiments = useMemo(() => resolveExperiments(props.experimental), [experimentsKey]);
  const mountedAt = useRef(now());

  // ---- engine ------------------------------------------------------------------
  const engineRef = useRef<ReaderEngine | null>(null);
  const engineBook = useRef<Book | null>(null);
  if (size && (!engineRef.current || engineBook.current !== book)) {
    engineRef.current?.dispose();
    engineRef.current = new ReaderEngine(book, { theme, width: size.width, height: size.height, fontProvider, onMetric, experiments });
    engineBook.current = book;
  }
  const engine = engineRef.current;
  useEffect(() => () => engineRef.current?.dispose(), []);

  /** CFI of the reading position; survives relayouts unchanged. */
  const lastCfi = useRef<string | undefined>(undefined);
  /** Position object produced by a relayout/CFI restore (must not overwrite lastCfi). */
  const anchoredPos = useRef<Pos | null>(null);
  const restoreToken = useRef(0);
  const lastReported = useRef<string | undefined>(undefined);
  const readyFired = useRef(false);

  const reportError = useCallback((e: unknown) => {
    if (e instanceof Error && e.message === 'stale layout') return;
    callbacks.current.onError?.(e instanceof Error ? e : new Error(String(e)));
  }, []);

  // ---- theme / size changes: re-layout and keep the reading position ------------
  useEffect(() => {
    if (!engine || !size) return;
    const changed = engine.setOptions({ theme, width: size.width, height: size.height, fontProvider, onMetric, experiments });
    if (changed && lastCfi.current) {
      const cfi = lastCfi.current;
      // Several quick theme changes can race; only the newest restore may apply,
      // otherwise a page index computed for an older layout wins.
      const token = ++restoreToken.current;
      engine
        .resolve(cfi)
        .then((t) => {
          if (!t || token !== restoreToken.current) return;
          // Keep `lastCfi` pointing at the original reading position: the restored
          // page starts earlier, and repeated relayouts must not drift backwards.
          const restored = { section: t.section, page: t.page };
          anchoredPos.current = restored;
          setPos(restored);
        })
        .catch(reportError);
    } else if (changed) {
      bump();
    }
  }, [engine, theme, size, fontProvider, onMetric, experiments, bump, reportError]);

  // ---- initial location -------------------------------------------------------------
  const initialisedFor = useRef<Book | null>(null);
  useEffect(() => {
    if (!engine || initialisedFor.current === book) return;
    // first mount, or a different book passed to the same reader
    initialisedFor.current = book;
    lastCfi.current = undefined;
    anchoredPos.current = null;
    lastReported.current = undefined;
    readyFired.current = false;
    const first = book.spine.first()?.index ?? 0;
    if (initialLocation === undefined) {
      setPos({ section: first, page: 0 });
      return;
    }
    engine
      .resolve(initialLocation)
      .then((t) => {
        const next = t ? { section: t.section, page: t.page } : { section: first, page: 0 };
        if (t && typeof initialLocation === 'string' && initialLocation.startsWith('epubcfi(')) {
          lastCfi.current = initialLocation;
          anchoredPos.current = next;
        }
        setPos(next);
      })
      .catch((e) => {
        reportError(e);
        setPos({ section: first, page: 0 });
      });
  }, [engine, book, initialLocation, reportError]);

  // ---- load current section, resolve "last page", prefetch neighbours -------------
  useEffect(() => {
    if (!engine || !pos) return;
    let cancelled = false;
    engine
      .layout(pos.section)
      .then((layout) => {
        if (cancelled) return;
        if (pos.page < 0 || pos.page >= layout.pageCount) {
          setPos({ section: pos.section, page: layout.pageCount - 1 });
          return;
        }
        bump();
        const loc = engine.location(pos.section, pos.page);
        if (loc) {
          if (anchoredPos.current !== pos) lastCfi.current = loc.cfi;
          const key = `${loc.sectionIndex}:${loc.page}:${loc.totalPagesInSection}`;
          if (key !== lastReported.current) {
            lastReported.current = key;
            callbacks.current.onLocationChange?.(loc);
          }
        }
        if (!readyFired.current) {
          readyFired.current = true;
          onMetric({ name: 'firstPage', section: pos.section, ms: now() - mountedAt.current });
          callbacks.current.onReady?.();
        }
        // prefetch neighbours so page turns across chapters are instant
        const flags = engine.experiments;
        const nearEnd = flags.prefetchPolicy === 'nearEnd';
        const next = engine.nextLinear(pos.section);
        const prev = engine.prevLinear(pos.section);
        if (next !== undefined && (!nearEnd || pos.page >= layout.pageCount - 3)) engine.layout(next).then(bump, () => {});
        if (prev !== undefined && (!nearEnd || pos.page <= 2)) engine.layout(prev).then(bump, () => {});
        if (flags.prerecord > 0) {
          const { section, page } = pos;
          setTimeout(() => {
            if (!cancelled) engine.prerecord(section, page, flags.prerecord);
          }, 0);
        }
      })
      .catch(reportError);
    return () => {
      cancelled = true;
    };
  }, [engine, pos, bump, reportError]);

  // ---- neighbour positions ----------------------------------------------------------
  const neighbour = useCallback(
    (from: Pos | null, dir: 1 | -1): Pos | null => {
      if (!engine || !from) return null;
      const layout = engine.peekLayout(from.section);
      if (!layout) return null;
      const page = from.page + dir;
      if (page >= 0 && page < layout.pageCount) return { section: from.section, page };
      const s = dir === 1 ? engine.nextLinear(from.section) : engine.prevLinear(from.section);
      if (s === undefined) return null;
      if (dir === 1) return { section: s, page: 0 };
      const prevLayout = engine.peekLayout(s);
      return { section: s, page: prevLayout ? prevLayout.pageCount - 1 : -1 };
    },
    [engine],
  );

  // ---- pager animation ----------------------------------------------------------------
  const translateX = useRef(new Animated.Value(0)).current;
  const pendingReset = useRef(false);
  /** Rotates by ±1 on each page turn; see slot keys in render. */
  const slotBase = useRef(0);
  const animating = useRef(false);
  const posRef = useRef(pos);
  posRef.current = pos;
  const sizeRef = useRef(size);
  sizeRef.current = size;

  useLayoutEffect(() => {
    if (pendingReset.current) {
      pendingReset.current = false;
      translateX.setValue(0);
    }
  }, [pos, translateX]);

  const turn = useCallback(
    (dir: 1 | -1) => {
      const w = sizeRef.current?.width ?? 0;
      const target = neighbour(posRef.current, dir);
      if (!target || animating.current) {
        Animated.spring(translateX, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start();
        return;
      }
      animating.current = true;
      Animated.timing(translateX, { toValue: -dir * w, duration: 220, useNativeDriver: true }).start(() => {
        animating.current = false;
        pendingReset.current = true;
        slotBase.current += dir;
        setPos(target);
      });
    },
    [neighbour, translateX],
  );

  const display = useCallback(
    async (target: string | number): Promise<boolean> => {
      if (!engine) return false;
      try {
        const t = await engine.resolve(target);
        if (!t) return false;
        const next = { section: t.section, page: t.page };
        if (typeof target === 'string' && target.startsWith('epubcfi(')) {
          // remember the exact CFI (not just the page start) as the reading position
          lastCfi.current = target;
          anchoredPos.current = next;
        }
        setPos(next);
        return true;
      } catch (e) {
        reportError(e);
        return false;
      }
    },
    [engine, reportError],
  );

  useImperativeHandle(
    ref,
    () => ({
      next: () => turn(1),
      prev: () => turn(-1),
      display,
      getLocation: () => (engine && pos ? engine.location(pos.section, pos.page) : undefined),
    }),
    [turn, display, engine, pos],
  );

  // ---- gestures -----------------------------------------------------------------------
  const handleTap = useCallback(
    (x: number, y: number) => {
      const w = sizeRef.current?.width ?? 0;
      const p = posRef.current;
      if (!engine || !p) return;
      const layout = engine.peekLayout(p.section);
      const hit = layout?.hitTest(p.page, x, y);
      if (hit?.href) {
        if (isAbsoluteUrl(hit.href)) callbacks.current.onLinkPress?.(hit.href);
        else display(hit.href);
        return;
      }
      if (x < w * tapZoneWidth) turn(-1);
      else if (x > w * (1 - tapZoneWidth)) turn(1);
      else callbacks.current.onPress?.();
    },
    [engine, display, turn, tapZoneWidth],
  );

  const handleTapRef = useRef(handleTap);
  handleTapRef.current = handleTap;
  const turnRef = useRef(turn);
  turnRef.current = turn;

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_e, g) => {
          if (!animating.current) translateX.setValue(g.dx);
        },
        onPanResponderRelease: (e: GestureResponderEvent, g: PanResponderGestureState) => {
          const w = sizeRef.current?.width ?? 1;
          if (Math.abs(g.dx) < 8 && Math.abs(g.dy) < 8) {
            translateX.setValue(0);
            handleTapRef.current(e.nativeEvent.locationX, e.nativeEvent.locationY);
            return;
          }
          if (g.dx < -w * 0.18 || g.vx < -0.35) turnRef.current(1);
          else if (g.dx > w * 0.18 || g.vx > 0.35) turnRef.current(-1);
          else Animated.spring(translateX, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start();
        },
        onPanResponderTerminate: () => {
          Animated.spring(translateX, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start();
        },
      }),
    [translateX],
  );

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize((s) => (s && Math.abs(s.width - width) < 1 && Math.abs(s.height - height) < 1 ? s : { width, height }));
  }, []);

  // Render + commit duration (works in production, unlike React.Profiler).
  useLayoutEffect(() => {
    if (callbacks.current.onMetric) {
      onMetric({ name: 'commit', section: posRef.current?.section ?? -1, ms: now() - renderStart });
    }
  });

  // ---- render -----------------------------------------------------------------------
  const prevPos = neighbour(pos, -1);
  const nextPos = neighbour(pos, 1);
  // Keys rotate with page turns, so the three native canvases are reused: a turn moves
  // two of them and gives the third a new picture instead of mounting a new view.
  const slotKey = (offset: number) => `slot-${(((slotBase.current + offset) % 3) + 3) % 3}`;
  const slots: { key: string; pos: Pos | null; offset: number }[] = [
    { key: slotKey(-1), pos: prevPos, offset: -1 },
    { key: slotKey(0), pos, offset: 0 },
    { key: slotKey(1), pos: nextPos, offset: 1 },
  ];
  const currentReady = !!(engine && pos && pos.page >= 0 && engine.peekLayout(pos.section));

  return (
    <View style={[styles.root, { backgroundColor: theme.backgroundColor }, style]} onLayout={onLayout}>
      {size && engine ? (
        <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateX }] }]} {...responder.panHandlers}>
          {slots.map((slot) => {
            const drawable = slot.pos && slot.pos.page >= 0 ? engine.page(slot.pos.section, slot.pos.page) : undefined;
            return (
              <View
                key={slot.key}
                style={[styles.page, { width: size.width, height: size.height, left: slot.offset * size.width, backgroundColor: theme.backgroundColor }]}
              >
                <Canvas style={{ width: size.width, height: size.height }} pointerEvents="none">
                  {drawable?.picture ? <Picture picture={drawable.picture} /> : null}
                  {drawable?.image ? (
                    <SkiaImage image={drawable.image} x={0} y={0} width={size.width} height={size.height} fit="fill" />
                  ) : null}
                </Canvas>
              </View>
            );
          })}
        </Animated.View>
      ) : null}
      {!currentReady ? (
        <View style={styles.loading} pointerEvents="none">
          <ActivityIndicator color={theme.mutedColor} />
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  root: { flex: 1, overflow: 'hidden' },
  page: { position: 'absolute', top: 0 },
  loading: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
});
