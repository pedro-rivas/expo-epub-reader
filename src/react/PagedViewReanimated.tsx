/**
 * Paginated flow with UI-thread page turns (experiment `pager: 'reanimated'`, or
 * `pageTurn: 'curl'`): the drag, the release decision and the turn animation run on the UI
 * thread (Reanimated + Gesture Handler), so they stay smooth while JavaScript is busy; JS
 * only commits the new position afterwards. Same page logic as PagedView (positions, partial layouts, prefetch).
 *
 * Pages slide, or curl (`pageTurn: 'curl'`): then the strip stays put and a canvas over it
 * draws the page curling (see pageCurl.ts), the corner following the finger.
 *
 * Reanimated, react-native-worklets and react-native-gesture-handler are optional peer
 * dependencies: `pagerUiThreadAvailable()` tells whether they are installed.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, StyleSheet, View } from 'react-native';
import { Canvas, Image as SkiaImage, Path, Picture, Skia, type SkShader } from 'react-native-skia';

import { SelectionHandles, solidColor, type HandleSide } from './SelectionHandles';
import { AccessibilityLayer, useReduceMotion, useAccessibilityLayer, type ViewRef } from './a11y';
import { comparePositions, unionRanges, type ContentRange } from '../content/ranges';
import type { PagePosition } from '../layout/paginator';
import { now } from '../perf';
import { curlGone, curlRadius, pageCurlEffect, pageShader, recordCurl } from './pageCurl';
import { boundsOf, LONG_PRESS_MS, type ViewHandle, type ViewProps } from './viewTypes';

/** A page curled over by a tap or next()/prev(), in ms. */
const CURL_TURN_MS = 450;
/** A dragged page curling the rest of the way (over or back), at most, in ms. */
const CURL_RELEASE_MS = 360;

