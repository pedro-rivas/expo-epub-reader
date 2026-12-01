# Benchmark · android-scroll

- Platform: android 34 (device emulator-5554) · JS dev mode: false
- Variants: baseline · iterations: 2 (+1 warm-up) · phases: reader,scroll
- Cells: median over iterations (Δ% vs baseline); ✅/❌ = better/worse by >5%, non-overlapping ranges and >0.5 absolute
- Noise filter: runs with control workload >50% above the fastest (28.4 ms) excluded · clean runs used: baseline 2/2
- Layout validity (page/CFI fingerprints equal baseline): baseline valid

| metric | baseline |
|---|---:|
| env.calibrationMs | 28.5 |
| frame.max | 32.8 |
| frame.over16pct | 18.4 |
| frame.over33pct | 0.04 |
| frame.p50 | 16.6 |
| frame.p95 | 19.0 |
| mode.roundTrips | 8.00 |
| mode.switchDriftCount | 0.00 |
| mode.switchMsMax | 42.8 |
| mode.switchMsP50 | 11.0 |
| native.gpuP50 | 16.0 |
| native.graphicsAfter_readerMB | 0.00 |
| native.pssAfter_readerMB | 204 |
| native.uiFrameP50 | 16.0 |
| native.uiFrameP90 | 17.0 |
| native.uiFrameP99 | 19.0 |
| native.uiFrames | 1264 |
| native.uiJankPct | 11.7 |
| nav.cfiRestoreMs | 19.1 |
| nav.tocColdMs | 34.9 |
| nav.tocWarmMs | 2.32 |
| reader.firstPageMs | 40.0 |
| reader.gcCount | 17.5 |
| reader.gcMs | 11.4 |
| reader.heapMB | 18.0 |
| relayout.back18Ms | 16.3 |
| relayout.to14Ms | 15.4 |
| relayout.to18Ms | 14.2 |
| relayout.to24Ms | 15.1 |
| scroll.chaptersCrossed | 1.00 |
| scroll.frameMax | 23.4 |
| scroll.frameP95 | 18.9 |
| scroll.over16pct | 14.8 |
| scroll.over33pct | 0.00 |
| scroll.tileP50 | 0.11 |
| scroll.tileP95 | 0.30 |
| scroll.tilesRecorded | 18.0 |
| turn.commitP50 | 1.41 |
| turn.commitP95 | 2.56 |
| turn.count | 50.0 |
| turn.crossingLatencyMax | 15.6 |
| turn.crossingMisses | 0.00 |
| turn.crossings | 2.00 |
| turn.latencyMax | 23.6 |
| turn.latencyP50 | 15.1 |
| turn.latencyP95 | 17.8 |
| turn.recordedPerTurn | 0.82 |
