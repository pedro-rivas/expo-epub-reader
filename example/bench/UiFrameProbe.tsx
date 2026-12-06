/**
 * Measures frame intervals on the UI thread (Reanimated frame callback), so UI smoothness
 * can be compared while the JS thread is busy. Works with either pager variant.
 */
import { forwardRef, useImperativeHandle } from 'react';
import { useFrameCallback, useSharedValue } from 'react-native-reanimated';

export interface UiFrameStats {
  frames: number;
  /** Frames that took longer than 1.5 vsyncs (> 25 ms). */
  jankPct: number;
  maxMs: number;
}

export interface UiFrameProbeHandle {
  start(): void;
  stop(): UiFrameStats;
}

export const UiFrameProbe = forwardRef<UiFrameProbeHandle>(function UiFrameProbe(_props, ref) {
  const on = useSharedValue(0);
  const frames = useSharedValue(0);
  const jank = useSharedValue(0);
  const max = useSharedValue(0);
  useFrameCallback((info) => {
    'worklet';
    if (!on.value) return;
    const dt = info.timeSincePreviousFrame ?? 0;
    if (dt <= 0) return;
    frames.value += 1;
    if (dt > 25) jank.value += 1;
    if (dt > max.value) max.value = dt;
  });
  useImperativeHandle(ref, () => ({
    start() {
      frames.value = 0;
      jank.value = 0;
      max.value = 0;
      on.value = 1;
    },
    stop() {
      on.value = 0;
      const f = frames.value;
      return { frames: f, jankPct: f ? (100 * jank.value) / f : 0, maxMs: max.value };
    },
  }));
  return null;
});