/** The pages around the current one, as shaders for the curl. */
interface CurlPages {
  prev: SkShader | null;
  cur: SkShader | null;
  next: SkShader | null;
}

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
  // `slotBase` at x = sign·slotBase·width, and the strip rests at
  // translateX = -sign·slotBase·width.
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
  const heightSV = Rea.useSharedValue(height);

  // ---- page curl (UI thread) -----------------------------------------------------------
  const curlFx = props.pageTurn === 'curl' ? pageCurlEffect() : null;
  const curlOn = !!curlFx;
  const curlOnRef = useRef(curlOn);
  curlOnRef.current = curlOn;
  /** 1 in curl mode (read by the gestures). */
  const curlModeSV = Rea.useSharedValue(curlOn ? 1 : 0);
  /** 1 while the curl is drawn over the strip. */
  const curling = Rea.useSharedValue(0);
  /** The turn being curled: 1 forward (the current page curls away), -1 back (the previous page curls in). */
  const curlDirSV = Rea.useSharedValue(0);
  // the lifted corner and where the finger has pulled it, with the spine on the left
  const cornerX = Rea.useSharedValue(0);
  const cornerY = Rea.useSharedValue(0);
  const fingerX = Rea.useSharedValue(0);
  const fingerY = Rea.useSharedValue(0);
  // the pages of the turn under way (fixed when it starts) and the pages around this one
  const curlFrom = Rea.useSharedValue<SkShader | null>(null);
  const curlTo = Rea.useSharedValue<SkShader | null>(null);
  const pagesSV = Rea.useSharedValue<CurlPages>({ prev: null, cur: null, next: null });
  const pagesRef = useRef<CurlPages>({ prev: null, cur: null, next: null });
  const paperSV = Rea.useSharedValue<number[]>([1, 1, 1, 1]);
  useEffect(() => {
    curlModeSV.value = curlOn ? 1 : 0;
    paperSV.value = Array.from(Skia.Color(theme.backgroundColor));
  }, [curlOn, theme.backgroundColor, curlModeSV, paperSV]);
  const emptyPicture = useMemo(() => {
    const recorder = Skia.PictureRecorder();
    recorder.beginRecording(Skia.XYWHRect(0, 0, 1, 1));
    return recorder.finishRecordingAsPicture();
  }, []);
  const curlPicture = Rea.useDerivedValue(() => {
    const from = curlFrom.value;
    const to = curlTo.value;
    if (!curlFx || !curling.value || !from || !to) return emptyPicture;
    return recordCurl(curlFx, from, to, {
      width: widthSV.value,
      height: heightSV.value,
      cornerX: cornerX.value,
      cornerY: cornerY.value,
      fingerX: fingerX.value,
      fingerY: fingerY.value,
      radius: curlRadius(widthSV.value),
      rtl: signSV.value === -1,
      paper: paperSV.value,
    });
  });

  // a new width (or direction) moves every slot: re-centre the strip on the current page
  useLayoutEffect(() => {
    widthSV.value = width;
    heightSV.value = height;
    signSV.value = sign;
    if (!animating.current) translateX.value = -sign * slotBase.current * width;
  }, [width, height, sign, widthSV, heightSV, signSV, translateX]);

  useLayoutEffect(() => {
    if (pendingCommit.current) {
      pendingCommit.current = false;
      animatingSV.value = 0;
      // the new page is on the strip now: the curl (showing it too) can go
      curling.value = 0;
      curlDirSV.value = 0;
    }
  }, [pos, animatingSV, curling, curlDirSV]);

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
        curling.value = 0;
        curlDirSV.value = 0;
        return;
      }
      pendingCommit.current = true;
      slotBase.current += dir; // a slide left the strip at the new rest position; a curl didn't move it
      baseSV.value = slotBase.current;
      translateX.value = -signRef.current * slotBase.current * widthRef.current;
      anchoredPos.current = null; // user navigation: the anchor follows the reader
      cb.current.select(null);
      setPos(target);
    },
    [neighbour, translateX, animatingSV, baseSV, curling, curlDirSV, withSpring],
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
      const pages = pagesRef.current;
      const from = dir === 1 ? pages.cur : pages.prev;
      const to = dir === 1 ? pages.next : pages.cur;
      if (curlOnRef.current && from && to) {
        // the bottom corner, pulled across and a little up (back: the reverse)
        const w = widthRef.current;
        const h = heightSV.value;
        const gone = curlGone(w);
        const lifted = h * 0.85;
        curlFrom.value = from;
        curlTo.value = to;
        curlDirSV.value = dir;
        cornerX.value = w;
        cornerY.value = h;
        fingerX.value = dir === 1 ? w : gone;
        fingerY.value = dir === 1 ? h : lifted;
        curling.value = 1;
        const duration = turnMsSV.value ? CURL_TURN_MS : 0;
        fingerY.value = withTiming(dir === 1 ? lifted : h, { duration });
        fingerX.value = withTiming(dir === 1 ? gone : w, { duration }, (finished?: boolean) => {
          'worklet';
          if (finished) scheduleOnRN(commitFromUI, dir);
        });
        return;
      }
      translateX.value = withTiming(rest - signRef.current * dir * widthRef.current, { duration: turnMsSV.value }, (finished?: boolean) => {
        'worklet';
        if (finished) scheduleOnRN(commitFromUI, dir);
      });
    },
    [neighbour, translateX, animatingSV, commitFromUI, withTiming, withSpring, scheduleOnRN, curlFrom, curlTo, curlDirSV, cornerX, cornerY, fingerX, fingerY, curling, heightSV, turnMsSV],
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
      if (animating.current || animatingSV.value) return true; // a turn (or swipe) is under way: the next mark retries
      anchoredPos.current = null; // following the voice moves the reading position
      setPos({ section, page });
      return true;
    },
    [engine, neighbour, turn, animatingSV],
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

  /** Curl mode: the pan is active but hasn't moved yet (the move decides which way to curl). */
  const curlPending = Rea.useSharedValue(0);
  /** Starts curling: forward on a move toward the spine, back otherwise; the corner nearest the finger lifts. */
  const startCurl = (translationX: number, y0: number) => {
    'worklet';
    const sgn = signSV.value;
    const dir = translationX < 0 ? sgn : -sgn;
    const pages = pagesSV.value;
    const from = dir === 1 ? pages.cur : pages.prev;
    const to = dir === 1 ? pages.next : pages.cur;
    if ((dir === 1 && !canNext.value) || (dir === -1 && !canPrev.value) || !from || !to) {
      curlDirSV.value = 0; // nothing to curl (yet): the strip slides instead
      return;
    }
    const w = widthSV.value;
    const h = heightSV.value;
    curlFrom.value = from;
    curlTo.value = to;
    curlDirSV.value = dir;
    cornerX.value = w;
    cornerY.value = y0 < h / 3 ? 0 : y0 > (2 * h) / 3 ? h : y0;
    fingerX.value = dir === 1 ? w : curlGone(w);
    fingerY.value = cornerY.value;
    curling.value = 1;
  };
  const pan = Gh.usePanGesture({
    activeOffsetX: [-8, 8],
    failOffsetY: [-14, 14],
    onActivate: () => {
      'worklet';
      scheduleOnRN(clearSelectionFromUI); // a page swipe clears the selection
      if (!curlModeSV.value || animatingSV.value) return;
      // curl: the first move says which way (Android reports no translation on activation yet)
      curlDirSV.value = 0;
      curlPending.value = 1;
    },
    onUpdate: (e) => {
      'worklet';
      if (curlPending.value) {
        if (e.translationX === 0) return;
        curlPending.value = 0;
        startCurl(e.translationX, e.y - e.translationY);
      }
      if (curlModeSV.value && curlDirSV.value) {
        if (!curling.value || animatingSV.value) return;
        // forward, the corner follows the finger; back, the roll does, coming in from the
        // spine's side (with the spine on the left: toward it is negative)
        const w = widthSV.value || 1;
        const h = heightSV.value;
        const gone = curlGone(w);
        const dx = e.translationX * signSV.value;
        // (back: a fold at dx - R; the fold is at (corner + finger - πR) / 2)
        const x = curlDirSV.value === 1 ? w + dx : 2 * dx - w + (Math.PI - 2) * curlRadius(w);
        fingerX.value = Math.min(w, Math.max(gone, x));
        fingerY.value = Math.min(1.5 * h, Math.max(-0.5 * h, cornerY.value + e.translationY));
        return;
      }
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
      curlPending.value = 0;
      const curlDir = curlDirSV.value;
      if (curlModeSV.value && curlDir) {
        if (!curling.value) return;
        // released: the page curls the rest of the way over, or back where it came from
        const commit = dir === curlDir;
        const gone = curlGone(w);
        const target = (curlDir === 1) === commit ? gone : w;
        const share = Math.min(1, (1.5 * Math.abs(target - fingerX.value)) / (w - gone));
        const duration = turnMsSV.value ? 80 + (CURL_RELEASE_MS - 80) * share : 0;
        animatingSV.value = 1;
        fingerY.value = withTiming(cornerY.value, { duration });
        fingerX.value = withTiming(target, { duration }, (finished?: boolean) => {
          'worklet';
          if (!finished) return;
          if (commit) scheduleOnRN(commitFromUI, curlDir as 1 | -1);
          else {
            curling.value = 0;
            curlDirSV.value = 0;
            animatingSV.value = 0;
          }
        });
        return;
      }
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
  // A finger held still selects. It fails as soon as the finger moves first (fail offsets
  // only count before it activates), so the page pan, which waits for it, starts at once
  // instead of after the long-press delay.
  const selectPan = Gh.usePanGesture({
    activateAfterLongPress: LONG_PRESS_MS,
    failOffsetX: [-10, 10],
    failOffsetY: [-10, 10],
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

  // the pages around this one as shaders for the curl (kept while their content is the same)
  const shaderCache = useRef(new Map<string, { content: unknown[]; shader: SkShader }>());
  const curlShader = (p: Pos | null): SkShader | null => {
    if (!curlOn || !p || p.page < 0) return null;
    const drawable = engine.page(p.section, p.page);
    if (!drawable) return null;
    const key = `${p.section}:${p.page}`;
    const content = [drawable, props.highlightsVersion, theme.backgroundColor, width, height];
    const cached = shaderCache.current.get(key);
    if (cached && cached.content.every((c, i) => c === content[i])) return cached.shader;
    const shader = pageShader({
      width,
      height,
      background: theme.backgroundColor,
      marks: engine.pageHighlights(p.section, p.page),
      picture: drawable.picture ?? undefined,
      image: drawable.image ?? undefined,
    });
    shaderCache.current.set(key, { content, shader });
    return shader;
  };
  const curlPages: CurlPages = { prev: curlShader(prevPos), cur: curlShader(pos), next: curlShader(nextPos) };
  if (curlOn) {
    const keep = new Set([prevPos, pos, nextPos].map((p) => p && `${p.section}:${p.page}`));
    for (const key of shaderCache.current.keys()) if (!keep.has(key)) shaderCache.current.delete(key);
  }
  pagesRef.current = curlPages;
  useEffect(() => {
    pagesSV.value = pagesRef.current;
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
      {curlOn ? (
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          <Picture picture={curlPicture} />
        </Canvas>
      ) : null}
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
