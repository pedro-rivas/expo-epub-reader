#!/usr/bin/env node
/**
 * Runs the in-app A/B benchmark on the iOS simulator or an Android device/emulator and
 * writes a comparison report.
 *
 *   node scripts/bench.mjs --variants baseline,builderReuse --iterations 3 \
 *        --phases open,pipeline --label compute [--platform ios|android] [--device <udid|serial>]
 *
 * The app is launched fresh, the run is started with an `epubbench://run?...` deep link,
 * `[perf]` markers are read from the device log, native memory is sampled at each phase
 * boundary (iOS `footprint`; Android `dumpsys meminfo`), Android UI-thread frame stats are
 * taken from `dumpsys gfxinfo` per reader phase, and the app's JSON result is collected
 * (iOS: app container; Android: reassembled from log chunks).
 * Output: bench-results/<date>-<platform>-<label>.json and .md
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const BUNDLE = 'dev.expoepubreader.example';
const PROCESS = 'EPUBReaderExample';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// ------------------------------------------------------------------ args --
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true']);
    return acc;
  }, []),
);
const platform = args.platform ?? 'ios';
const variants = (args.variants ?? 'baseline').split(',');
const iterations = Number(args.iterations ?? 3);
const phases = args.phases ?? 'open,pipeline,reader,search';
const label = args.label ?? 'run';
const timeoutSec = Number(args.timeout ?? 1800);

const sh = (cmd, a) => execFileSync(cmd, a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const query = new URLSearchParams({ variants: variants.join(','), iterations: String(iterations), phases, label }).toString();
const url = `epubbench://run?${query}`;

// ------------------------------------------------------------ platforms --
function iosDriver() {
  const json = JSON.parse(sh('xcrun', ['simctl', 'list', 'devices', 'booted', '-j']));
  let udid = args.device;
  if (!udid) for (const list of Object.values(json.devices)) for (const d of list) if (d.state === 'Booted') udid = udid ?? d.udid;
  if (!udid) throw new Error('No booted simulator');
  const pid = () => {
    try {
      return sh('pgrep', ['-f', `${PROCESS}.app/${PROCESS}`]).split('\n')[0];
    } catch {
      return null;
    }
  };
  return {
    id: udid,
    launch() {
      try {
        sh('xcrun', ['simctl', 'terminate', udid, BUNDLE]);
      } catch {
        // not running
      }
      sh('xcrun', ['simctl', 'launch', udid, BUNDLE]);
    },
    logStream: () =>
      spawn('xcrun', [
        'simctl', 'spawn', udid, 'log', 'stream', '--style', 'compact', '--level', 'info',
        '--predicate', `process == "${PROCESS}" AND eventMessage CONTAINS "[perf]"`,
      ]),
    openUrl: () => sh('xcrun', ['simctl', 'openurl', udid, url]),
    memory() {
      const p = pid();
      if (!p) return {};
      try {
        const m = sh('footprint', [p]).match(/phys_footprint:\s+([\d.]+)\s*(KB|MB|GB)/);
        if (!m) return {};
        const v = Number(m[1]);
        return { footprintMB: m[2] === 'GB' ? v * 1024 : m[2] === 'KB' ? v / 1024 : v };
      } catch {
        return {};
      }
    },
    gfxReset() {},
    gfx: () => ({}),
    readResult(file) {
      const container = sh('xcrun', ['simctl', 'get_app_container', udid, BUNDLE, 'data']);
      return JSON.parse(readFileSync(join(container, 'Documents', file), 'utf8'));
    },
  };
}

function androidDriver() {
  const adb = join(process.env.ANDROID_HOME ?? join(homedir(), 'Library/Android/sdk'), 'platform-tools/adb');
  const serial = args.device ?? 'emulator-5554';
  const run = (...a) => sh(adb, ['-s', serial, ...a]);
  return {
    id: serial,
    launch() {
      run('shell', 'am', 'force-stop', BUNDLE);
      run('logcat', '-c');
      run('shell', 'monkey', '-p', BUNDLE, '-c', 'android.intent.category.LAUNCHER', '1');
    },
    logStream: () => spawn(adb, ['-s', serial, 'logcat', '-v', 'raw', 'ReactNativeJS:I', '*:S']),
    openUrl: () => run('shell', `am start -W -a android.intent.action.VIEW -d '${url}' ${BUNDLE}`),
    memory() {
      try {
        const out = run('shell', 'dumpsys', 'meminfo', BUNDLE);
        const pss = out.match(/TOTAL PSS:\s+(\d+)/);
        const gfx = out.match(/Graphics:\s+(\d+)/);
        return {
          pssMB: pss ? Number(pss[1]) / 1024 : NaN,
          graphicsMB: gfx ? Number(gfx[1]) / 1024 : NaN,
        };
      } catch {
        return {};
      }
    },
    gfxReset() {
      try {
        run('shell', 'dumpsys', 'gfxinfo', BUNDLE, 'reset');
      } catch {
        // ignore
      }
    },
    gfx() {
      try {
        const out = run('shell', 'dumpsys', 'gfxinfo', BUNDLE);
        const num = (re) => {
          const m = out.match(re);
          return m ? Number(m[1]) : NaN;
        };
        return {
          uiFrames: num(/Total frames rendered:\s+(\d+)/),
          uiJankPct: num(/Janky frames:\s+\d+\s+\(([\d.]+)%\)/),
          uiFrameP50: num(/^50th percentile:\s+(\d+)ms/m),
          uiFrameP90: num(/^90th percentile:\s+(\d+)ms/m),
          uiFrameP99: num(/^99th percentile:\s+(\d+)ms/m),
          gpuP50: num(/50th gpu percentile:\s+(\d+)ms/),
        };
      } catch {
        return {};
      }
    },
    readResult: () => null, // reassembled from log chunks
    /** Real swipes during the harness 'busy' window (3 forward, 1 back). */
    swipe(i) {
      const fwd = i % 4 !== 3;
      const [x1, x2] = fwd ? [950, 130] : [130, 950];
      spawn(adb, ['-s', serial, 'shell', 'input', 'swipe', String(x1), '1100', String(x2), '1100', '220']);
    },
  };
}

