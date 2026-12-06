# expo-epub-reader · A/B performance experiments (iOS + Android)

## How it was measured
- **Build:** iOS **Release**, so the JS is precompiled Hermes bytecode with no Metro or dev checks.
- **Device:** iPhone 18 Pro simulator on an Apple M4 Pro Mac, iOS 27.2.
- **Runner:** an in-app runner in `example/bench/`, started by `scripts/bench.mjs` through an `epubbench://run?...` deep link.
  - Iteration 0 is a warm-up and is discarded, followed by **3 measured iterations**.
  - Variant order rotates every iteration (A B C, B C A, C A B, …), so every variant runs in every position.
  - A fixed control workload (best of 3 rounds of hashing) runs at the start and end of each run and is stored as `env.calibrationMs`. The host script drops runs whose control time is over 1.5× the fastest, which catches throttled or noisy runs.
  - Cells show the median. A result counts as ✅ better or ❌ worse only if the change is over 5%, the ranges don't overlap, and the absolute difference is over 0.5.
- **Correctness guard:** every variant must reproduce the baseline's page count and per-page CFI for every chapter of all three books. All variants below passed.
- **Phases:**
  - open: `Book.open` of 3 books
  - pipeline: lay out every chapter and draw every page; 2,221 pages and 1.97 M characters in total
  - reader: a real `<EpubReader>`:
    - 40 page turns forward and 10 back
    - a TOC jump to a chapter that isn't loaded (cold) and to one that is (warm)
    - a CFI restore
    - relayouts at 14 → 18 → 24 → 18 pt
  - search: full-text search over Crime and Punishment
- **Metrics:**
  - per-stage timings from `onMetric` (index, opf, nav, read, parse, blocks, images, typeset, paginate, picture, commit, firstPage, resolve)
  - JS frame intervals
  - Hermes GC count and time, and JS heap size
  - live Skia object counts
  - native memory footprint (`footprint`) sampled at each phase boundary by the host script

Raw reports for each run are next to this file (`*-compute.md`, `*-render.md`, `*-combined.md`, `*-final.md`, plus `.json` files with every sample).

## Compute experiments: `*-ios-compute.md`

| Variant | Hypothesis | Result | Decision |
|---|---|---|---|
| `builderReuse` | Reuse one `ParagraphBuilder` per alignment with `reset()` | typeset **−36 to −42%**, whole-book layout −16 to −18%, slowest chapter −15 to −23% | **Adopted** |
| `fontResolved` | Resolve the 5-name font list to the first installed family once | typeset **−16 to −23%**, whole-book layout −7 to −9% | **Adopted** (skipped when a custom `fontProvider` is given) |
| `styleCache` | Cache `SkTextStyle` per run style | no measurable change | Rejected |
| `archiveCentral` | Index the ZIP central directory once and inflate entries in place | reading entries −2 to −9%, not significant: decoding text, not unzipping, dominates `read` | Rejected |
| `parserSax` | htmlparser2 (SAX) instead of xmldom for chapters | parse **+26 to +34% slower** | Rejected |

## Rendering and interaction experiments: `*-ios-render.md`

| Variant | Hypothesis | Result | Decision |
|---|---|---|---|
| `prefetchNearEnd` | Lay out neighbouring chapters only within 3 pages of a chapter edge | JS frames over 16 ms **3.7% → 0.3%**, GCs −32%, chapter crossings still instant (0 misses) | **Adopted** |
| `pageImage` | Rasterize each page to an `SkImage` instead of replaying a picture | commit time ×3, GC count ×7.8, turn latency +19%; native memory −18% | Rejected |
| `prerecord2` | Record the next 2 pages ahead of time | no pictures recorded during a turn, but turn latency is unchanged (recording costs about 0.1 ms); memory +28% | Rejected |
| `cacheSmall` (3/6) / `cacheLarge` (5/24) | Cache sizes | no significant gains; the large cache uses more memory | Kept 3 layouts / 12 pictures |

## Winners combined vs. old defaults: `*-ios-combined.md`

| Metric | Old defaults | builderReuse + fontResolved + prefetchNearEnd |
|---|---:|---:|
| Typeset throughput (chars/ms, 3 books) | 1,481 / 2,584 / 2,149 | **2,769 / 3,687 / 3,513** (+43 to +87%) |
| Crime and Punishment, lay out all 45 chapters | 1,139 ms | **915 ms** (−20%) |
| Slowest chapter (p95, Crime) | 40.7 ms | **31.3 ms** (−23%) |
| First page | 36.1 ms | **29.9 ms** (−17%) |
| Relayout to 24 pt | 37.4 ms | **19.3 ms** (−48%) |
| Worst chapter-crossing turn | 24.5 ms | **16.2 ms** (−34%) |
| GCs while reading | 19 | **13** (−32%) |
| Turn latency p50 / p95 (beyond the 220 ms animation) | 16.2 / 33.1 ms | 16.1 / 32.5 ms |
| Native footprint after reading | 96 MB | 96 MB |

