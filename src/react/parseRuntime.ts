/**
 * Background worklet runtime for off-thread chapter parsing (experiment
 * `parseThread: 'worklet'`). Needs react-native-worklets in bundle mode; if the runtime
 * can't run the parser, `runParseJob` rejects and the engine falls back to the JS thread.
 */
import { parseChapterJob, type ParseJob } from '../content/parseWorker';

type WorkletsModule = typeof import('react-native-worklets', { with: { 'resolution-mode': 'import' } });

let runtime: { wk: WorkletsModule; rt: ReturnType<WorkletsModule['createWorkletRuntime']> } | null | undefined;

function get() {
  if (runtime === undefined) {
    try {
      const wk = require('react-native-worklets') as WorkletsModule;
      runtime = { wk, rt: wk.createWorkletRuntime({ name: 'epub-parse' }) };
    } catch {
      runtime = null;
    }
  }
  return runtime;
}

export function parseRuntimeAvailable(): boolean {
  return !!get();
}

/** Parse a chapter on the background runtime; resolves with serialized content. */
export function runParseJob(job: ParseJob): Promise<string> {
  const r = get();
  if (!r) return Promise.reject(new Error('worklets not available'));
  return r.wk.runOnRuntimeAsync(r.rt, parseChapterJob, job);
}
