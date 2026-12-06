# Benchmark · sliced-v3

- Platform: android 34 (device emulator-5554) · JS dev mode: false
- Variants: baseline, sliced · iterations: 6 (+1 warm-up) · phases: pipeline,reader,load,scroll
- Cells: median over iterations (Δ% vs baseline); ✅/❌ = better/worse by >5%, non-overlapping ranges and >0.5 absolute
- Noise filter: runs with control workload >50% above the fastest (22.8 ms) excluded · clean runs used: baseline 6/6 · sliced 6/6
- Layout validity (page/CFI fingerprints equal baseline): baseline valid · sliced valid

| metric | baseline | sliced |
|---|---:|---:|
| alice.pipeline.chapterMax | 19.1 | 20.6 (+8%)  |
| alice.pipeline.chapterP50 | 16.3 | 15.9 (-2%)  |
| alice.pipeline.chapterP95 | 18.7 | 19.4 (+4%)  |
| alice.pipeline.charsPerMs | 2124 | 2178 (+3%)  |
| alice.pipeline.gcCount | 18.5 | 19.0 (+3%)  |
| alice.pipeline.gcMs | 10.1 | 10.8 (+7%)  |
| alice.pipeline.heapPeakMB | 36.0 | 36.0 (+0%)  |
| alice.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  |
| alice.pipeline.liveParagraphsPeak | 277 | 277 (+0%)  |
| alice.pipeline.pageDrawP50 | 0.02 | 0.03 (+3%)  |
| alice.pipeline.pageDrawP95 | 0.05 | 0.05 (+3%)  |
| alice.pipeline.pages | 249 | 249 (+0%)  |
| alice.pipeline.total | 226 | 223 (-1%)  |
| alice.stage.blocks | 53.4 | 53.1 (-0%)  |
| alice.stage.images | 5.75 | 5.69 (-1%)  |
| alice.stage.paginate | 0.79 | 0.78 (-1%)  |
| alice.stage.parse | 44.8 | 44.0 (-2%)  |
| alice.stage.picture | 7.17 | 7.18 (+0%)  |
| alice.stage.read | 23.8 | 24.4 (+3%)  |
| alice.stage.typeset | 77.6 | 75.7 (-2%)  |
| crime.pipeline.chapterMax | 39.4 | 37.3 (-5%)  |
| crime.pipeline.chapterP50 | 22.6 | 22.8 (+1%)  |
| crime.pipeline.chapterP95 | 35.2 | 33.9 (-4%)  |
| crime.pipeline.charsPerMs | 2953 | 2982 (+1%)  |
| crime.pipeline.gcCount | 92.0 | 91.5 (-1%)  |
| crime.pipeline.gcMs | 34.8 | 31.6 (-9%)  |
| crime.pipeline.heapPeakMB | 34.0 | 32.0 (-6%)  |
| crime.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  |
| crime.pipeline.liveParagraphsPeak | 483 | 483 (+0%)  |
| crime.pipeline.pageDrawP50 | 0.03 | 0.02 (-4%)  |
| crime.pipeline.pageDrawP95 | 0.05 | 0.05 (-6%)  |
| crime.pipeline.pages | 1313 | 1313 (+0%)  |
| crime.pipeline.total | 998 | 995 (-0%)  |
| crime.stage.blocks | 288 | 282 (-2%)  |
| crime.stage.images | 0.69 | 0.67 (-2%)  |
| crime.stage.paginate | 3.06 | 3.57 (+17%)  |
| crime.stage.parse | 115 | 114 (-1%)  |
| crime.stage.picture | 37.2 | 35.6 (-4%)  |
| crime.stage.read | 129 | 129 (+0%)  |
| crime.stage.typeset | 388 | 384 (-1%)  |
| env.calibrationMs | 23.4 | 23.4 (-0%)  |
| frame.max | 26.3 | 25.0 (-5%)  |
| frame.over16pct | 19.8 | 19.8 (+0%)  |
| frame.over33pct | 0.00 | 0.00 |
| frame.p50 | 16.6 | 16.6 (-0%)  |
| frame.p95 | 20.4 | 19.4 (-5%)  |
| jank.blockedMs | 1153 | 619 (-46%)  |
| jank.longTaskMax | 24.5 | 24.8 (+1%)  |
| jank.over50 | 0.00 | 0.00 |
| load.frameOver33pct | 40.1 | 5.69 (-86%) ✅ |
| load.frameP95 | 45.8 | 34.3 (-25%) ✅ |
| load.layouts | 455 | 301 (-34%) ✅ |
| load.longTaskMax | 43.7 | 34.8 (-20%) ✅ |
| load.longTaskP99 | 40.7 | 30.8 (-24%) ✅ |
| load.turnMax | 43.2 | 33.4 (-23%)  |
| load.turnP50 | 23.1 | 17.0 (-26%)  |
| load.turnP95 | 39.3 | 31.5 (-20%)  |
| mode.roundTrips | 8.00 | 8.00 (+0%)  |
| mode.switchDriftCount | 0.00 | 0.00 |
| mode.switchMsMax | 46.2 | 36.2 (-22%)  |
| mode.switchMsP50 | 10.7 | 10.5 (-2%)  |
| native.gpuP50 | 15.5 | 15.0 (-3%)  |
| native.graphicsAfter_pipelineMB | 0.00 | 0.00 |
| native.graphicsAfter_readerMB | 0.00 | 0.00 |
| native.pssAfter_pipelineMB | 283 | 291 (+3%)  |
| native.pssAfter_readerMB | 255 | 278 (+9%)  |
| native.uiFrameP50 | 17.0 | 17.0 (+0%)  |
| native.uiFrameP90 | 17.0 | 17.0 (+0%)  |
| native.uiFrameP99 | 20.5 | 21.0 (+2%)  |
| native.uiFrames | 1729 | 1734 (+0%)  |
| native.uiJankPct | 11.7 | 11.0 (-6%)  |
| nav.cfiRestoreMs | 17.5 | 16.7 (-5%)  |
| nav.tocColdMs | 30.2 | 21.1 (-30%) ✅ |
| nav.tocWarmMs | 3.06 | 2.32 (-24%)  |
| reader.firstPageMs | 42.5 | 40.3 (-5%)  |
| reader.gcCount | 888 | 597 (-33%) ✅ |
| reader.gcMs | 374 | 265 (-29%) ✅ |
| reader.heapMB | 36.0 | 36.0 (+0%)  |
| relayout.back18Ms | 18.4 | 18.2 (-1%)  |
| relayout.to14Ms | 17.3 | 18.2 (+6%)  |
| relayout.to18Ms | 18.4 | 17.8 (-3%)  |
| relayout.to24Ms | 19.4 | 19.4 (-0%)  |
| scroll.chaptersCrossed | 1.00 | 1.00 (+0%)  |
| scroll.frameMax | 24.4 | 25.3 (+4%)  |
| scroll.frameP95 | 19.6 | 19.9 (+1%)  |
| scroll.over16pct | 23.5 | 21.3 (-9%)  |
| scroll.over33pct | 0.00 | 0.00 |
| scroll.tileP50 | 0.13 | 0.13 (+0%)  |
| scroll.tileP95 | 0.32 | 0.47 (+49%)  |
| scroll.tilesRecorded | 18.0 | 18.0 (+0%)  |
| turn.commitP50 | 1.44 | 1.62 (+12%)  |
| turn.commitP95 | 2.53 | 2.78 (+10%)  |
| turn.count | 50.0 | 50.0 (+0%)  |
| turn.crossingLatencyMax | 15.8 | 15.4 (-3%)  |
| turn.crossingMisses | 0.00 | 0.00 |
| turn.crossings | 2.00 | 2.00 (+0%)  |
| turn.latencyMax | 20.4 | 22.2 (+9%)  |
| turn.latencyP50 | 14.5 | 15.7 (+8%)  |
| turn.latencyP95 | 17.2 | 18.1 (+5%)  |
| turn.recordedPerTurn | 0.82 | 0.82 (+0%)  |
| wuthering.pipeline.chapterMax | 33.5 | 33.3 (-1%)  |
| wuthering.pipeline.chapterP50 | 14.8 | 15.2 (+3%)  |
| wuthering.pipeline.chapterP95 | 28.8 | 28.4 (-1%)  |
| wuthering.pipeline.charsPerMs | 3083 | 3029 (-2%)  |
| wuthering.pipeline.gcCount | 52.0 | 52.0 (+0%)  |
| wuthering.pipeline.gcMs | 19.5 | 20.2 (+3%)  |
| wuthering.pipeline.heapPeakMB | 36.0 | 36.0 (+0%)  |
| wuthering.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  |
| wuthering.pipeline.liveParagraphsPeak | 304 | 304 (+0%)  |
| wuthering.pipeline.pageDrawP50 | 0.02 | 0.03 (+2%)  |
| wuthering.pipeline.pageDrawP95 | 0.04 | 0.04 (+3%)  |
| wuthering.pipeline.pages | 750 | 750 (+0%)  |
| wuthering.pipeline.total | 556 | 559 (+1%)  |
| wuthering.stage.blocks | 149 | 149 (+0%)  |
| wuthering.stage.images | 0.47 | 0.44 (-7%)  |
| wuthering.stage.paginate | 1.55 | 1.93 (+25%)  |
| wuthering.stage.parse | 65.9 | 65.1 (-1%)  |
| wuthering.stage.picture | 20.8 | 20.6 (-1%)  |
| wuthering.stage.read | 80.1 | 80.9 (+1%)  |
| wuthering.stage.typeset | 214 | 218 (+2%)  |