These three are now the library defaults (`DEFAULT_EXPERIMENTS` in `src/experiments.ts`). The old behaviour remains available as `LEGACY_EXPERIMENTS` and as the `legacy` benchmark variant.

## Final check after adopting the new defaults: `*-ios-final.md`
This run uses a fresh Release build and compares `legacy` (old defaults) with `baseline` (new defaults), 3 iterations each.

| Metric | Legacy | New defaults | Change |
|---|---:|---:|---:|
| Crime and Punishment, lay out all chapters | 1,039 ms | **780 ms** | −25% |
| Typesetting stage (Crime) | 488 ms | **275 ms** | −44% |
| Typeset throughput (Alice / Wuthering / Crime, chars/ms) | 1,716 / 2,719 / 2,346 | **3,103 / 4,247 / 4,168** | +56 to +81% |
| Slowest chapter (p95, Crime) | 38.0 ms | **26.8 ms** | −29% |
| Relayout to 14 / 24 pt | 31.4 / 39.7 ms | **23.0 / 32.3 ms** | −27% / −19% |
| GCs while reading | 19 | **14** | −26% |
| Turn latency p50 / p95 | 16.6 / 33.5 ms | 16.7 / 32.8 ms | no change |
| JS frames over 16 ms | 4.0% | 4.0% | no change |
| Native footprint after reading | 100 MB | 96 MB | within noise |

`prefetchNearEnd` cut JS frames over 16 ms from 3.7% to 0.3% in the render run, but that did not reproduce in this run (4.0% vs 4.0%). Its GC reduction did reproduce, and chapter crossings still needed no layout during the turn (0 misses). It stays the default because it does less work and nothing regressed. Treat it as a GC and work reduction, not a frame-rate fix.

## Re-running

```sh
cd example
npx expo run:ios --configuration Release          # once, or after JS changes
node scripts/bench.mjs --variants legacy,baseline --iterations 3 --label final
node scripts/bench.mjs --variants baseline,pageImage,prerecord2 --phases reader --label render
node scripts/bench.mjs --variants baseline --iterations 2 --phases reader,scroll --label scroll

# Android: headless emulator with host GPU and 4 GB, then a release APK
emulator -avd <avd> -no-window -gpu host -memory 4096 -no-snapshot-load &
# --rerun: the bundle task doesn't track ../src, so library changes would otherwise ship a stale JS bundle
(cd android && ./gradlew :app:createBundleReleaseJsAndAssets --rerun assembleRelease) && adb install -r android/app/build/outputs/apk/release/app-release.apk
node scripts/bench.mjs --platform android --variants legacy,baseline --iterations 6 --label final
```

```sh
# architecture experiments (extra phases: load = prefetch-like stress, busy = turns while JS is busy)
node scripts/bench.mjs --variants prevDefaults,baseline,reanimated --iterations 6 --phases open,pipeline,reader,load,busy,scroll --label arch
# pixel-diff guard: same 10 pages for two variants (run a cache variant twice: the first run warms the cache)
node scripts/shots.mjs --variant baseline --out /tmp/shots/a && node scripts/shots.mjs --variant sliced --out /tmp/shots/b
python3 scripts/pixeldiff.py /tmp/shots/a /tmp/shots/b
# off-thread parsing needs a worklets bundle-mode build (babel.config.js / metro.config.js read this env var)
EPUB_WORKLETS_BUNDLE_MODE=1 npx expo run:ios --configuration Release
node scripts/bench.mjs --variants baseline,worker --iterations 6 --phases pipeline,reader,load,scroll --label worker
```

Variants are defined in `example/bench/variants.ts`; combine them with `+`, for example `builderReuse+fontList`.

## Android emulator: `*-android-*.md`

### Setup
- **Build:** Android **Release** APK (arm64-v8a, Hermes bytecode), installed on an API 34 arm64 emulator on the same M4 Pro Mac.
- **Results:** results stream back through logcat in 2,500-character chunks, because a release APK can't be read with `run-as`.
- **Native metrics:** taken with `dumpsys meminfo` (PSS, Graphics) and `dumpsys gfxinfo` (UI-thread jank, frame percentiles).
- **Emulator settings that matter.** Earlier runs without these settings are in `invalid/` and should not be used.
  - `-gpu host`: the default was lavapipe, a software Vulkan renderer, which makes Skia numbers meaningless.
  - `-memory 4096`: with 2 GB the guest was swapping.
  - `-no-window`, i.e. headless. With a window, macOS App Nap throttles the qemu process when the window isn't frontmost (thread priority drops to 4), and runs became 4–6× slower partway through. `taskpolicy` didn't help; running headless did.

