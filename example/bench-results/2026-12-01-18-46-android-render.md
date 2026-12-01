# Benchmark · render

- Platform: android 34 (device emulator-5554) · JS dev mode: false
- Variants: legacy, legacy+pageImage, legacy+prerecord2, legacy+cacheSmall, legacy+cacheLarge, legacy+prefetchNearEnd · iterations: 3 (+1 warm-up) · phases: reader
- Cells: median over iterations (Δ% vs legacy); ✅/❌ = better/worse by >5%, non-overlapping ranges and >0.5 absolute
- Noise filter: runs with control workload >50% above the fastest (22.5 ms) excluded · clean runs used: legacy 3/3 · legacy+pageImage 3/3 · legacy+prerecord2 2/3 · legacy+cacheSmall 3/3 · legacy+cacheLarge 3/3 · legacy+prefetchNearEnd 3/3
- Layout validity (page/CFI fingerprints equal baseline): legacy valid · legacy+pageImage valid · legacy+prerecord2 valid · legacy+cacheSmall valid · legacy+cacheLarge valid · legacy+prefetchNearEnd valid

| metric | legacy | legacy+pageImage | legacy+prerecord2 | legacy+cacheSmall | legacy+cacheLarge | legacy+prefetchNearEnd |
|---|---:|---:|---:|---:|---:|---:|
| env.calibrationMs | 23.2 | 23.6 (+2%)  | 23.3 (+1%)  | 22.6 (-2%)  | 23.7 (+2%)  | 23.7 (+2%)  |
| frame.max | 31.1 | 38.7 (+24%) ❌ | 31.4 (+1%)  | 27.7 (-11%)  | 28.2 (-9%)  | 37.2 (+19%)  |
| frame.over16pct | 18.5 | 18.0 (-3%)  | 17.0 (-8%) ✅ | 17.6 (-5%)  | 17.5 (-5%)  | 17.7 (-4%)  |
| frame.over33pct | 0.00 | 0.07 | 0.00 | 0.00 | 0.00 | 0.07 |
| frame.p50 | 16.6 | 16.6 (-0%)  | 16.7 (+0%)  | 16.6 (+0%)  | 16.6 (+0%)  | 16.6 (+0%)  |
| frame.p95 | 19.0 | 19.1 (+0%)  | 18.9 (-1%)  | 19.2 (+1%)  | 19.2 (+1%)  | 19.2 (+1%)  |
| native.gpuP50 | 16.0 | 16.0 (+0%)  | 15.5 (-3%)  | 16.0 (+0%)  | 16.0 (+0%)  | 15.0 (-6%)  |
| native.graphicsAfter_readerMB | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| native.pssAfter_readerMB | 188 | 167 (-11%)  | 184 (-2%)  | 177 (-6%)  | 181 (-4%)  | 181 (-4%)  |
| native.uiFrameP50 | 16.0 | 16.0 (+0%)  | 16.5 (+3%)  | 16.0 (+0%)  | 16.0 (+0%)  | 16.0 (+0%)  |
| native.uiFrameP90 | 17.0 | 17.0 (+0%)  | 17.0 (+0%)  | 17.0 (+0%)  | 17.0 (+0%)  | 17.0 (+0%)  |
| native.uiFrameP99 | 19.0 | 19.0 (+0%)  | 19.0 (+0%)  | 19.0 (+0%)  | 19.0 (+0%)  | 19.0 (+0%)  |
| native.uiFrames | 881 | 890 (+1%)  | 879 (-0%)  | 878 (-0%)  | 883 (+0%)  | 871 (-1%)  |
| native.uiJankPct | 11.3 | 9.44 (-17%)  | 10.4 (-8%)  | 10.3 (-10%)  | 10.2 (-10%)  | 10.6 (-7%)  |
| nav.cfiRestoreMs | 20.0 | 40.3 (+102%)  | 21.5 (+7%)  | 21.9 (+10%)  | 19.7 (-1%)  | 19.1 (-4%)  |
| nav.tocColdMs | 36.0 | 41.6 (+16%)  | 38.9 (+8%)  | 41.6 (+16%)  | 39.1 (+9%)  | 30.0 (-16%)  |
| nav.tocWarmMs | 1.26 | 2.42 (+91%)  | 1.67 (+32%)  | 1.11 (-12%)  | 2.69 (+113%)  | 1.55 (+23%)  |
| reader.firstPageMs | 34.4 | 37.3 (+8%)  | 34.0 (-1%)  | 38.9 (+13%)  | 39.4 (+15%)  | 42.4 (+23%)  |
| reader.gcCount | 15.0 | 145 (+867%) ❌ | 15.0 (+0%)  | 15.0 (+0%)  | 15.0 (+0%)  | 11.0 (-27%) ✅ |
| reader.gcMs | 9.37 | 69.0 (+637%) ❌ | 8.28 (-12%)  | 9.23 (-1%)  | 9.51 (+2%)  | 7.55 (-19%)  |
| reader.heapMB | 36.0 | 16.0 (-56%)  | 28.0 (-22%)  | 24.0 (-33%)  | 24.0 (-33%)  | 28.0 (-22%)  |
| relayout.back18Ms | 29.1 | 47.8 (+65%)  | 21.5 (-26%)  | 28.9 (-1%)  | 28.5 (-2%)  | 19.8 (-32%) ✅ |
| relayout.to14Ms | 20.3 | 44.5 (+119%) ❌ | 20.6 (+2%)  | 23.2 (+14%)  | 23.3 (+15%)  | 21.2 (+5%)  |
| relayout.to18Ms | 22.9 | 47.6 (+107%)  | 23.3 (+2%)  | 24.0 (+5%)  | 19.8 (-14%)  | 18.2 (-21%)  |
| relayout.to24Ms | 22.8 | 50.2 (+120%)  | 17.1 (-25%)  | 30.7 (+34%)  | 25.1 (+10%)  | 19.7 (-14%)  |
| turn.commitP50 | 1.74 | 6.13 (+251%) ❌ | 1.08 (-38%)  | 1.35 (-23%)  | 1.68 (-4%)  | 1.66 (-5%)  |
| turn.commitP95 | 2.72 | 9.38 (+245%) ❌ | 2.05 (-25%)  | 2.20 (-19%)  | 2.38 (-13%)  | 2.68 (-1%)  |
| turn.count | 50.0 | 50.0 (+0%)  | 50.0 (+0%)  | 50.0 (+0%)  | 50.0 (+0%)  | 50.0 (+0%)  |
| turn.crossingLatencyMax | 20.9 | 28.1 (+35%)  | 20.1 (-4%)  | 20.5 (-2%)  | 19.2 (-8%)  | 13.2 (-37%) ✅ |
| turn.crossingMisses | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| turn.crossings | 2.00 | 2.00 (+0%)  | 2.00 (+0%)  | 2.00 (+0%)  | 2.00 (+0%)  | 2.00 (+0%)  |
| turn.latencyMax | 20.9 | 28.1 (+35%)  | 20.1 (-4%)  | 20.5 (-2%)  | 19.2 (-8%)  | 22.6 (+8%)  |
| turn.latencyP50 | 14.8 | 18.6 (+25%) ❌ | 14.8 (-0%)  | 13.7 (-8%)  | 14.3 (-3%)  | 15.2 (+2%)  |
| turn.latencyP95 | 17.2 | 23.5 (+36%) ❌ | 17.3 (+0%)  | 17.4 (+1%)  | 17.2 (+0%)  | 18.0 (+4%)  |
| turn.recordedPerTurn | 0.82 | 1.64 (+100%) ❌ | 0.04 (-95%) ✅ | 0.94 (+15%)  | 0.80 (-2%)  | 0.82 (+0%)  |
