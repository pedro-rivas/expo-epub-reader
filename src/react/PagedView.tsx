/**
 * Paginated flow: a horizontal pager of three reused Skia canvases (previous, current,
 * next page). Page turns by swipe or by tapping the left/right zones.
 */
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  PanResponder,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type PanResponderGestureState,
} from 'react-native';
import { Canvas, Image as SkiaImage, Picture } from 'react-native-skia';

import { now } from '../perf';
import type { ViewHandle, ViewProps } from './viewTypes';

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

  // ---- jumps from the shell (initial location, display(), relayout, mode switch) -----
  useEffect(() => {
    if (!jump) return;
    const next = { section: jump.target.section, page: jump.target.page };
    anchoredPos.current = jump.anchored ? next : null;
    setPos(next);
  }, [jump]);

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
  const translateX = useRef(new Animated.Value(0)).current;
  const pendingReset = useRef(false);
  /** Rotates by ±1 on each page turn; see slot keys in render. */
  const slotBase = useRef(0);
  const animating = useRef(false);
  const posRef = useRef(pos);
  posRef.current = pos;
  const widthRef = useRef(width);
  widthRef.current = width;

  useLayoutEffect(() => {
    if (pendingReset.current) {
      pendingReset.current = false;
      translateX.setValue(0);
    }
  }, [pos, translateX]);

  const turn = useCallback(
    (dir: 1 | -1) => {
      const target = neighbour(posRef.current, dir);
      if (!target || animating.current) {
        Animated.spring(translateX, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start();
        return;
      }
      animating.current = true;
      Animated.timing(translateX, { toValue: -dir * widthRef.current, duration: 220, useNativeDriver: true }).start(() => {
        animating.current = false;
        pendingReset.current = true;
        slotBase.current += dir;
        anchoredPos.current = null; // user navigation: the anchor follows the reader
        setPos(target);
      });
    },
    [neighbour, translateX],
  );

  useImperativeHandle(
    ref,
    () => ({
      next: () => turn(1),
      prev: () => turn(-1),
      getLocation: () => (pos && pos.page >= 0 ? engine.location(pos.section, pos.page) : undefined),
    }),
    [turn, engine, pos],
  );

  // ---- gestures -----------------------------------------------------------------------
  const handleTap = useCallback(
    (x: number, y: number) => {
      const p = posRef.current;
      if (!p) return;
      const hit = engine.peekPartial(p.section)?.hitTest(p.page, x, y);
      if (hit?.href) {
        cb.current.onLink(hit.href);
        return;
      }
      const w = widthRef.current;
      if (x < w * tapZoneWidth) turn(-1);
      else if (x > w * (1 - tapZoneWidth)) turn(1);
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
        onPanResponderMove: (_e, g) => {
          if (!animating.current) translateX.setValue(g.dx);
        },
        onPanResponderRelease: (e: GestureResponderEvent, g: PanResponderGestureState) => {
          const w = widthRef.current || 1;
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

  // Render + commit duration (works in production, unlike React.Profiler).
  useLayoutEffect(() => {
    props.onMetric({ name: 'commit', section: posRef.current?.section ?? -1, ms: now() - renderStart });
  });

  // ---- render -----------------------------------------------------------------------
  const prevPos = neighbour(pos, -1);
  const nextPos = neighbour(pos, 1);
  // Keys rotate with page turns, so the three native canvases are reused: a turn moves
  // two of them and gives the third a new picture instead of mounting a new view.
  const slotKey = (offset: number) => `slot-${(((slotBase.current + offset) % 3) + 3) % 3}`;
  const slots = [
    { key: slotKey(-1), pos: prevPos, offset: -1 },
    { key: slotKey(0), pos, offset: 0 },
    { key: slotKey(1), pos: nextPos, offset: 1 },
  ];
  const currentReady = !!(pos && pos.page >= 0 && (engine.peekPartial(pos.section)?.pageCount ?? 0) > pos.page);

  return (
    <>
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateX }] }]} {...responder.panHandlers}>
        {slots.map((slot) => {
          const drawable = slot.pos && slot.pos.page >= 0 ? engine.page(slot.pos.section, slot.pos.page) : undefined;
          return (
            <View
              key={slot.key}
              style={[styles.page, { width, height, left: slot.offset * width, backgroundColor: theme.backgroundColor }]}
            >
              <Canvas style={{ width, height }} pointerEvents="none">
                {drawable?.picture ? <Picture picture={drawable.picture} /> : null}
                {drawable?.image ? <SkiaImage image={drawable.image} x={0} y={0} width={width} height={height} fit="fill" /> : null}
              </Canvas>
            </View>
          );
        })}
      </Animated.View>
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
