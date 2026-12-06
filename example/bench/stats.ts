export const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

export function quantile(a: number[], q: number): number {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

export const median = (a: number[]) => quantile(a, 0.5);
export const r2 = (n: number) => Math.round(n * 100) / 100;

/** djb2 string hash → base36, for layout fingerprints. */
export function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export interface HermesSnapshot {
  heapMB: number;
  gcCount: number;
  gcMs: number;
}

export function hermes(): HermesSnapshot {
  const s =
    (globalThis as { HermesInternal?: { getInstrumentedStats?: () => Record<string, number> } }).HermesInternal?.getInstrumentedStats?.() ?? {};
  return {
    heapMB: (s.js_heapSize ?? s.js_allocatedBytes ?? 0) / 1048576,
    gcCount: s.js_numGCs ?? 0,
    // js_gcCPUTime is seconds in Hermes' instrumented stats
    gcMs: (s.js_gcCPUTime ?? 0) * 1000,
  };
}

/** Frame-interval monitor on the JS thread (requestAnimationFrame deltas). */
export function frameMonitor() {
  const frames: number[] = [];
  let running = true;
  let last = performance.now();
  const loop = () => {
    const t = performance.now();
    frames.push(t - last);
    last = t;
    if (running) requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  return {
    stop() {
      running = false;
      const f = frames.slice(2);
      return {
        p50: quantile(f, 0.5),
        p95: quantile(f, 0.95),
        max: f.length ? Math.max(...f) : 0,
        over16pct: f.length ? (100 * f.filter((x) => x > 17.5).length) / f.length : 0,
        over33pct: f.length ? (100 * f.filter((x) => x > 34).length) / f.length : 0,
        count: f.length,
      };
    },
  };
}

/**
 * Long-task monitor: a timer that should fire every `intervalMs`; any extra delay is
 * time the JS thread was blocked by one task (layout, parsing…). Unlike frame intervals
 * this sees blocking even when nothing is animating.
 */
export function taskMonitor(intervalMs = 10) {
  const gaps: number[] = [];
  let running = true;
  let last = performance.now();
  const tick = () => {
    const t = performance.now();
    gaps.push(Math.max(0, t - last - intervalMs));
    last = t;
    if (running) setTimeout(tick, intervalMs);
  };
  setTimeout(tick, intervalMs);
  return {
    stop() {
      running = false;
      return {
        max: gaps.length ? Math.max(...gaps) : 0,
        p99: quantile(gaps, 0.99),
        over16: gaps.filter((g) => g > 16).length,
        over50: gaps.filter((g) => g > 50).length,
        blockedMs: gaps.reduce((a, g) => a + (g > 16 ? g : 0), 0),
      };
    },
  };
}

const CAL_TEXT = Array.from({ length: 4000 }, (_, i) => `calibration-${i}-${(i * 2654435761) % 997}`).join('|');

/**
 * Control workload: a fixed CPU-bound JS task. If it runs much slower than usual, the
 * device was busy (background work, thermal throttling) and the run is flagged as noisy.
 */
export function calibrate(): number {
  // best of 3 rounds: filters single GC pauses, keeps sustained slowdowns
  let best = Infinity;
  for (let round = 0; round < 3; round++) {
    const t0 = performance.now();
    let acc = '';
    for (let i = 0; i < 12; i++) acc = hash(CAL_TEXT + acc);
    best = Math.min(best, performance.now() - t0);
    if (acc === 'never') console.log(acc); // keep the work observable
  }
  return best;
}
