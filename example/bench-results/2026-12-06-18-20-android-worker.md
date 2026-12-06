# Benchmark · worker

- Platform: android 34 (device emulator-5554) · JS dev mode: false
- Variants: baseline, worker · iterations: 6 (+1 warm-up) · phases: pipeline,reader,load,scroll
- Cells: median over iterations (Δ% vs baseline); ✅/❌ = better/worse by >5%, non-overlapping ranges and >0.5 absolute
- Noise filter: runs with control workload >50% above the fastest (22.4 ms) excluded · clean runs used: baseline 6/6 · worker 6/6
- Layout validity (page/CFI fingerprints equal baseline): baseline valid · worker valid

| metric | baseline | worker |
|---|---:|---:|
| alice.pipeline.chapterMax | 21.6 | 23.8 (+10%)  |
| alice.pipeline.chapterP50 | 16.5 | 19.1 (+15%) ❌ |
| alice.pipeline.chapterP95 | 20.5 | 22.4 (+10%)  |
| alice.pipeline.charsPerMs | 2055 | 2031 (-1%)  |
| alice.pipeline.gcCount | 18.5 | 10.0 (-46%) ✅ |
| alice.pipeline.gcMs | 10.8 | 6.28 (-42%) ✅ |
| alice.pipeline.heapPeakMB | 32.0 | 34.0 (+6%)  |
| alice.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  |
| alice.pipeline.liveParagraphsPeak | 277 | 277 (+0%)  |
| alice.pipeline.pageDrawP50 | 0.03 | 0.03 (-3%)  |
| alice.pipeline.pageDrawP95 | 0.05 | 0.05 (-8%)  |
| alice.pipeline.pages | 249 | 249 (+0%)  |
| alice.pipeline.total | 234 | 270 (+15%) ❌ |
| alice.stage.blocks | 55.3 | 8.20 (-85%) ✅ |
| alice.stage.images | 4.90 | 6.29 (+28%)  |
| alice.stage.paginate | 0.76 | 0.72 (-5%)  |
| alice.stage.parse | 46.5 |  |
| alice.stage.picture | 7.56 | 6.88 (-9%)  |
| alice.stage.read | 24.9 | 26.0 (+4%)  |
| alice.stage.typeset | 80.3 | 81.2 (+1%)  |
| crime.pipeline.chapterMax | 38.1 | 44.0 (+15%) ❌ |
| crime.pipeline.chapterP50 | 23.1 | 26.0 (+12%) ❌ |
| crime.pipeline.chapterP95 | 35.7 | 40.4 (+13%) ❌ |
| crime.pipeline.charsPerMs | 2854 | 2799 (-2%)  |
| crime.pipeline.gcCount | 92.0 | 38.5 (-58%) ✅ |
| crime.pipeline.gcMs | 36.3 | 22.6 (-38%) ✅ |
| crime.pipeline.heapPeakMB | 32.0 | 32.0 (+0%)  |
| crime.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  |
| crime.pipeline.liveParagraphsPeak | 483 | 483 (+0%)  |
| crime.pipeline.pageDrawP50 | 0.03 | 0.03 (-0%)  |
| crime.pipeline.pageDrawP95 | 0.05 | 0.05 (-1%)  |
| crime.pipeline.pages | 1313 | 1313 (+0%)  |
| crime.pipeline.total | 1029 | 1151 (+12%) ❌ |
| crime.stage.blocks | 298 | 35.9 (-88%) ✅ |
| crime.stage.images | 0.77 | 0.71 (-9%)  |
| crime.stage.paginate | 3.06 | 3.03 (-1%)  |
| crime.stage.parse | 117 |  |
| crime.stage.picture | 38.7 | 39.4 (+2%)  |
| crime.stage.read | 128 | 136 (+6%) ❌ |
| crime.stage.typeset | 401 | 409 (+2%)  |
| env.calibrationMs | 23.2 | 23.2 (-0%)  |
| frame.max | 29.2 | 25.1 (-14%)  |
| frame.over16pct | 24.4 | 23.6 (-3%)  |
| frame.over33pct | 0.00 | 0.00 |
| frame.p50 | 16.6 | 16.6 (-0%)  |
| frame.p95 | 20.8 | 20.7 (-1%)  |
| jank.blockedMs | 1601 | 1432 (-11%)  |
| jank.longTaskMax | 24.8 | 25.3 (+2%)  |
| jank.over50 | 0.00 | 0.00 |
| load.frameOver33pct | 41.9 | 0.49 (-99%) ✅ |
| load.frameP95 | 46.1 | 26.8 (-42%) ✅ |
| load.layouts | 448 | 414 (-8%) ✅ |
| load.longTaskMax | 44.0 | 36.1 (-18%)  |
| load.longTaskP99 | 40.9 | 31.0 (-24%) ✅ |
| load.turnMax | 45.4 | 31.2 (-31%) ✅ |
| load.turnP50 | 19.7 | 14.6 (-26%)  |
| load.turnP95 | 39.5 | 24.0 (-39%) ✅ |
| mode.roundTrips | 8.00 | 8.00 (+0%)  |
| mode.switchDriftCount | 0.00 | 0.00 |
| mode.switchMsMax | 46.4 | 49.1 (+6%)  |
| mode.switchMsP50 | 11.3 | 10.2 (-10%)  |
| native.gpuP50 | 15.0 | 15.0 (+0%)  |
| native.graphicsAfter_pipelineMB | 0.00 | 0.00 |
| native.graphicsAfter_readerMB | 0.00 | 0.00 |
| native.pssAfter_pipelineMB | 306 | 310 (+2%)  |
| native.pssAfter_readerMB | 293 | 303 (+3%)  |
| native.uiFrameP50 | 16.5 | 16.5 (+0%)  |
| native.uiFrameP90 | 17.0 | 17.0 (+0%)  |
| native.uiFrameP99 | 21.0 | 21.0 (+0%)  |
| native.uiFrames | 1730 | 1729 (-0%)  |
| native.uiJankPct | 11.7 | 10.5 (-10%) ✅ |
| nav.cfiRestoreMs | 20.2 | 20.9 (+3%)  |
| nav.tocColdMs | 32.9 | 34.4 (+4%)  |
| nav.tocWarmMs | 3.11 | 2.88 (-7%)  |
| reader.firstPageMs | 40.4 | 45.9 (+14%)  |
| reader.gcCount | 870 | 307 (-65%) ✅ |
| reader.gcMs | 378 | 183 (-52%) ✅ |
| reader.heapMB | 36.0 | 32.0 (-11%)  |
| relayout.back18Ms | 20.1 | 19.5 (-3%)  |
| relayout.to14Ms | 19.9 | 20.5 (+3%)  |
| relayout.to18Ms | 19.5 | 18.9 (-3%)  |
| relayout.to24Ms | 21.0 | 20.2 (-4%)  |
| scroll.chaptersCrossed | 1.00 | 1.00 (+0%)  |
| scroll.frameMax | 24.4 | 24.1 (-1%)  |
| scroll.frameP95 | 20.6 | 20.4 (-1%)  |
| scroll.over16pct | 25.9 | 27.1 (+5%)  |
| scroll.over33pct | 0.00 | 0.00 |
| scroll.tileP50 | 0.15 | 0.14 (-5%)  |
| scroll.tileP95 | 0.36 | 0.39 (+8%)  |
| scroll.tilesRecorded | 18.0 | 18.0 (+0%)  |
| turn.commitP50 | 1.72 | 1.91 (+11%)  |
| turn.commitP95 | 2.68 | 2.78 (+3%)  |
| turn.count | 50.0 | 50.0 (+0%)  |
| turn.crossingLatencyMax | 16.1 | 15.4 (-4%)  |
| turn.crossingMisses | 0.00 | 0.00 |
| turn.crossings | 2.00 | 2.00 (+0%)  |
| turn.latencyMax | 22.4 | 19.9 (-11%)  |
| turn.latencyP50 | 14.6 | 15.0 (+3%)  |
| turn.latencyP95 | 18.2 | 17.5 (-4%)  |
| turn.recordedPerTurn | 0.82 | 0.82 (+0%)  |
| wuthering.pipeline.chapterMax | 33.9 | 37.3 (+10%) ❌ |
| wuthering.pipeline.chapterP50 | 15.4 | 17.2 (+12%) ❌ |
| wuthering.pipeline.chapterP95 | 30.0 | 32.7 (+9%)  |
| wuthering.pipeline.charsPerMs | 2899 | 2928 (+1%)  |
| wuthering.pipeline.gcCount | 51.0 | 19.0 (-63%) ✅ |
| wuthering.pipeline.gcMs | 21.8 | 10.9 (-50%) ✅ |
| wuthering.pipeline.heapPeakMB | 32.0 | 34.0 (+6%)  |
| wuthering.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  |
| wuthering.pipeline.liveParagraphsPeak | 304 | 304 (+0%)  |
| wuthering.pipeline.pageDrawP50 | 0.03 | 0.03 (-0%)  |
| wuthering.pipeline.pageDrawP95 | 0.05 | 0.04 (-4%)  |
| wuthering.pipeline.pages | 750 | 750 (+0%)  |
| wuthering.pipeline.total | 577 | 635 (+10%) ❌ |
| wuthering.stage.blocks | 154 | 19.6 (-87%) ✅ |
| wuthering.stage.images | 0.42 | 0.46 (+9%)  |
| wuthering.stage.paginate | 1.71 | 1.74 (+1%)  |
| wuthering.stage.parse | 66.0 |  |
| wuthering.stage.picture | 21.5 | 21.7 (+1%)  |
| wuthering.stage.read | 79.7 | 83.3 (+4%)  |
| wuthering.stage.typeset | 228 | 225 (-1%)  |
