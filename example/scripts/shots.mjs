#!/usr/bin/env node
/**
 * Captures the fixed page set from bench/ShotsScreen.tsx for one variant.
 *
 *   node scripts/shots.mjs --variant baseline --out /tmp/shots/base [--platform ios|android] [--device id]
 *   python3 scripts/pixeldiff.py /tmp/shots/base /tmp/shots/sliced
 *
 * The app logs `[perf] {"tag":"shot","name":…}` when a page is ready and holds it for
 * ~1.6 s; this script takes a screenshot for each marker and exits on `shotsDone`.
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const BUNDLE = 'dev.expoepubreader.example';
const PROCESS = 'EPUBReaderExample';
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true']);
    return acc;
  }, []),
);
const platform = args.platform ?? 'ios';
const variant = args.variant ?? 'baseline';
const out = args.out ?? `shots-${platform}-${variant}`;
mkdirSync(out, { recursive: true });
const url = `epubbench://shots?variant=${encodeURIComponent(variant)}`;
const sh = (cmd, a, opts = {}) => execFileSync(cmd, a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let launch, logStream, openUrl, capture;
if (platform === 'android') {
  const adb = join(process.env.ANDROID_HOME ?? join(homedir(), 'Library/Android/sdk'), 'platform-tools/adb');
  const serial = args.device ?? 'emulator-5554';
  const run = (...a) => sh(adb, ['-s', serial, ...a]);
  launch = () => {
    run('shell', 'am', 'force-stop', BUNDLE);
    run('logcat', '-c');
    run('shell', 'monkey', '-p', BUNDLE, '-c', 'android.intent.category.LAUNCHER', '1');
  };
  logStream = () => spawn(adb, ['-s', serial, 'logcat', '-v', 'raw', 'ReactNativeJS:I', '*:S']);
  openUrl = () => run('shell', `am start -W -a android.intent.action.VIEW -d '${url}' ${BUNDLE}`);
  capture = (file) => writeFileSync(file, execFileSync(adb, ['-s', serial, 'exec-out', 'screencap', '-p'], { maxBuffer: 64 * 1024 * 1024 }));
} else {
  const udid = args.device ?? 'booted';
  launch = () => {
    try {
      sh('xcrun', ['simctl', 'terminate', udid, BUNDLE]);
    } catch {
      // not running
    }
    sh('xcrun', ['simctl', 'launch', udid, BUNDLE]);
  };
  logStream = () =>
    spawn('xcrun', [
      'simctl', 'spawn', udid, 'log', 'stream', '--style', 'compact', '--level', 'info',
      '--predicate', `process == "${PROCESS}" AND eventMessage CONTAINS "[perf]"`,
    ]);
  openUrl = () => sh('xcrun', ['simctl', 'openurl', udid, url]);
  capture = (file) => sh('xcrun', ['simctl', 'io', udid, 'screenshot', file]);
}

launch();
await sleep(platform === 'android' ? 8000 : 5000);
const stream = logStream();
let buf = '';
let done = false;
let failed = null;
const pending = [];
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
    if (ev.tag === 'shot') pending.push(ev.name);
    else if (ev.tag === 'shotsDone') done = true;
    else if (ev.tag === 'error') failed = ev.message;
  }
});
await sleep(1500);
openUrl();

const deadline = Date.now() + 180_000;
const taken = [];
while (Date.now() < deadline && !failed) {
  const name = pending.shift();
  if (name) {
    await sleep(250);
    capture(join(out, `${name}.png`));
    taken.push(name);
    console.log(`  shot ${name}`);
  } else if (done) break;
  else await sleep(100);
}
stream.kill();
if (failed) {
  console.error(`app error: ${failed}`);
  process.exit(1);
}
if (!done) {
  console.error('timed out waiting for shots');
  process.exit(1);
}
console.log(`${taken.length} shots → ${out}`);
