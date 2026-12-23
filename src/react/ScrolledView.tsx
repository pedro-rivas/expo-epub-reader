/**
 * Scrolled flow: the book as one continuous vertical column. Each chapter is a strip
 * (ChapterLayout.scrollHeight) cut into viewport-high tiles; a virtualized FlatList shows
 * the tiles, each a Skia canvas with a recorded picture. Neighbouring chapters are
 * appended / prepended as the reader approaches them.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  FlatList,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { Canvas, Path, Picture } from 'react-native-skia';

import { HoldTile } from './HoldTile';
import { SelectionHandles, solidColor, type HandleSide } from './SelectionHandles';
import { AccessibilityLayer, useAccessibilityLayer } from './a11y';
import type { ReaderLocation } from './engine';
import { boundsOf, LONG_PRESS_MS, type ViewHandle, type ViewProps } from './viewTypes';
import { comparePositions } from '../content/ranges';
import { tileCount } from '../layout/flow';
import type { PagePosition } from '../layout/paginator';
import { now } from '../perf';
import { keepsPosition } from './readerView';

interface Chapter {
  section: number;
  height: number;
}

interface Item {
  key: string;
  section: number;
  tile: number;
  offset: number;
  length: number;
}

interface PendingScroll {
  offset: number;
  anchored: boolean;
  listKey: number;
}

const TAP_SLOP = 10;
const REPORT_INTERVAL_MS = 80;

export const ScrolledView = forwardRef<ViewHandle, ViewProps>(function ScrolledView(props, ref) {
  const { engine, theme, width, height, version, jump, highlightsVersion } = props;
  const renderStart = now();
  const tileHeight = Math.max(200, Math.round(height));
  const cb = useRef(props);
  cb.current = props;

  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [listKey, setListKey] = useState(0);
  const [tick, setTick] = useState(0);
  const bump = useCallback(() => setTick((v) => v + 1), []);

  const listRef = useRef<FlatList<Item>>(null);
  const scrollY = useRef(0);
  /** Position was set programmatically by an anchored jump and the user hasn't moved since. */
  const anchored = useRef(false);
  /** The layouts the user last scrolled in: offsets don't count in newer ones (see keepsPosition). */
  const generation = useRef(engine.layoutGeneration);
  const userMoved = useCallback(() => {
    anchored.current = false;
    generation.current = engine.layoutGeneration;
  }, [engine]);
  const pendingScroll = useRef<PendingScroll | null>(null);
  const extending = useRef(false);
  const readyFired = useRef(false);
  const lastLoc = useRef<ReaderLocation | undefined>(undefined);
  const lastReportAt = useRef(0);
  const relayoutRequested = useRef(new Set<number>());
  /** Content height of the current list (0 until the list has measured its content). */
  const contentHeight = useRef(0);
  /** Last offset reported by the native scroll view (-1 = none yet for this list). */
  const nativeY = useRef(-1);

  // ---- items: tiles of every chapter, with absolute offsets ---------------------------
  const items = useMemo(() => {
    const out: Item[] = [];
    let y = 0;
    for (const c of chapters) {
      const n = tileCount(c.height, tileHeight);
      for (let k = 0; k < n; k++) {
        const length = k === n - 1 ? c.height - k * tileHeight : tileHeight;
        out.push({ key: `${c.section}:${k}`, section: c.section, tile: k, offset: y, length });
        y += length;
      }
    }
    return out;
  }, [chapters, tileHeight]);

  const chapterStarts = useMemo(() => {
    const starts = new Map<number, number>();
    let y = 0;
    for (const c of chapters) {
      starts.set(c.section, y);
      y += c.height;
    }
    return starts;
  }, [chapters]);

  const chaptersRef = useRef(chapters);
  chaptersRef.current = chapters;
  const startsRef = useRef(chapterStarts);
  startsRef.current = chapterStarts;

  /** Chapter containing absolute offset y, with the local offset inside it. */
  const chapterAt = useCallback((y: number): { section: number; local: number; index: number } | null => {
    const list = chaptersRef.current;
    let acc = 0;
    for (let i = 0; i < list.length; i++) {
      if (y < acc + list[i].height || i === list.length - 1) return { section: list[i].section, local: Math.max(0, y - acc), index: i };
      acc += list[i].height;
    }
    return null;
  }, []);

  // ---- location reporting -------------------------------------------------------------
  const reportAt = useCallback(
    (y: number, force = false) => {
      const at = chapterAt(y);
      if (!at) return;
      if (!engine.peekLayout(at.section)) return;
      const t = now();
      if (!force && t - lastReportAt.current < REPORT_INTERVAL_MS) return;
      lastReportAt.current = t;
      const loc = engine.scrollLocation(at.section, at.local, height);
      if (!loc) return;
      lastLoc.current = loc;
      cb.current.report(loc, keepsPosition({ anchored: anchored.current, generation: generation.current }, engine.layoutGeneration));
    },
    [engine, chapterAt, height],
  );

  const reportAtRef = useRef(reportAt);
  reportAtRef.current = reportAt;

  // ---- jumps from the shell (initial location, display(), relayout, mode switch) -----
  useEffect(() => {
    if (!jump) return;
    let cancelled = false;
    (async () => {
      const s = jump.target.section;
      await engine.layout(s);
      const prevIndex = engine.prevLinear(s);
      const nextIndex = engine.nextLinear(s);
      const [prev, next] = await Promise.all([
        prevIndex !== undefined ? engine.layout(prevIndex).catch(() => null) : null,
        nextIndex !== undefined ? engine.layout(nextIndex).catch(() => null) : null,
      ]);
      if (cancelled) return;
      // the target layout may have been evicted while the neighbours were laid out
      const target = engine.peekLayout(s) ?? (await engine.layout(s));
      if (cancelled) return;
      const list: Chapter[] = [];
      if (prev && prevIndex !== undefined) list.push({ section: prevIndex, height: prev.scrollHeight });
      list.push({ section: s, height: target.scrollHeight });
      if (next && nextIndex !== undefined) list.push({ section: nextIndex, height: next.scrollHeight });
      let local: number;
      if (jump.target.pos) local = target.offsetForPosition(jump.target.pos);
      else if (jump.target.page < 0) local = Math.max(0, target.scrollHeight - height);
      else {
        const page = target.pages[Math.min(jump.target.page, target.pageCount - 1)];
        local = page ? target.offsetForPosition(page.start) : 0;
      }
      const base = prev ? prev.scrollHeight : 0;
      const maxOffset = Math.max(0, list.reduce((a, c) => a + c.height, 0) - height);
      const offset = Math.min(base + local, maxOffset);
      const key = jump.id;
      pendingScroll.current = { offset, anchored: jump.anchored, listKey: key };
      anchored.current = jump.anchored;
      generation.current = engine.layoutGeneration;
      scrollY.current = offset;
      contentHeight.current = 0;
      nativeY.current = -1;
      setListKey(key);
      setChapters(list);
    })().catch((e) => cb.current.onError(e));
    return () => {
      cancelled = true;
    };
  }, [jump, engine, height]);

  useEffect(() => {
    bump();
  }, [version, bump]);

  // Some native scroll views (Android) drop or clamp a scroll issued before their content
  // is mounted. Re-issue it on the next frames until the native offset matches, as long
  // as the user hasn't started scrolling and no newer jump replaced the list.
  const listKeyRef = useRef(listKey);
  listKeyRef.current = listKey;
  const settle = useCallback((offset: number, key: number) => {
    let frames = 0;
    const check = () => {
      if (key !== listKeyRef.current || !anchored.current || !listRef.current) return;
      const done = Math.abs(nativeY.current - offset) <= 2;
      if (done || ++frames > 30) {
        // report what is really on screen (a dropped scroll then shows up as drift)
        // (within tolerance, report the exact target: sub-pixel rounding must not skip a line)
        if (!done && nativeY.current >= 0) reportAtRef.current(nativeY.current, true);
        return;
      }
      listRef.current.scrollToOffset({ offset, animated: false });
      requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  }, []);

  // Apply the pending programmatic scroll once the new list has measured its content.
  // The list also starts at `contentOffset` (exact offset, not the tile start that
  // initialScrollIndex alone would scroll to); this re-applies it in case the native
  // view clamped it before the content size was known.
  const applyPending = useCallback(() => {
    const p = pendingScroll.current;
    if (!p || p.listKey !== listKey || !listRef.current) return;
    if (p.offset > 0 && contentHeight.current < p.offset + 1) return;
    listRef.current.scrollToOffset({ offset: p.offset, animated: false });
    scrollY.current = p.offset;
    handlesY.setValue(-p.offset);
    pendingScroll.current = null;
    settle(p.offset, p.listKey);
    reportAt(p.offset, true);
    if (!readyFired.current) {
      readyFired.current = true;
      const at = chapterAt(p.offset);
      cb.current.ready(at?.section ?? 0);
    }
  }, [listKey, reportAt, chapterAt, settle]);

  useLayoutEffect(() => {
    applyPending();
  }, [chapters, applyPending]);

  // ---- extend the column with neighbouring chapters -------------------------------------
  const maybeExtend = useCallback(
    (y: number) => {
      if (extending.current) return;
      const list = chaptersRef.current;
      if (!list.length) return;
      const total = list.reduce((a, c) => a + c.height, 0);
      const first = list[0];
      const last = list[list.length - 1];
      if (total - (y + height) < height * 1.5) {
        const next = engine.nextLinear(last.section);
        if (next !== undefined && !list.some((c) => c.section === next)) {
          extending.current = true;
          engine
            .layout(next)
            .then((l) => {
              setChapters((cur) => (cur.some((c) => c.section === next) ? cur : [...cur, { section: next, height: l.scrollHeight }]));
            })
            .catch((e) => cb.current.onError(e))
            .finally(() => {
              extending.current = false;
            });
          return;
        }
      }
      if (y < height * 1.5) {
        const prev = engine.prevLinear(first.section);
        if (prev !== undefined && !list.some((c) => c.section === prev)) {
          extending.current = true;
          engine
            .layout(prev)
            .then((l) => {
              // maintainVisibleContentPosition keeps the visible tile in place
              setChapters((cur) => (cur.some((c) => c.section === prev) ? cur : [{ section: prev, height: l.scrollHeight }, ...cur]));
            })
            .catch((e) => cb.current.onError(e))
            .finally(() => {
              extending.current = false;
            });
        }
      }
    },
    [engine, height],
  );

  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = e.nativeEvent.contentOffset.y;
      scrollY.current = y;
      nativeY.current = y;
      handlesY.setValue(-y);
      reportAt(y);
      maybeExtend(y);
    },
    [reportAt, maybeExtend],
  );

  const onUserScroll = useCallback(() => {
    userMoved(); // the reader moved: the anchor follows them again
    // a drag is not a long-press (programmatic scrolls, e.g. settling after a jump, don't
    // fire onScrollBeginDrag, so they don't cancel one)
    cancelLongPress();
  }, [userMoved]);

  const onScrollEnd = useCallback(() => {
    reportAt(scrollY.current, true);
    if (cb.current.selection) cb.current.selectionMoved();
  }, [reportAt]);

  // ---- imperative API -------------------------------------------------------------------
  const scrollBy = useCallback(
    (dir: 1 | -1) => {
      userMoved();
      const total = chaptersRef.current.reduce((a, c) => a + c.height, 0);
      const offset = Math.max(0, Math.min(total - height, scrollY.current + dir * height * 0.9));
      listRef.current?.scrollToOffset({ offset, animated: true });
    },
    [height, userMoved],
  );

  /** Read aloud: scroll `pos` into view when it's off screen (or about to leave it). */
  const reveal = useCallback(
    (section: number, pos: PagePosition): boolean => {
      const start = startsRef.current.get(section);
      const layout = engine.peekLayout(section);
      if (start === undefined || !layout) return false;
      const y = start + layout.offsetForPosition(pos);
      const line = theme.fontSize * theme.lineHeight;
      const top = scrollY.current;
      if (y >= top && y + line * 2 <= top + height) return true;
      userMoved(); // following the voice moves the reading position
      const total = chaptersRef.current.reduce((a, c) => a + c.height, 0);
      const offset = Math.max(0, Math.min(total - height, y - line));
      listRef.current?.scrollToOffset({ offset, animated: true });
      return true;
    },
    [engine, height, theme.fontSize, theme.lineHeight, userMoved],
  );

  useImperativeHandle(
    ref,
    () => ({
      next: () => scrollBy(1),
      prev: () => scrollBy(-1),
      getLocation: () => lastLoc.current,
      refresh: () => reportAtRef.current(scrollY.current, true),
      reveal,
      selectionRect: (sel) => {
        const start = startsRef.current.get(sel.section);
        if (start === undefined) return undefined;
        const top = scrollY.current - start; // the view's top, in the chapter's strip
        const rects = engine.rangeRectsInStrip(sel.section, sel.range, top, top + height);
        return rects.length ? boundsOf(rects) : undefined;
      },
    }),
    [scrollBy, reveal, engine, height],
  );

  // ---- taps and long-presses ------------------------------------------------------------
  // Handled per tile row (the row knows its strip offset), so no window measuring needed.
  // Long-press selects the word under the finger; a tap clears a selection.
  const touch = useRef<{ x: number; y: number; t: number } | null>(null);
  const momentum = useRef(false);
  const longPress = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The current touch became a long-press (its touch end is not a tap). */
  const longPressed = useRef(false);
  const cancelLongPress = useCallback(() => {
    if (longPress.current) clearTimeout(longPress.current);
    longPress.current = null;
  }, []);
  useEffect(() => cancelLongPress, [cancelLongPress]);

  const selectWordAt = useCallback(
    (item: Item, x: number, y: number) => {
      const at = chapterAt(item.offset + y);
      if (!at) return;
      const caret = engine.caretInStrip(at.section, x, at.local);
      const word = caret && engine.wordAt(at.section, caret);
      if (word) cb.current.select({ section: at.section, range: word });
    },
    [engine, chapterAt],
  );

  const onRowTouchStart = useCallback(
    (item: Item, e: GestureResponderEvent) => {
      cancelLongPress();
      longPressed.current = false;
      const { pageX, pageY, locationX, locationY } = e.nativeEvent;
      touch.current = momentum.current ? null : { x: pageX, y: pageY, t: now() };
      if (!touch.current) return;
      longPress.current = setTimeout(() => {
        longPress.current = null;
        longPressed.current = true;
        selectWordAt(item, locationX, locationY);
      }, LONG_PRESS_MS);
    },
    [cancelLongPress, selectWordAt],
  );
  const onRowTouchStartRef = useRef(onRowTouchStart);
  onRowTouchStartRef.current = onRowTouchStart;

  const onRowTouchMove = useCallback(
    (e: GestureResponderEvent) => {
      const start = touch.current;
      if (start && (Math.abs(e.nativeEvent.pageX - start.x) > TAP_SLOP || Math.abs(e.nativeEvent.pageY - start.y) > TAP_SLOP)) cancelLongPress();
    },
    [cancelLongPress],
  );

  const onRowTouchEnd = useCallback(
    (item: Item, e: GestureResponderEvent) => {
      cancelLongPress();
      const start = touch.current;
      touch.current = null;
      if (longPressed.current) {
        longPressed.current = false;
        return;
      }
      if (!start) return;
      const { pageX, pageY, locationX, locationY } = e.nativeEvent;
      if (Math.abs(pageX - start.x) > TAP_SLOP || Math.abs(pageY - start.y) > TAP_SLOP || now() - start.t > 400) return;
      if (cb.current.selection) {
        cb.current.select(null); // a tap dismisses the selection
        return;
      }
      const at = chapterAt(item.offset + locationY);
      const hit = at ? engine.peekLayout(at.section)?.hitTestAt(locationX, at.local) : undefined;
      if (hit?.href) {
        cb.current.onLink(hit.href, hit.noteref ? { label: hit.label } : undefined);
        return;
      }
      const ph = cb.current.pressHighlight;
      const marked = ph && at ? engine.highlightAtStrip(at.section, locationX, at.local, ph.accept) : undefined;
      if (ph && at && marked) {
        // strip coordinates → view coordinates
        const start = startsRef.current.get(at.section) ?? 0;
        ph.press(marked.highlight, marked.text, boundsOf(marked.rects, start - scrollY.current));
        return;
      }
      cb.current.onPress();
    },
    [engine, chapterAt],
  );
  const onRowTouchEndRef = useRef(onRowTouchEnd);
  onRowTouchEndRef.current = onRowTouchEnd;

  // ---- selection handles ------------------------------------------------------------------
  // Drawn in an overlay as tall as the whole column, moved with the scroll position, so a
  // handle keeps its drag while it crosses tile boundaries.
  const handlesY = useRef(new Animated.Value(0)).current;
  const dragHandle = useCallback(
    (side: HandleSide, x: number, y: number) => {
      const sel = cb.current.selection;
      if (!sel) return;
      const start = startsRef.current.get(sel.section);
      if (start === undefined) return;
      const caret = engine.caretInStrip(sel.section, x, y - start);
      if (!caret) return;
      const other = side === 'start' ? sel.range.end : sel.range.start;
      const order = comparePositions(caret, other);
      if (order === 0) return;
      cb.current.select({ section: sel.section, range: order < 0 ? { start: caret, end: other } : { start: other, end: caret } });
    },
    [engine],
  );

  // Render + commit duration (works in production, unlike React.Profiler).
  useLayoutEffect(() => {
    props.onMetric({ name: 'commit', section: -1, ms: now() - renderStart });
  });

  // ---- render -------------------------------------------------------------------------------
  const selection = props.selection;
  const selectionKey = selection
    ? `${selection.section}:${selection.range.start.block}.${selection.range.start.index}-${selection.range.end.block}.${selection.range.end.index}`
    : '';
  const columnHeight = chapters.reduce((a, c) => a + c.height, 0);
  const handles = useMemo(() => {
    if (!selection) return null;
    const start = chapterStarts.get(selection.section);
    if (start === undefined) return null;
    const h = engine.handlesInStrip(selection.section, selection.range);
    const shift = (c?: { x: number; y: number; height: number }) => c && { ...c, y: c.y + start };
    return { start: shift(h.start), end: shift(h.end) };
  }, [engine, selection, chapterStarts]);

  const screenReader = useAccessibilityLayer(props.accessibilityLayer);
  const a11yPress = useCallback(() => cb.current.onPress(), []);
  const a11yLink = useCallback((href: string, note?: { label?: string }) => cb.current.onLink(href, note), []);
  const a11yNext = useCallback(() => scrollBy(1), [scrollBy]);
  const a11yPrev = useCallback(() => scrollBy(-1), [scrollBy]);

  const renderItem = useCallback(
    ({ item }: { item: Item }) => {
      const selPath =
        selection && selection.section === item.section ? engine.rangePathInTile(item.section, item.tile, tileHeight, selection.range) : null;
      const picture = engine.tile(item.section, item.tile, tileHeight);
      if (!picture && !relayoutRequested.current.has(item.section)) {
        // layout was evicted while the chapter was off screen: lay it out again
        relayoutRequested.current.add(item.section);
        engine
          .layout(item.section)
          .then(() => {
            relayoutRequested.current.delete(item.section);
            bump();
          })
          .catch((e) => cb.current.onError(e));
      }
      return (
        <View
          style={{ width, height: item.length, backgroundColor: theme.backgroundColor }}
          onTouchStart={(e) => onRowTouchStartRef.current(item, e)}
          onTouchMove={onRowTouchMove}
          onTouchEnd={(e) => onRowTouchEndRef.current(item, e)}
        >
          <HoldTile engine={engine} section={item.section} tile={item.tile} />
          <Canvas style={{ width, height: item.length }} pointerEvents="none">
            {picture
              ? engine.tileHighlights(item.section, item.tile, tileHeight).map((m) => <Path key={m.color} path={m.path} color={m.color} />)
              : null}
            {picture && selPath ? <Path path={selPath} color={props.selectionColor} /> : null}
            {picture ? <Picture picture={picture} /> : null}
          </Canvas>
          {screenReader && picture ? (
            <AccessibilityLayer
              items={engine.accessibilityInTile(item.section, item.tile, tileHeight)}
              onLink={a11yLink}
              onPress={a11yPress}
              onNext={a11yNext}
              onPrev={a11yPrev}
            />
          ) : null}
        </View>
      );
    },
    [engine, tileHeight, width, theme.backgroundColor, tick, bump, onRowTouchMove, highlightsVersion, selection, props.selectionColor, screenReader, a11yLink, a11yPress, a11yNext, a11yPrev],
  );

  const getItemLayout = useCallback(
    (data: ArrayLike<Item> | null | undefined, index: number) => {
      const it = data?.[index];
      return { length: it?.length ?? tileHeight, offset: it?.offset ?? index * tileHeight, index };
    },
    [tileHeight],
  );

  // initial window of the list: the tile containing the pending offset (stable per list)
  const initial = useMemo(() => {
    const p = pendingScroll.current;
    if (!p || !items.length) return { index: 0, offset: 0 };
    let i = 0;
    while (i + 1 < items.length && items[i + 1].offset <= p.offset) i++;
    return { index: i, offset: p.offset };
  }, [listKey, items.length > 0]);
  const initialContentOffset = useMemo(() => ({ x: 0, y: initial.offset }), [initial]);

  const onContentSizeChange = useCallback(
    (_w: number, h: number) => {
      contentHeight.current = h;
      applyPending();
    },
    [applyPending],
  );

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.backgroundColor }]}>
      {items.length ? (
        <FlatList
          key={listKey}
          ref={listRef}
          data={items}
          extraData={`${tick}|${highlightsVersion}|${selectionKey}`}
          keyExtractor={(it) => it.key}
          renderItem={renderItem}
          getItemLayout={getItemLayout}
          initialScrollIndex={initial.index}
          contentOffset={initialContentOffset}
          onContentSizeChange={onContentSizeChange}
          initialNumToRender={3}
          maxToRenderPerBatch={2}
          windowSize={5}
          removeClippedSubviews
          showsVerticalScrollIndicator={false}
          // iOS: a tap in the status bar strip would jump to the start of the book
          scrollsToTop={false}
          maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
          onLayout={applyPending}
          onScroll={onScroll}
          scrollEventThrottle={16}
          onScrollBeginDrag={onUserScroll}
          onMomentumScrollBegin={() => {
            momentum.current = true;
          }}
          onMomentumScrollEnd={() => {
            momentum.current = false;
            onScrollEnd();
          }}
          onScrollEndDrag={onScrollEnd}
        />
      ) : (
        <View style={styles.loading} pointerEvents="none">
          <ActivityIndicator color={theme.mutedColor} />
        </View>
      )}
      {selection && handles ? (
        <Animated.View
          pointerEvents="box-none"
          style={[styles.handles, { width, height: columnHeight, transform: [{ translateY: handlesY }] }]}
        >
          <SelectionHandles start={handles.start} end={handles.end} color={solidColor(props.selectionColor)} onDrag={dragHandle} />
        </Animated.View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  handles: { position: 'absolute', top: 0, left: 0 },
  loading: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
});
