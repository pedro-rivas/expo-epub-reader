# Benchmark · sliced

- Platform: android 34 (device emulator-5554) · JS dev mode: false
- Variants: baseline, sliced · iterations: 6 (+1 warm-up) · phases: pipeline,reader,load,scroll
- Cells: median over iterations (Δ% vs baseline); ✅/❌ = better/worse by >5%, non-overlapping ranges and >0.5 absolute
- Noise filter: runs with control workload >50% above the fastest (22.4 ms) excluded · clean runs used: baseline 6/6 · sliced 6/6
- Layout validity (page/CFI fingerprints equal baseline): baseline valid · sliced valid

| metric | baseline | sliced |
|---|---:|---:|
| alice.pipeline.chapterMax | 19.0 | 41.1 (+116%) ❌ |
| alice.pipeline.chapterP50 | 15.2 | 15.8 (+4%)  |
| alice.pipeline.chapterP95 | 18.2 | 36.1 (+98%) ❌ |
| alice.pipeline.charsPerMs | 2259 | 2114 (-6%)  |
| alice.pipeline.gcCount | 19.0 | 18.0 (-5%)  |
| alice.pipeline.gcMs | 11.7 | 11.0 (-7%)  |
| alice.pipeline.heapPeakMB | 34.0 | 32.0 (-6%)  |
| alice.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  |
| alice.pipeline.liveParagraphsPeak | 277 | 277 (+0%)  |
| alice.pipeline.pageDrawP50 | 0.03 | 0.03 (+5%)  |
| alice.pipeline.pageDrawP95 | 0.05 | 0.05 (+10%)  |
| alice.pipeline.pages | 249 | 249 (+0%)  |
| alice.pipeline.total | 216 | 300 (+39%)  |
| alice.stage.blocks | 49.1 | 50.4 (+3%)  |
| alice.stage.images | 4.84 | 5.23 (+8%)  |
| alice.stage.paginate | 0.71 | 0.84 (+18%)  |
| alice.stage.parse | 44.3 | 45.9 (+4%)  |
| alice.stage.picture | 7.02 | 7.59 (+8%)  |
| alice.stage.read | 18.5 | 18.6 (+1%)  |
| alice.stage.typeset | 73.0 | 78.0 (+7%)  |
| crime.pipeline.chapterMax | 36.7 | 58.8 (+60%) ❌ |
| crime.pipeline.chapterP50 | 21.1 | 39.2 (+86%) ❌ |
| crime.pipeline.chapterP95 | 33.1 | 57.2 (+73%) ❌ |
| crime.pipeline.charsPerMs | 3091 | 2832 (-8%)  |
| crime.pipeline.gcCount | 92.0 | 93.0 (+1%)  |
| crime.pipeline.gcMs | 37.4 | 41.9 (+12%)  |
| crime.pipeline.heapPeakMB | 30.0 | 30.0 (+0%)  |
| crime.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  |
| crime.pipeline.liveParagraphsPeak | 483 | 483 (+0%)  |
| crime.pipeline.pageDrawP50 | 0.03 | 0.03 (+18%)  |
| crime.pipeline.pageDrawP95 | 0.05 | 0.06 (+17%)  |
| crime.pipeline.pages | 1313 | 1313 (+0%)  |
| crime.pipeline.total | 951 | 1681 (+77%) ❌ |
| crime.stage.blocks | 267 | 277 (+4%)  |
| crime.stage.images | 0.71 | 0.79 (+12%)  |
| crime.stage.paginate | 2.76 | 3.59 (+30%)  |
| crime.stage.parse | 112 | 120 (+7%)  |
| crime.stage.picture | 38.1 | 42.7 (+12%)  |
| crime.stage.read | 95.1 | 101 (+7%)  |
| crime.stage.typeset | 371 | 404 (+9%)  |
| env.calibrationMs | 22.9 | 23.6 (+3%)  |
| frame.max | 30.3 | 24.7 (-18%)  |
| frame.over16pct | 19.9 | 19.2 (-3%)  |
| frame.over33pct | 0.00 | 0.00 |
| frame.p50 | 16.6 | 16.7 (+0%)  |
| frame.p95 | 19.3 | 19.2 (-1%)  |
| jank.blockedMs | 129 | 157 (+21%)  |
| jank.longTaskMax | 22.2 | 22.1 (-0%)  |
| jank.over50 | 0.00 | 0.00 |
| load.frameOver33pct | 27.5 | 4.54 (-83%) ✅ |
| load.frameP95 | 42.9 | 33.6 (-22%) ✅ |
| load.layouts | 487 | 310 (-36%) ✅ |
| load.longTaskMax | 41.6 | 32.1 (-23%) ✅ |
| load.longTaskP99 | 37.3 | 29.5 (-21%) ✅ |
| load.turnMax | 40.7 | 32.5 (-20%)  |
| load.turnP50 | 22.2 | 18.3 (-18%)  |
| load.turnP95 | 36.7 | 30.8 (-16%)  |
| mode.roundTrips | 8.00 | 8.00 (+0%)  |
| mode.switchDriftCount | 0.00 | 0.00 |
| mode.switchMsMax | 48.3 | 60.0 (+24%)  |
| mode.switchMsP50 | 13.4 | 11.6 (-14%)  |
| native.gpuP50 | 16.0 | 15.5 (-3%)  |
| native.graphicsAfter_pipelineMB | 0.00 | 0.00 |
| native.graphicsAfter_readerMB | 0.00 | 0.00 |
| native.pssAfter_pipelineMB | 301 | 294 (-3%)  |
| native.pssAfter_readerMB | 274 | 280 (+3%)  |
| native.uiFrameP50 | 16.0 | 16.0 (+0%)  |
| native.uiFrameP90 | 17.0 | 17.0 (+0%)  |
| native.uiFrameP99 | 19.0 | 19.0 (+0%)  |
| native.uiFrames | 1738 | 1738 (+0%)  |
| native.uiJankPct | 11.4 | 11.1 (-2%)  |
| nav.cfiRestoreMs | 22.0 | 35.9 (+63%)  |
| nav.tocColdMs | 34.0 | 21.3 (-38%)  |
| nav.tocWarmMs | 4.68 | 3.31 (-29%)  |
| reader.firstPageMs | 45.9 | 39.9 (-13%)  |
| reader.gcCount | 936 | 603 (-36%) ✅ |
| reader.gcMs | 423 | 298 (-30%) ✅ |
| reader.heapMB | 32.0 | 36.0 (+13%)  |
| relayout.back18Ms | 20.0 | 21.5 (+8%)  |
| relayout.to14Ms | 22.9 | 28.3 (+23%)  |
| relayout.to18Ms | 20.8 | 34.5 (+66%)  |
| relayout.to24Ms | 21.1 | 37.5 (+78%)  |
| scroll.chaptersCrossed | 1.00 | 1.00 (+0%)  |
| scroll.frameMax | 26.1 | 24.4 (-7%)  |
| scroll.frameP95 | 19.3 | 19.5 (+1%)  |
| scroll.over16pct | 18.8 | 22.0 (+17%)  |
| scroll.over33pct | 0.00 | 0.00 |
| scroll.tileP50 | 0.14 | 0.13 (-3%)  |
| scroll.tileP95 | 0.36 | 0.34 (-5%)  |
| scroll.tilesRecorded | 18.0 | 18.0 (+0%)  |
| turn.commitP50 | 1.54 | 1.43 (-7%)  |
| turn.commitP95 | 2.55 | 2.93 (+15%)  |
| turn.count | 50.0 | 50.0 (+0%)  |
| turn.crossingLatencyMax | 15.6 | 17.0 (+9%)  |
| turn.crossingMisses | 0.00 | 0.00 |
| turn.crossings | 2.00 | 2.00 (+0%)  |
| turn.latencyMax | 19.9 | 21.2 (+6%)  |
| turn.latencyP50 | 15.1 | 14.8 (-2%)  |
| turn.latencyP95 | 17.7 | 17.8 (+1%)  |
| turn.recordedPerTurn | 0.82 | 0.82 (+0%)  |
| wuthering.pipeline.chapterMax | 31.8 | 55.0 (+73%) ❌ |
| wuthering.pipeline.chapterP50 | 14.4 | 14.9 (+4%)  |
| wuthering.pipeline.chapterP95 | 27.6 | 51.9 (+88%) ❌ |
| wuthering.pipeline.charsPerMs | 3144 | 2956 (-6%)  |
| wuthering.pipeline.gcCount | 52.0 | 52.0 (+0%)  |
| wuthering.pipeline.gcMs | 23.3 | 22.9 (-2%)  |
| wuthering.pipeline.heapPeakMB | 34.0 | 32.0 (-6%)  |
| wuthering.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  |
| wuthering.pipeline.liveParagraphsPeak | 304 | 304 (+0%)  |
| wuthering.pipeline.pageDrawP50 | 0.03 | 0.03 (+10%)  |
| wuthering.pipeline.pageDrawP95 | 0.04 | 0.05 (+11%)  |
| wuthering.pipeline.pages | 750 | 750 (+0%)  |
| wuthering.pipeline.total | 532 | 830 (+56%) ❌ |
| wuthering.stage.blocks | 141 | 148 (+5%)  |
| wuthering.stage.images | 0.44 | 0.43 (-1%)  |
| wuthering.stage.paginate | 1.71 | 2.09 (+23%)  |
| wuthering.stage.parse | 64.1 | 68.7 (+7%)  |
| wuthering.stage.picture | 21.6 | 23.3 (+8%)  |
| wuthering.stage.read | 59.2 | 62.3 (+5%)  |
| wuthering.stage.typeset | 210 | 223 (+6%)  |