const driver = platform === 'android' ? androidDriver() : iosDriver();

// ------------------------------------------------------------------- run --
console.log(`${platform} ${driver.id} · variants ${variants.join(',')} · iterations ${iterations} · phases ${phases}`);
driver.launch();
await sleep(platform === 'android' ? 8000 : 5000);

const samples = [];
let swipeTimer = null;
const chunks = [];
let doneFile = null;
let failed = null;

const stream = driver.logStream();
let buf = '';
stream.stdout.on('data', (chunk) => {
  buf += chunk.toString();
  let nl;
  while ((nl = buf.indexOf('\n')) !== -1) {
    const line = buf.slice(0, nl);
    buf = buf.slice(nl + 1);
    const i = line.indexOf('[perf] ');
    if (i === -1) continue;
    let ev;
    try {
      ev = JSON.parse(line.slice(i + 7));
    } catch {
      continue;
    }
    if (ev.tag === 'swipes' && driver.swipe) {
      if (ev.state === 'start' && !swipeTimer) {
        let i = 0;
        swipeTimer = setInterval(() => driver.swipe(i++), 800);
      } else if (ev.state === 'stop' && swipeTimer) {
        clearInterval(swipeTimer);
        swipeTimer = null;
      }
    }
    if (ev.tag === 'phase') {
      if (ev.phase === 'reader' && ev.state === 'start') driver.gfxReset();
      const sample = { variant: ev.variant, iter: ev.iter, phase: ev.phase, state: ev.state, ...driver.memory() };
      if (ev.phase === 'reader' && ev.state === 'end') Object.assign(sample, driver.gfx());
      samples.push(sample);
      const mem = sample.footprintMB ?? sample.pssMB;
      process.stdout.write(`  ${ev.state === 'start' ? '▶' : '■'} ${ev.variant} #${ev.iter} ${ev.phase}${ev.state === 'end' && mem ? ` · ${mem.toFixed(0)} MB` : ''}\n`);
    } else if (ev.tag === 'chunk') chunks[ev.i] = ev.d;
    else if (ev.tag === 'done') doneFile = ev.file;
    else if (ev.tag === 'error') failed = ev.message;
  }
});
await sleep(1500);
driver.openUrl();

const deadline = Date.now() + timeoutSec * 1000;
while (!doneFile && !failed && Date.now() < deadline) await sleep(1000);
await sleep(1500); // let trailing chunks arrive
stream.kill();
if (failed) throw new Error(`benchmark failed in app: ${failed}`);
if (!doneFile) throw new Error('benchmark timed out');

let result = driver.readResult(doneFile);
if (!result) {
  if (chunks.length === 0 || chunks.some((c) => c === undefined)) throw new Error(`incomplete result chunks (${chunks.filter(Boolean).length}/${chunks.length})`);
  result = JSON.parse(chunks.join(''));
}

// ------------------------------------------------- merge native samples --
for (const s of samples) {
  if (s.state !== 'end' || s.iter === 0) continue;
  const run = result.results[s.variant]?.runs.find((r) => r.iter === s.iter);
  if (!run) continue;
  if (s.footprintMB !== undefined) run.metrics[`native.footprintAfter_${s.phase}MB`] = s.footprintMB;
  if (s.pssMB !== undefined) run.metrics[`native.pssAfter_${s.phase}MB`] = s.pssMB;
  if (s.graphicsMB !== undefined) run.metrics[`native.graphicsAfter_${s.phase}MB`] = s.graphicsMB;
  for (const k of ['uiFrames', 'uiJankPct', 'uiFrameP50', 'uiFrameP90', 'uiFrameP99', 'gpuP50']) {
    if (s[k] !== undefined) run.metrics[`native.${k}`] = s[k];
  }
}

// --------------------------------------------------------------- report --
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN;
};
const HIGHER_IS_BETTER = [/charsPerMs$/];
const NEUTRAL = [/^env\./, /\.pages$/, /\.hits$/, /^turn\.count$/, /^turn\.crossings$/, /^native\.uiFrames$/];

