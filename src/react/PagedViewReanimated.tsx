/**
 * Paginated flow with UI-thread page turns (experiment `pager: 'reanimated'`): the drag,
 * the release decision and the turn animation run on the UI thread (Reanimated +
 * Gesture Handler), so they stay smooth while JavaScript is busy; JS only commits the new
 * position afterwards. Same page logic as PagedView (positions, partial layouts, prefetch).
 *
 * Reanimated, react-native-worklets and react-native-gesture-handler are optional peer
 * dependencies: `pagerUiThreadAvailable()` tells whether they are installed.
 */
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, StyleSheet, View } from 'react-native';
import { Canvas, Image as SkiaImage, Path, Picture } from 'react-native-skia';

import { SelectionHandles, solidColor, type HandleSide } from './SelectionHandles';
import { AccessibilityLayer, useReduceMotion, useAccessibilityLayer, type ViewRef } from './a11y';
import { comparePositions, unionRanges, type ContentRange } from '../content/ranges';
import type { PagePosition } from '../layout/paginator';
import { now } from '../perf';
import { boundsOf, type ViewHandle, type ViewProps } from './viewTypes';

/** Hold this long (ms) to select a word, as in PagedView. */
const LONG_PRESS_MS = 420;

type ReanimatedModule = typeof import('react-native-reanimated', { with: { 'resolution-mode': 'import' } });
type WorkletsModule = typeof import('react-native-worklets', { with: { 'resolution-mode': 'import' } });
type GestureModule = typeof import('react-native-gesture-handler');

let mods: { Rea: ReanimatedModule; Wk: WorkletsModule; Gh: GestureModule } | null | undefined;
function modules() {
  if (mods === undefined) {
    try {
      mods = {
        Rea: require('react-native-reanimated') as ReanimatedModule,
        Wk: require('react-native-worklets') as WorkletsModule,
        Gh: require('react-native-gesture-handler') as GestureModule,
      };
    } catch {
      mods = null;
    }
  }
  return mods;
}

/** Reanimated + worklets + gesture handler are installed. */
export function pagerUiThreadAvailable(): boolean {
  return !!modules();
}

interface Pos {
  section: number;
  /** -1 = last page of the section (resolved once laid out). */
  page: number;
}

