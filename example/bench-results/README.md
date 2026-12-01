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

## Not covered
- These are simulator and emulator numbers. Relative differences between variants are meaningful, but absolute values on a phone will differ.