// ------------------------------------------------- noise filter --
// Each run records env.calibrationMs (a fixed JS workload). Runs where it is >50% slower
// than the fastest observed were made while the device was busy and are excluded.
const NOISE_FACTOR = Number(args.noise ?? 1.5);
const cals = Object.values(result.results).flatMap((v) => v.runs.map((r) => r.metrics['env.calibrationMs'])).filter(Number.isFinite);
const calFloor = cals.length ? Math.min(...cals) : NaN;
const excluded = {};
for (const [v, res] of Object.entries(result.results)) {
  const before = res.runs.length;
  if (Number.isFinite(calFloor)) {
    const clean = res.runs.filter((r) => !(r.metrics['env.calibrationMs'] > calFloor * NOISE_FACTOR));
    res.excludedRuns = res.runs.filter((r) => !clean.includes(r)).map((r) => r.iter);
    res.runs = clean.length ? clean : res.runs; // keep everything if nothing is clean
  }
  excluded[v] = `${res.runs.length}/${before}`;
}

const baseId = variants.includes('baseline') ? 'baseline' : variants[0];
const base = result.results[baseId];
const keys = [...new Set(Object.values(result.results).flatMap((v) => v.runs.flatMap((r) => Object.keys(r.metrics))))].sort();

function stat(variant, key) {
  const vals = result.results[variant].runs.map((r) => r.metrics[key]).filter((x) => typeof x === 'number' && Number.isFinite(x));
  if (!vals.length) return null;
  return { med: median(vals), spread: Math.max(...vals) - Math.min(...vals), n: vals.length };
}

const report = { excluded, calFloor, device: driver.id, platform: result.platform, osVersion: result.osVersion, dev: result.dev, config: result.config, baseline: baseId, metrics: {}, validity: {} };
for (const v of variants) {
  const fpA = base.fingerprint;
  const fpB = result.results[v].fingerprint;
  report.validity[v] = Object.keys(fpA).every((b) => fpA[b] === fpB[b]);
}
for (const key of keys) {
  const row = {};
  const b = stat(baseId, key);
  for (const v of variants) {
    const s = stat(v, key);
    if (!s) continue;
    let mark = '';
    let delta = null;
    if (b && v !== baseId && b.med !== 0) {
      delta = ((s.med - b.med) / Math.abs(b.med)) * 100;
      // ranges must not overlap, and ignore sub-0.5 absolute differences (timer noise)
      const separated = Math.abs(s.med - b.med) > Math.max(b.spread, s.spread, 0.5);
      if (separated && Math.abs(delta) > 5 && !NEUTRAL.some((r) => r.test(key))) {
        const better = HIGHER_IS_BETTER.some((r) => r.test(key)) ? delta > 0 : delta < 0;
        mark = better ? '✅' : '❌';
      }
    }
    row[v] = { ...s, delta, mark };
  }
  report.metrics[key] = row;
}

const fmt = (n) => (Math.abs(n) >= 100 ? n.toFixed(0) : Math.abs(n) >= 10 ? n.toFixed(1) : n.toFixed(2));
let md = `# Benchmark · ${label}\n\n`;
md += `- Platform: ${result.platform} ${result.osVersion} (device ${driver.id}) · JS dev mode: ${result.dev}\n`;
md += `- Variants: ${variants.join(', ')} · iterations: ${iterations} (+1 warm-up) · phases: ${phases}\n`;
md += `- Cells: median over iterations (Δ% vs ${baseId}); ✅/❌ = better/worse by >5%, non-overlapping ranges and >0.5 absolute\n`;
md += `- Noise filter: runs with control workload >${Math.round((NOISE_FACTOR - 1) * 100)}% above the fastest (${calFloor.toFixed(1)} ms) excluded · clean runs used: ${variants.map((v) => `${v} ${excluded[v]}`).join(' · ')}\n`;
md += `- Layout validity (page/CFI fingerprints equal baseline): ${variants.map((v) => `${v} ${report.validity[v] ? 'valid' : '**INVALID**'}`).join(' · ')}\n\n`;
md += `| metric | ${variants.join(' | ')} |\n|---|${variants.map(() => '---:').join('|')}|\n`;
for (const key of keys) {
  const row = report.metrics[key];
  md += `| ${key} | ${variants
    .map((v) => {
      const c = row[v];
      if (!c) return '';
      return v === baseId || c.delta === null ? fmt(c.med) : `${fmt(c.med)} (${c.delta >= 0 ? '+' : ''}${c.delta.toFixed(0)}%) ${c.mark}`;
    })
    .join(' | ')} |\n`;
}

const outDir = join(root, 'bench-results');
mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
const base_ = join(outDir, `${stamp}-${platform}-${label}`);
writeFileSync(`${base_}.json`, JSON.stringify({ report, raw: result, samples }, null, 2));
writeFileSync(`${base_}.md`, md);
console.log(`\n${md}\nwrote ${base_}.md`);