export const PagedViewReanimated = forwardRef<ViewHandle, ViewProps>(function PagedViewReanimated(props, ref) {
  const { Rea, Wk, Gh } = modules()!;
  // worklets capture these bindings (not the module objects)
  const { withTiming, withSpring } = Rea;
  const { scheduleOnRN } = Wk;
  const { engine, theme, width, height, version, jump, tapZoneWidth } = props;
  const renderStart = now();
  const [pos, setPos] = useState<Pos | null>(null);
  const [, setTick] = useState(0);
  const bump = useCallback(() => setTick((v) => v + 1), []);
  const cb = useRef(props);
  cb.current = props;

  /** Position produced by an anchored jump: reported as anchored until the user moves. */
  const anchoredPos = useRef<Pos | null>(null);
  const readyFired = useRef(false);


  // layouts invalidated without a jump (e.g. before the first location): just redraw
  useEffect(() => {
    bump();
  }, [version, bump]);

  // ---- load current section, resolve "last page", prefetch neighbours -------------
  useEffect(() => {
    if (!pos) return;
    let cancelled = false;
    // "last page" needs the whole chapter; any other page only needs that page to be
    // final (with time-sliced layout that is before the chapter is complete)
    const wait = pos.page < 0 ? engine.layout(pos.section) : engine.layoutUntil(pos.section, { page: pos.page });
    wait
      .then((layout) => {
        if (cancelled) return;
        if (pos.page < 0 || (layout.complete && pos.page >= layout.pageCount)) {
          const clamped = { section: pos.section, page: Math.max(0, layout.pageCount - 1) };
          if (anchoredPos.current === pos) anchoredPos.current = clamped;
          setPos(clamped);
          return;
        }
        bump();
        const report = () => {
          const loc = engine.location(pos.section, pos.page);
          if (loc) cb.current.report(loc, anchoredPos.current === pos);
        };
        report();
        if (!readyFired.current) {
          readyFired.current = true;
          cb.current.ready(pos.section);
        }
        const afterComplete = () => {
          const flags = engine.experiments;
          const nearEnd = flags.prefetchPolicy === 'nearEnd';
          const next = engine.nextLinear(pos.section);
          const prev = engine.prevLinear(pos.section);
          if (next !== undefined && (!nearEnd || pos.page >= layout.pageCount - 3)) engine.layout(next, { background: true }).then(bump, () => {});
          if (prev !== undefined && (!nearEnd || pos.page <= 2)) engine.layout(prev, { background: true }).then(bump, () => {});
          if (flags.prerecord > 0) {
            const { section, page } = pos;
            setTimeout(() => {
              if (!cancelled) engine.prerecord(section, page, flags.prerecord);
            }, 0);
          }
        };
        if (layout.complete) afterComplete();
        else {
          // totals were estimated: report again with the real page count
          layout.whenComplete.then(() => {
            if (cancelled) return;
            bump();
            report();
            afterComplete();
          });
        }
      })
      .catch((e) => cb.current.onError(e));
    return () => {
      cancelled = true;
    };
  }, [engine, pos, version, bump]);

  // ---- neighbour positions ----------------------------------------------------------
  const neighbour = useCallback(
    (from: Pos | null, dir: 1 | -1): Pos | null => {
      if (!from) return null;
      const layout = engine.peekPartial(from.section);
      if (!layout) return null;
      const page = from.page + dir;
      if (page >= 0 && page < layout.pageCount) return { section: from.section, page };
      if (dir === 1 && !layout.complete) return null; // more pages of this chapter are coming
      const s = dir === 1 ? engine.nextLinear(from.section) : engine.prevLinear(from.section);
      if (s === undefined) return null;
      if (dir === 1) return { section: s, page: 0 };
      const prevLayout = engine.peekLayout(s);
      return { section: s, page: prevLayout ? prevLayout.pageCount - 1 : -1 };
    },
    [engine],
  );

  // ---- pager animation (UI thread) ----------------------------------------------------
  const translateX = Rea.useSharedValue(0);
  /** 1 while a turn animation runs (read on the UI thread). */
  const animatingSV = Rea.useSharedValue(0);
  const widthSV = Rea.useSharedValue(width);
  const screenReader = useAccessibilityLayer(props.accessibilityLayer);
  const reduceMotion = useReduceMotion();
  /** Turn animation length in ms (0 with reduce motion), read on the UI thread too. */
  const turnMsSV = Rea.useSharedValue(220);
  useEffect(() => {
    turnMsSV.value = reduceMotion ? 0 : 220;
  }, [reduceMotion, turnMsSV]);
  /** Whether a previous / next page exists (set by JS on each render, read by gestures). */
  const canPrev = Rea.useSharedValue(0);
  const canNext = Rea.useSharedValue(0);
  const pendingCommit = useRef(false);
  // Pages sit on an endless strip (see PagedView): the current page is strip index
  // `slotBase` at x = slotBase·width, and the strip rests at translateX = -slotBase·width.
  // Committing a turn moves only the off-screen slot, so nothing visible jumps.
  const slotBase = useRef(0);
  /** slotBase, readable on the UI thread. */
  const baseSV = Rea.useSharedValue(0);
  const animating = useRef(false);
  const posRef = useRef(pos);
  posRef.current = pos;
  const widthRef = useRef(width);
  widthRef.current = width;
  /**
   * The strip's direction: 1 when pages turn left to right (the next page is on the right),
   * -1 right to left (vertical Japanese and Chinese books: the next page is on the left).
   */
  const sign = engine.pageDirection === 'rtl' ? -1 : 1;
  const signRef = useRef(sign);
  signRef.current = sign;
  const signSV = Rea.useSharedValue(sign);

  // a new width (or direction) moves every slot: re-centre the strip on the current page
  useLayoutEffect(() => {
    widthSV.value = width;
    signSV.value = sign;
    if (!animating.current) translateX.value = -sign * slotBase.current * width;
  }, [width, sign, widthSV, signSV, translateX]);

  useLayoutEffect(() => {
    if (pendingCommit.current) {
      pendingCommit.current = false;
      animatingSV.value = 0;
    }
  }, [pos, animatingSV]);

  // ---- jumps from the shell (initial location, display(), relayout, mode switch) -----
  useEffect(() => {
    if (!jump) return;
    const next = { section: jump.target.section, page: jump.target.page };
    anchoredPos.current = jump.anchored ? next : null;
    // the page changes anyway: a good moment to bring a long-travelled strip back to 0
    if (Math.abs(slotBase.current) > 1000 && !animating.current && !animatingSV.value) {
      slotBase.current = 0;
      baseSV.value = 0;
      translateX.value = 0;
    }
    setPos(next);
  }, [jump, baseSV, translateX, animatingSV]);

  /** JS side of a finished turn: move the position (the UI thread already animated). */
  const commitTurn = useCallback(
    (dir: 1 | -1) => {
      const target = neighbour(posRef.current, dir);
      animating.current = false;
      if (!target) {
        translateX.value = withSpring(-signRef.current * slotBase.current * widthRef.current, { overshootClamping: true });
        animatingSV.value = 0;
        return;
      }
      pendingCommit.current = true;
      slotBase.current += dir; // the strip is already at the new rest position
      baseSV.value = slotBase.current;
      anchoredPos.current = null; // user navigation: the anchor follows the reader
      cb.current.select(null);
      setPos(target);
    },
    [neighbour, translateX, animatingSV, baseSV, withSpring],
  );
  const commitRef = useRef(commitTurn);
  commitRef.current = commitTurn;
  const commitFromUI = useCallback((dir: 1 | -1) => commitRef.current(dir), []);

  /** Programmatic turn (next()/prev(), tap zones): animation runs on the UI thread. */
  const turn = useCallback(
    (dir: 1 | -1) => {
      const target = neighbour(posRef.current, dir);
      const rest = -signRef.current * slotBase.current * widthRef.current;
      if (!target || animating.current || animatingSV.value) {
        if (!animating.current && !animatingSV.value) translateX.value = withSpring(rest, { overshootClamping: true });
        return;
      }
      animating.current = true;
      animatingSV.value = 1;
      translateX.value = withTiming(rest - signRef.current * dir * widthRef.current, { duration: turnMsSV.value }, (finished?: boolean) => {
        'worklet';
        if (finished) scheduleOnRN(commitFromUI, dir);
      });
    },
    [neighbour, translateX, animatingSV, commitFromUI, withTiming, withSpring, scheduleOnRN],
  );

  /** Read aloud: show the page with `p` (the next page turns; anything else jumps). */
  const reveal = useCallback(
    (section: number, p: PagePosition): boolean => {
      const current = posRef.current;
      const layout = engine.peekPartial(section);
      if (!current || !layout || (!layout.complete && !layout.covers(p))) return false;
      const page = layout.pageForPosition(p);
      if (current.section === section && current.page === page) return true;
      const next = neighbour(current, 1);
      if (next && next.section === section && next.page === page) {
        turn(1);
        return true;
      }
      if (animating.current) return true; // a turn is under way: the next mark retries
      anchoredPos.current = null; // following the voice moves the reading position
      setPos({ section, page });
      return true;
    },
    [engine, neighbour, turn],
  );

  useImperativeHandle(
    ref,
    () => ({
      next: () => turn(1),
      prev: () => turn(-1),
      getLocation: () => (pos && pos.page >= 0 ? engine.location(pos.section, pos.page) : undefined),
      refresh: () => {
        const loc = pos && pos.page >= 0 ? engine.location(pos.section, pos.page) : undefined;
        if (loc) cb.current.report(loc, anchoredPos.current === pos);
      },
      reveal,
    }),
    [turn, engine, pos, reveal],
  );

  // ---- screen readers -------------------------------------------------------------------
  const firstA11yItem = useRef<ViewRef>(null);
  const focusAfterTurn = useRef(false);
  const a11yTurn = useCallback(
    (dir: 1 | -1) => {
      if (!neighbour(posRef.current, dir)) {
        AccessibilityInfo.announceForAccessibility(dir === 1 ? 'End of book' : 'Start of book');
        return;
      }
      focusAfterTurn.current = true;
      turn(dir);
    },
    [neighbour, turn],
  );
  useEffect(() => {
    if (!focusAfterTurn.current || !screenReader) return;
    const raf = requestAnimationFrame(() => {
      focusAfterTurn.current = false;
      if (firstA11yItem.current) AccessibilityInfo.sendAccessibilityEvent(firstA11yItem.current, 'focus');
    });
    return () => cancelAnimationFrame(raf);
  });
  const a11yPress = useCallback(() => cb.current.onPress(), []);
  const a11yLink = useCallback((href: string, note?: { label?: string }) => cb.current.onLink(href, note), []);
  const a11yNext = useCallback(() => a11yTurn(1), [a11yTurn]);
  const a11yPrev = useCallback(() => a11yTurn(-1), [a11yTurn]);

  // ---- text selection -------------------------------------------------------------------
  // As in PagedView: long-press selects the word under the finger, moving without lifting
  // extends the selection, the handles adjust either end, and a tap or a page turn clears it.
  /** Set while a long-press drag is extending the selection from this word. */
  const selecting = useRef<ContentRange | null>(null);
  const selectAt = useCallback(
    (anchor: ContentRange | null, x: number, y: number) => {
      const p = posRef.current;
      if (!p || p.page < 0) return;
      const caret = engine.caretOnPage(p.section, p.page, x, y);
      if (!caret) return;
      if (!anchor) {
        const word = engine.wordAt(p.section, caret);
        if (!word) return;
        selecting.current = word;
        cb.current.select({ section: p.section, range: word });
        return;
      }
      cb.current.select({ section: p.section, range: unionRanges(anchor, { start: caret, end: caret }) });
    },
    [engine],
  );
  const selectAtRef = useRef(selectAt);
  selectAtRef.current = selectAt;
  // called from the UI thread
  const selectStartFromUI = useCallback((x: number, y: number) => {
    if (animating.current) return;
    selecting.current = null;
    selectAtRef.current(null, x, y);
  }, []);
  const selectMoveFromUI = useCallback((x: number, y: number) => {
    if (selecting.current) selectAtRef.current(selecting.current, x, y);
  }, []);
  const selectEndFromUI = useCallback(() => {
    selecting.current = null;
  }, []);
  const clearSelectionFromUI = useCallback(() => {
    if (cb.current.selection) cb.current.select(null);
  }, []);

  const dragHandle = useCallback(
    (side: HandleSide, x: number, y: number) => {
      const p = posRef.current;
      const sel = cb.current.selection;
      if (!p || p.page < 0 || !sel || sel.section !== p.section) return;
      const caret = engine.caretOnPage(p.section, p.page, x, y);
      if (!caret) return;
      const other: PagePosition = side === 'start' ? sel.range.end : sel.range.start;
      const order = comparePositions(caret, other);
      if (order === 0) return; // never collapse to nothing
      cb.current.select({ section: p.section, range: order < 0 ? { start: caret, end: other } : { start: other, end: caret } });
    },
    [engine],
  );

  // ---- gestures -----------------------------------------------------------------------
  const handleTap = useCallback(
    (x: number, y: number) => {
      const p = posRef.current;
      if (!p) return;
      const hit = engine.peekPartial(p.section)?.hitTest(p.page, x, y);
      if (hit?.href) {
        cb.current.onLink(hit.href, hit.noteref ? { label: hit.label } : undefined);
        return;
      }
      const ph = cb.current.pressHighlight;
      const marked = ph ? engine.highlightAtPage(p.section, p.page, x, y, ph.accept) : undefined;
      if (ph && marked) {
        ph.press(marked.highlight, marked.text, boundsOf(marked.rects)); // page coordinates are view coordinates
        return;
      }
      // (right to left: the left zone goes forward)
      const w = widthRef.current;
      if (x < w * tapZoneWidth) turn(signRef.current === 1 ? -1 : 1);
      else if (x > w * (1 - tapZoneWidth)) turn(signRef.current === 1 ? 1 : -1);
      else cb.current.onPress();
    },
    [engine, turn, tapZoneWidth],
  );
  const handleTapRef = useRef(handleTap);
  handleTapRef.current = handleTap;
  const tapFromUI = useCallback((x: number, y: number) => {
    if (cb.current.selection) {
      cb.current.select(null); // a tap dismisses the selection
      return;
    }
    handleTapRef.current(x, y);
  }, []);

  const pan = Gh.usePanGesture({
    activeOffsetX: [-8, 8],
    failOffsetY: [-14, 14],
    onActivate: () => {
      'worklet';
      scheduleOnRN(clearSelectionFromUI); // a page swipe clears the selection
    },
    onUpdate: (e) => {
      'worklet';
      if (!animatingSV.value) translateX.value = -signSV.value * baseSV.value * widthSV.value + e.translationX;
    },
    onDeactivate: (e) => {
      'worklet';
      if (animatingSV.value) return;
      const w = widthSV.value || 1;
      const sgn = signSV.value;
      const rest = -sgn * baseSV.value * widthSV.value;
      // PanResponder used px/ms (0.35); gesture handler reports px/s. A swipe to the left
      // brings in the page on the right: the next one left to right, the previous right to left.
      const left = e.translationX < -w * 0.18 || e.velocityX < -350;
      const right = e.translationX > w * 0.18 || e.velocityX > 350;
      const dir = (left ? sgn : right ? -sgn : 0) as 1 | -1 | 0;
      if (dir === 0 || (dir === 1 && !canNext.value) || (dir === -1 && !canPrev.value)) {
        translateX.value = withSpring(rest, { overshootClamping: true });
        return;
      }
      animatingSV.value = 1;
      translateX.value = withTiming(rest - sgn * dir * w, { duration: turnMsSV.value ? 180 : 0 }, (finished?: boolean) => {
        'worklet';
        if (finished) scheduleOnRN(commitFromUI, dir);
      });
    },
  });
  const tap = Gh.useTapGesture({
    onActivate: (e) => {
      'worklet';
      scheduleOnRN(tapFromUI, e.x, e.y);
    },
  });
  // A finger held still selects; it fails as soon as it moves first, so swipes still turn.
  const selectPan = Gh.usePanGesture({
    activateAfterLongPress: LONG_PRESS_MS,
    onActivate: (e) => {
      'worklet';
      scheduleOnRN(selectStartFromUI, e.x, e.y);
    },
    onUpdate: (e) => {
      'worklet';
      scheduleOnRN(selectMoveFromUI, e.x, e.y);
    },
    onFinalize: () => {
      'worklet';
      scheduleOnRN(selectEndFromUI);
    },
  });
  const gesture = Gh.useExclusiveGestures(selectPan, pan, tap);
  const animatedStyle = Rea.useAnimatedStyle(() => ({ transform: [{ translateX: translateX.value }] }));

  // Render + commit duration (works in production, unlike React.Profiler).
  useLayoutEffect(() => {
    props.onMetric({ name: 'commit', section: posRef.current?.section ?? -1, ms: now() - renderStart });
  });

  // ---- render -----------------------------------------------------------------------
  const prevPos = neighbour(pos, -1);
  const nextPos = neighbour(pos, 1);
  // Three native canvases are reused: slot k always shows the strip index ≡ k (mod 3), so
  // a turn re-targets only the slot that left the screen. They render in a fixed order
  // (by key), so React never reorders — and Android never re-attaches — a canvas.
  const slots = [
    { pos: prevPos, offset: -1 },
    { pos, offset: 0 },
    { pos: nextPos, offset: 1 },
  ]
    .map((s) => ({ ...s, index: slotBase.current + s.offset }))
    .map((s) => ({ ...s, key: `slot-${((s.index % 3) + 3) % 3}` }))
    .sort((a, b) => (a.key < b.key ? -1 : 1));
  const currentReady = !!(pos && pos.page >= 0 && (engine.peekPartial(pos.section)?.pageCount ?? 0) > pos.page);
  useEffect(() => {
    canPrev.value = prevPos ? 1 : 0;
    canNext.value = nextPos ? 1 : 0;
  });

  return (
    <>
      <Gh.GestureHandlerRootView style={StyleSheet.absoluteFill}>
      <Gh.GestureDetector gesture={gesture}>
      {/* gestures report x/y relative to this untransformed view, i.e. in page coordinates */}
      <View style={StyleSheet.absoluteFill} collapsable={false}>
      <Rea.default.View style={[StyleSheet.absoluteFill, animatedStyle]}>
        {slots.map((slot) => {
          const onPage = slot.pos && slot.pos.page >= 0 ? slot.pos : null;
          const drawable = onPage ? engine.page(onPage.section, onPage.page) : undefined;
          // highlights go under the text (the page picture has no background)
          const marks = onPage ? engine.pageHighlights(onPage.section, onPage.page) : [];
          const sel = props.selection;
          const selPath = onPage && sel && sel.section === onPage.section ? engine.rangePathOnPage(sel.section, onPage.page, sel.range) : null;
          return (
            <View
              key={slot.key}
              style={[styles.page, { width, height, left: sign * slot.index * width, backgroundColor: theme.backgroundColor }]}
            >
              <Canvas style={{ width, height }} pointerEvents="none">
                {marks.map((m) => (
                  <Path key={m.color} path={m.path} color={m.color} />
                ))}
                {selPath ? <Path path={selPath} color={props.selectionColor} /> : null}
                {drawable?.picture ? <Picture picture={drawable.picture} /> : null}
                {drawable?.image ? <SkiaImage image={drawable.image} x={0} y={0} width={width} height={height} fit="fill" /> : null}
              </Canvas>
              {screenReader && onPage && slot.offset === 0 ? (
                <AccessibilityLayer
                  ref={firstA11yItem}
                  items={engine.accessibilityOnPage(onPage.section, onPage.page)}
                  onLink={a11yLink}
                  onPress={a11yPress}
                  onNext={a11yNext}
                  onPrev={a11yPrev}
                />
              ) : null}
            </View>
          );
        })}
      </Rea.default.View>
      </View>
      </Gh.GestureDetector>
      </Gh.GestureHandlerRootView>
      {props.selection && pos && pos.page >= 0 && props.selection.section === pos.section ? (
        <SelectionHandles
          {...engine.handlesOnPage(pos.section, pos.page, props.selection.range)}
          color={solidColor(props.selectionColor)}
          onDrag={dragHandle}
        />
      ) : null}
      {!currentReady ? (
        <View style={styles.loading} pointerEvents="none">
          <ActivityIndicator color={theme.mutedColor} />
        </View>
      ) : null}
    </>
  );
});

const styles = StyleSheet.create({
  page: { position: 'absolute', top: 0 },
  loading: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
});