### Results
Six measured iterations per variant. All variants produced identical layouts.

| Variant | iOS | Android | Decision |
|---|---|---|---|
| `builderReuse` | typeset −36 to −42% | typeset **−3 to −8%**, Crime whole-book layout −1 to −5% | Kept: same direction, smaller gain. ParagraphBuilder creation is cheaper on Android. |
| `fontResolved` | typeset −16 to −23% | typeset −8%, Crime layout −6% (within noise) | Kept |
| `styleCache` | no change | no change | Rejected |
| `archiveCentral` | not significant | images stage −56% on Alice (small absolute), otherwise noise | Rejected |
| `parserSax` | parse +26 to +34% | parse **+17%** ❌ | Rejected |
| `pageImage` | commit ×3, GC ×7.8 | commit **+251%** ❌, GC **×9.7** ❌, turn latency **+25%** ❌ | Rejected |
| `prerecord2` | no gain | frames over 16 ms −8% (✅, small); turn latency unchanged | Rejected |
| `prefetchNearEnd` | GC −32% | GC **−27%** ✅ (15 → 11) | Kept |
| cache sizes | no gain | no gain | Kept 3 / 12 |

**Final check, `legacy` vs. new defaults (`*-android-final.md`):** all timings are within noise. Typesetting is −3%, first page is −5%, and turn latency is 15.2 vs 15.0 ms. GC count during reading is better: **15 → 11** ✅. PSS after the reader phase was 235 vs 177 MB. The PSS difference is not a ✅/❌ verdict, because the ranges overlap and PSS on the emulator includes the GPU driver's shared memory. It still deserves a look on a real phone.

**Conclusion:** both platforms agree on the direction of every decision. The CPU gains are much smaller on Android: the Skia paragraph API dominates there, not builder and font setup.

## Scroll mode and mode switching: `--phases reader,scroll`
The `scroll` phase switches the reader to `flow="scrolled"`, then:
- scrolls 20 screens forward across chapter boundaries, recording frame intervals and tile recording times
- toggles paged ↔ scrolled at three spots: mid-chapter, a chapter start, and just before a chapter end, starting from each mode
- checks that the reported CFI after every round trip equals the one before it (`mode.switchDriftCount` must be 0). After a programmatic scroll, the scrolled view reports the position the native scroll view actually reached, so a dropped scroll counts as drift.

Results: `*-ios-ios-scroll.md` and `*-android-android-scroll.md`, 2 iterations each.

| Metric | iOS | Android |
|---|---:|---:|
| Mode round trips / drift | 8 / **0** | 8 / **0** |
| Mode switch, p50 / max | 5.6 / 26.5 ms | 11.0 / 42.8 ms |
| Tile record, p50 / p95 | 0.13 / 0.23 ms | 0.11 / 0.30 ms |
| JS frames over 16 ms while scrolling | 0.2% | 14.8%* |
| JS frames over 33 ms while scrolling | 0% | 0% |

\* Android emulator frame intervals cluster just above 16.7 ms (p95 18.9 ms), as in the paged reader phase (about 22% over 16 ms there), so this reflects the emulator's vsync, not long frames.

## Architecture experiments (2026-12-06): `*-arch.md`, `*-sliced-v3.md`, `*-worker.md`

Four architectural changes were tried. Each sits behind an experiment flag, so every A/B compares variants within the same build. Android ran on a dedicated headless emulator (`epub-bench`, API 34, same 1080×2400 screen), because the previous one ran out of storage.

### New measurements
- **`load` phase:** 30 turns while a second engine lays out other chapters back to back, the same work prefetching does but as a stress test.
  - turn latency, frames, and the longest blocking JS task (`taskMonitor`: delay of a 10 ms timer)
- **`busy` phase:** turns while JS is kept about 60% busy.
  - Android uses real swipes sent by `bench.mjs` (`adb input swipe`); iOS uses programmatic turns.
  - UI-thread frames come from a Reanimated frame callback.
- **Pixel-diff guard:** `scripts/shots.mjs` renders a fixed set of 10 pages (paged and scrolled) for a variant, and `scripts/pixeldiff.py` compares two runs. Two baseline runs differ by 0.000%.
- **Correctness guards** for every variant:
  - layout fingerprints
  - 0 drift when switching modes
  - pixel diff 0.000% on both platforms
  - the `coverage` phase
  - `npx jest` and `npx jest --roots qa` (CFI-path equivalence and serialization round trips)

