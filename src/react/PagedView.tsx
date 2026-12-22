/**
 * Paginated flow: a horizontal pager of three reused Skia canvases (previous, current,
 * next page). Page turns by swipe or by tapping the left/right zones.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  PanResponder,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type PanResponderGestureState,
} from 'react-native';
import { Canvas, Image as SkiaImage, Path, Picture } from 'react-native-skia';

import { SelectionHandles, solidColor, type HandleSide } from './SelectionHandles';
import { AccessibilityLayer, useReduceMotion, useAccessibilityLayer, type ViewRef } from './a11y';
import { boundsOf, LONG_PRESS_MS, type ViewHandle, type ViewProps } from './viewTypes';
import { comparePositions, unionRanges, type ContentRange } from '../content/ranges';
import type { PagePosition } from '../layout/paginator';
import { now } from '../perf';

interface Pos {
  section: number;
  /** -1 = last page of the section (resolved once laid out). */
  page: number;
}

export const PagedView = forwardRef<ViewHandle, ViewProps>(function PagedView(props, ref) {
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

  // ---- pager animation ----------------------------------------------------------------
  // Pages sit on an endless horizontal strip: the slot for strip index i is at
  // x = sign·i·width (sign: -1 when pages turn right to left), and the current page is strip
  // index `slotBase`. A turn slides the strip by one width and bumps `slotBase`; the page
  // that slid in stays exactly where it is, and only the off-screen slot is moved to the far
  // side. Nothing visible moves or remounts when the
  // turn is committed (resetting the offset and repositioning slots instead reached the
  // screen on different frames on Android, flashing a blank page after each turn).
  const translateX = useRef(new Animated.Value(0)).current;
  const screenReader = useAccessibilityLayer(props.accessibilityLayer);
  const reduceMotion = useReduceMotion();
  const reduceMotionRef = useRef(reduceMotion);
  reduceMotionRef.current = reduceMotion;
  /** Strip index of the current page; changes by ±1 on each page turn. */
  const slotBase = useRef(0);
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
  /** translateX when the current page is at rest. */
  const rest = useCallback(() => -signRef.current * slotBase.current * widthRef.current, []);

  // a new width (or direction) moves every slot: re-centre the strip on the current page
  useLayoutEffect(() => {
    if (!animating.current) translateX.setValue(rest());
  }, [width, sign, translateX, rest]);

  // ---- jumps from the shell (initial location, display(), relayout, mode switch) -----
  useEffect(() => {
    if (!jump) return;
    const next = { section: jump.target.section, page: jump.target.page };
    anchoredPos.current = jump.anchored ? next : null;
    // the page changes anyway: a good moment to bring a long-travelled strip back to 0
    if (Math.abs(slotBase.current) > 1000 && !animating.current) {
      slotBase.current = 0;
      translateX.setValue(0);
    }
    setPos(next);
  }, [jump, translateX]);

  const settle = useCallback(
    () => Animated.spring(translateX, { toValue: rest(), useNativeDriver: true, bounciness: 0 }).start(),
    [translateX, rest],
  );

  const turn = useCallback(
    (dir: 1 | -1) => {
      const target = neighbour(posRef.current, dir);
      if (!target || animating.current) {
        if (!animating.current) settle();
        return;
      }
      animating.current = true;
      // reduce motion: no slide, the page just changes
      const duration = reduceMotionRef.current ? 0 : 220;
      Animated.timing(translateX, { toValue: rest() - signRef.current * dir * widthRef.current, duration, useNativeDriver: true }).start(() => {
        animating.current = false;
        slotBase.current += dir; // the strip is already at the new rest position
        anchoredPos.current = null; // user navigation: the anchor follows the reader
        cb.current.select(null);
        setPos(target);
      });
    },
    [neighbour, translateX, rest, settle],
  );

  // ---- screen readers -------------------------------------------------------------------
  // Page-turn actions move the screen reader's focus to the new page's first element.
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
  // Long-press selects the word under the finger; moving without lifting extends the
  // selection; the handles adjust either end; a tap or a page swipe clears it.
  const longPress = useRef<ReturnType<typeof setTimeout> | null>(null);
  const grant = useRef({ x: 0, y: 0 });
  /** Set while a long-press drag is extending the selection from this word. */
  const selecting = useRef<ContentRange | null>(null);
  const cancelLongPress = () => {
    if (longPress.current) clearTimeout(longPress.current);
    longPress.current = null;
  };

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
      selectionRect: (sel) => {
        const p = posRef.current;
        const rects = p && p.section === sel.section ? engine.rangeRectsOnPage(p.section, p.page, sel.range) : [];
        return rects.length ? boundsOf(rects) : undefined; // page coordinates are view coordinates
      },
    }),
    [turn, engine, pos, reveal],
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
  const turnRef = useRef(turn);
  turnRef.current = turn;

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e: GestureResponderEvent) => {
          cancelLongPress();
          selecting.current = null;
          const { locationX, locationY } = e.nativeEvent;
          grant.current = { x: locationX, y: locationY };
          if (animating.current) return;
          longPress.current = setTimeout(() => {
            longPress.current = null;
            translateX.setValue(rest()); // undo any small drag before the press fired
            selectAtRef.current(null, locationX, locationY);
          }, LONG_PRESS_MS);
        },
        onPanResponderMove: (_e, g) => {
          if (selecting.current) {
            selectAtRef.current(selecting.current, grant.current.x + g.dx, grant.current.y + g.dy);
            return;
          }
          if (Math.abs(g.dx) > 8 || Math.abs(g.dy) > 8) {
            cancelLongPress();
            if (Math.abs(g.dx) > 8 && cb.current.selection) cb.current.select(null);
          }
          if (!animating.current) translateX.setValue(rest() + g.dx);
        },
        onPanResponderRelease: (e: GestureResponderEvent, g: PanResponderGestureState) => {
          cancelLongPress();
          if (selecting.current) {
            selecting.current = null;
            return;
          }
          const w = widthRef.current || 1;
          if (Math.abs(g.dx) < 8 && Math.abs(g.dy) < 8) {
            if (!animating.current) translateX.setValue(rest());
            if (cb.current.selection) {
              cb.current.select(null); // a tap dismisses the selection
              return;
            }
            handleTapRef.current(e.nativeEvent.locationX, e.nativeEvent.locationY);
            return;
          }
          // a swipe to the left brings in the page on the right (the next one, left to right)
          const forward = signRef.current === 1 ? 1 : -1;
          if (g.dx < -w * 0.18 || g.vx < -0.35) turnRef.current(forward);
          else if (g.dx > w * 0.18 || g.vx > 0.35) turnRef.current(forward === 1 ? -1 : 1);
          else if (!animating.current) settle();
        },
        onPanResponderTerminate: () => {
          cancelLongPress();
          selecting.current = null;
          if (!animating.current) settle();
        },
      }),
    [translateX, rest, settle],
  );
  useEffect(() => cancelLongPress, []);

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

  return (
    <>
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateX }] }]} {...responder.panHandlers}>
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
      </Animated.View>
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
