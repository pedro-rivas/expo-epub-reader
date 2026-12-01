/**
 * react-native-skia v3 replays display lists on a native thread, so a picture/image/
 * paragraph can still be in use for a frame or two after React has stopped referencing
 * it. Disposing immediately triggers "Attempted to access a disposed object". Instead
 * we release explicitly after a grace period (the GC would eventually do it too, but
 * native memory isn't visible to it, so explicit release keeps memory flat).
 */
interface Disposable {
  dispose?: () => void;
}

const GRACE_MS = 2500;
let queue: Disposable[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

export function disposeLater(...objects: (Disposable | null | undefined)[]): void {
  for (const o of objects) if (o && typeof o.dispose === 'function') queue.push(o);
  if (timer || !queue.length) return;
  timer = setTimeout(() => {
    const batch = queue;
    queue = [];
    timer = null;
    for (const o of batch) {
      try {
        o.dispose!();
      } catch {
        // already released
      }
    }
  }, GRACE_MS);
}