### Results
| Approach (flag) | Wins (iOS / Android) | Costs | Decision |
|---|---|---|---|
| **Time-sliced layout** (`layoutMode: 'sliced'`) | <ul><li>Cold TOC jump −25% / −30% ✅</li><li>GCs −33% / −33% ✅</li><li>Under load: frames over 33 ms −86% (Android) ✅; turns p50/p95 −26/−20% (Android)</li><li>Worst chapter crossing −49% (iOS)</li></ul> | <ul><li>Longest single task under the synthetic load +50% on iOS, while frames and turns on iOS improved</li><li>Total pages reported a moment later, as an estimate first</li></ul> | **Adopted (default)** |
| **Persistent content cache** (`contentCache: 'disk'`) | Second open: <ul><li>first page −35% / −23% ✅</li><li>cold TOC jump −50% / −42% ✅</li><li>blocks stage −63% / −69% ✅</li><li>whole-book layout −45% / −41% ✅</li><li>JS heap −20% / −16% ✅</li><li>GCs −56% / −44% ✅</li></ul> | <ul><li>Disk: about 1.6–2.2× the book's text (Crime and Punishment 2.2 MB) in the cache directory</li><li>One-time serialization after each first page (about 9 ms per book in Node)</li></ul> | **Adopted (default)** |
| **UI-thread page turns** (`pager: 'reanimated'`) | <ul><li>Turn latency p95 −47%, max −26% (iOS) ✅</li><li>UI-thread jank −37% (Android gfxinfo) ✅</li></ul> | <ul><li>Needs react-native-reanimated, -worklets and -gesture-handler (optional peers)</li><li>Android: first page +10% and JS frames +26% (not significant)</li></ul> | **Opt-in** |
| **Off-thread parsing** (`parseThread: 'worklet'`) | <ul><li>JS-thread parse + blocks −88% / −88%</li><li>GCs −68% / −65%</li><li>Under load (Android): frames over 33 ms −99%, turn p95 −39% ✅</li></ul> | <ul><li>First page +8% ❌ / +14%</li><li>Whole-book wall clock +15% / +12% ❌: each chapter round-trips through the worker and JSON</li><li>Needs worklets bundle mode in the app's Babel/Metro config</li></ul> | **Opt-in (experimental)** |

### Final check: previous vs. new defaults (`*-final-arch.md`, 6 iterations each)
"New defaults" means time-sliced layout plus the content cache. Reader numbers are for a book opened before (the warm-up iteration fills the cache).

| Metric | iOS: before → after | Android: before → after |
|---|---:|---:|
| First page | 32.4 → **17.2 ms (−47%)** | 43.1 → **28.5 ms (−34%)** |
| Cold TOC jump | 28.0 → **10.7 ms (−62%)** | 33.8 → **11.2 ms (−67%)** |
| Lay out all of Crime and Punishment | 913 → **506 ms (−45%)** | 1025 → **576 ms (−44%)** |
| GCs while reading | 1692 → **402 (−76%)** | 883 → **293 (−67%)** |
| JS heap | 44 → **38 MB** | 36 → **28 MB** |
| Frame p95 under prefetch load | 28.8 → **17.3 ms** | 45.5 → **19.7 ms** |
| Turn p95 under prefetch load | 37.8 → 32.5 ms | 41.7 → **23.3 ms** |
| Turn latency p50 / p95 | 15.4 / 31.7 → 15.2 / 31.7 ms | 15.5 / 18.1 → 15.6 / 17.3 ms |
| Native memory after reading | 139 → 132 MB | 250 → 263 MB (not significant) |

**Guards:**
- pages identical (fingerprints) and pixel diff 0.000% on both platforms, including with a warm cache
- mode switching 0 drift
- `coverage` with the new defaults: 0 issues on iOS 6,432 pages and Android 6,391 pages

### What made the difference (lessons)
- **Yielding in React Native:**
  - Chained `setTimeout(0)` slices don't yield: React Native runs all due timers in one batch.
  - The first sliced version only got slower (whole-book layout +77% on Android, CFI restore +63%).
  - It became a win once background slices yielded with `requestAnimationFrame`, and work someone is waiting for (a TOC jump, the visible page, an explicit `layout()`) ran straight through.
- **Precondition for the cache and the worker:** content had to stop referencing the DOM.
  - Text runs and images now carry CFI step paths computed during the walk.
  - A QA test checks, for every run in all three books, that path-built CFIs and lookups equal the DOM-built ones.
  - This also lets cached chapters resolve CFIs without parsing XHTML.
- **Off-thread parsing in bundle mode:** imports captured in a worklet stay remote functions on the JS runtime.
  - The worklet must `require` its modules inside its body.
  - Under babel-preset-expo the plugin's import forwarding doesn't apply, because import bindings aren't marked constant.

## Not covered
- These are simulator and emulator numbers. Relative differences between variants are meaningful, but absolute values on a phone will differ.
