# Benchmark · android-scroll

- Platform: android 34 (device emulator-5554) · JS dev mode: false
- Variants: baseline · iterations: 2 (+1 warm-up) · phases: reader,scroll
- Cells: median over iterations (Δ% vs baseline); ✅/❌ = better/worse by >5%, non-overlapping ranges and >0.5 absolute
- Noise filter: runs with control workload >50% above the fastest (26.5 ms) excluded · clean runs used: baseline 2/2
- Layout validity (page/CFI fingerprints equal baseline): baseline valid

| metric | baseline |
|---|---:|
| env.calibrationMs | 26.5 |
| frame.max | 39.6 |
| frame.over16pct | 19.1 |
| frame.over33pct | 0.07 |
| frame.p50 | 16.6 |
| frame.p95 | 18.9 |
| mode.roundTrips | 8.00 |
| mode.switchDriftCount | 0.00 |
| mode.switchMsMax | 6017 |
| mode.switchMsP50 | 17.4 |
| native.gpuP50 | 15.0 |
| native.graphicsAfter_readerMB | 0.00 |
| native.pssAfter_readerMB | 209 |
| native.uiFrameP50 | 16.0 |
| native.uiFrameP90 | 17.0 |
| native.uiFrameP99 | 19.0 |
| native.uiFrames | 1271 |
| native.uiJankPct | 10.9 |
| nav.cfiRestoreMs | 23.4 |
| nav.tocColdMs | 41.4 |
| nav.tocWarmMs | 3.62 |
| reader.firstPageMs | 40.1 |
| reader.gcCount | 17.5 |
| reader.gcMs | 14.5 |
| reader.heapMB | 18.0 |
| relayout.back18Ms | 20.9 |
| relayout.to14Ms | 23.0 |
| relayout.to18Ms | 24.1 |
| relayout.to24Ms | 23.4 |
| scroll.chaptersCrossed | 1.00 |
| scroll.frameMax | 23.6 |
| scroll.frameP95 | 19.2 |
| scroll.over16pct | 21.0 |
| scroll.over33pct | 0.00 |
| scroll.tileP50 | 0.16 |
| scroll.tileP95 | 0.71 |
| scroll.tilesRecorded | 18.0 |
| turn.commitP50 | 1.70 |
| turn.commitP95 | 2.66 |
| turn.count | 50.0 |
| turn.crossingLatencyMax | 14.6 |
| turn.crossingMisses | 0.00 |
| turn.crossings | 2.00 |
| turn.latencyMax | 26.9 |
| turn.latencyP50 | 14.5 |
| turn.latencyP95 | 17.9 |
| turn.recordedPerTurn | 0.82 |
