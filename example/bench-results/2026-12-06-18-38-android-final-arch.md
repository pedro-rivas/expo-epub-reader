# Benchmark · final-arch

- Platform: android 34 (device emulator-5554) · JS dev mode: false
- Variants: prevDefaults, baseline · iterations: 6 (+1 warm-up) · phases: open,pipeline,reader,load,scroll
- Cells: median over iterations (Δ% vs baseline); ✅/❌ = better/worse by >5%, non-overlapping ranges and >0.5 absolute
- Noise filter: runs with control workload >50% above the fastest (22.7 ms) excluded · clean runs used: prevDefaults 6/6 · baseline 6/6
- Layout validity (page/CFI fingerprints equal baseline): prevDefaults valid · baseline valid

| metric | prevDefaults | baseline |
|---|---:|---:|
| alice.open.index | 0.32 (+4%)  | 0.31 |
| alice.open.ms | 32.1 (+1%)  | 31.8 |
| alice.open.nav | 27.7 (+1%)  | 27.4 |
| alice.open.opf | 4.18 (+1%)  | 4.14 |
| alice.pipeline.chapterMax | 20.1 (+77%) ❌ | 11.3 |
| alice.pipeline.chapterP50 | 16.5 (+89%) ❌ | 8.73 |
| alice.pipeline.chapterP95 | 19.3 (+80%) ❌ | 10.7 |
| alice.pipeline.charsPerMs | 2093 (-1%)  | 2121 |
| alice.pipeline.gcCount | 18.0 (+80%) ❌ | 10.0 |
| alice.pipeline.gcMs | 11.5 (+71%) ❌ | 6.76 |
| alice.pipeline.heapPeakMB | 34.0 (+0%)  | 34.0 |
| alice.pipeline.livePagesPeak | 12.0 (+0%)  | 12.0 |
| alice.pipeline.liveParagraphsPeak | 277 (+0%)  | 277 |
| alice.pipeline.pageDrawP50 | 0.03 (-3%)  | 0.03 |
| alice.pipeline.pageDrawP95 | 0.05 (+5%)  | 0.05 |
| alice.pipeline.pages | 249 (+0%)  | 249 |
| alice.pipeline.total | 228 (+76%) ❌ | 129 |
| alice.stage.blocks | 54.9 (+94%) ❌ | 28.4 |
| alice.stage.images | 4.58 (-26%)  | 6.17 |
| alice.stage.paginate | 0.75 (-6%)  | 0.80 |
| alice.stage.parse | 45.6 |  |
| alice.stage.picture | 7.10 (+3%)  | 6.90 |
| alice.stage.read | 25.8 |  |
| alice.stage.typeset | 78.8 (+1%)  | 77.7 |
| crime.open.index | 0.19 (-3%)  | 0.20 |
| crime.open.ms | 11.4 (+0%)  | 11.3 |
| crime.open.nav | 7.32 (+7%)  | 6.85 |
| crime.open.opf | 3.85 (+2%)  | 3.78 |
| crime.pipeline.chapterMax | 38.4 (+74%) ❌ | 22.1 |
| crime.pipeline.chapterP50 | 23.2 (+80%) ❌ | 12.9 |
| crime.pipeline.chapterP95 | 35.6 (+80%) ❌ | 19.8 |
| crime.pipeline.charsPerMs | 2916 (+3%)  | 2842 |
| crime.pipeline.gcCount | 92.0 (+156%) ❌ | 36.0 |
| crime.pipeline.gcMs | 44.3 (+89%) ❌ | 23.5 |
| crime.pipeline.heapPeakMB | 32.0 (+0%)  | 32.0 |
| crime.pipeline.livePagesPeak | 12.0 (+0%)  | 12.0 |
| crime.pipeline.liveParagraphsPeak | 483 (+0%)  | 483 |
| crime.pipeline.pageDrawP50 | 0.03 (-2%)  | 0.03 |
| crime.pipeline.pageDrawP95 | 0.05 (-2%)  | 0.05 |
| crime.pipeline.pages | 1313 (+0%)  | 1313 |
| crime.pipeline.total | 1025 (+78%) ❌ | 576 |
| crime.stage.blocks | 296 (+233%) ❌ | 88.8 |
| crime.stage.images | 0.77 (+14%)  | 0.68 |
| crime.stage.paginate | 2.98 (-14%)  | 3.47 |
| crime.stage.parse | 120 |  |
| crime.stage.picture | 40.3 (-3%)  | 41.7 |
| crime.stage.read | 132 |  |
| crime.stage.typeset | 393 (-3%)  | 403 |
| env.calibrationMs | 23.2 (+0%)  | 23.1 |
| frame.max | 29.7 (+23%) ❌ | 24.2 |
| frame.over16pct | 19.0 (-7%)  | 20.6 |
| frame.over33pct | 0.00 | 0.00 |
| frame.p50 | 16.6 (+0%)  | 16.6 |
| frame.p95 | 19.1 (-4%)  | 20.0 |
| jank.blockedMs | 221 (-75%)  | 892 |
| jank.longTaskMax | 22.0 (-8%)  | 23.8 |
| jank.over50 | 0.00 | 0.00 |
| load.frameOver33pct | 39.6 | 0.00 |
| load.frameP95 | 45.5 (+130%) ❌ | 19.7 |
| load.layouts | 453 (+11%) ❌ | 407 |
| load.longTaskMax | 45.0 (+94%) ❌ | 23.2 |
| load.longTaskP99 | 39.8 (+92%) ❌ | 20.7 |
| load.turnMax | 48.0 (+100%) ❌ | 23.9 |
| load.turnP50 | 21.6 (+14%)  | 18.8 |
| load.turnP95 | 41.7 (+79%) ❌ | 23.3 |
| mode.roundTrips | 8.00 (+0%)  | 8.00 |
| mode.switchDriftCount | 0.00 | 0.00 |
| mode.switchMsMax | 47.9 (+35%)  | 35.5 |
| mode.switchMsP50 | 12.4 (+5%)  | 11.8 |
| native.gpuP50 | 15.0 (+0%)  | 15.0 |
| native.graphicsAfter_openMB | 0.00 | 0.00 |
| native.graphicsAfter_pipelineMB | 0.00 | 0.00 |
| native.graphicsAfter_readerMB | 0.00 | 0.00 |
| native.pssAfter_openMB | 232 (-14%)  | 269 |
| native.pssAfter_pipelineMB | 296 (-4%)  | 307 |
| native.pssAfter_readerMB | 250 (-5%)  | 263 |
| native.uiFrameP50 | 16.0 (+0%)  | 16.0 |
| native.uiFrameP90 | 17.0 (+0%)  | 17.0 |
| native.uiFrameP99 | 19.5 (-3%)  | 20.0 |
| native.uiFrames | 1727 (-0%)  | 1732 |
| native.uiJankPct | 11.6 (+7%)  | 10.8 |
| nav.cfiRestoreMs | 19.8 (+1%)  | 19.5 |
| nav.tocColdMs | 33.8 (+201%) ❌ | 11.2 |
| nav.tocWarmMs | 3.15 (+18%)  | 2.68 |
| reader.firstPageMs | 43.1 (+51%)  | 28.5 |
| reader.gcCount | 883 (+202%) ❌ | 293 |
| reader.gcMs | 460 (+118%) ❌ | 211 |
| reader.heapMB | 36.0 (+29%) ❌ | 28.0 |
| relayout.back18Ms | 20.1 (-2%)  | 20.5 |
| relayout.to14Ms | 20.1 (+2%)  | 19.7 |
| relayout.to18Ms | 20.0 (+5%)  | 19.0 |
| relayout.to24Ms | 22.1 (-2%)  | 22.7 |
| scroll.chaptersCrossed | 1.00 (+0%)  | 1.00 |
| scroll.frameMax | 23.5 (+8%)  | 21.7 |
| scroll.frameP95 | 19.3 (+1%)  | 19.1 |
| scroll.over16pct | 22.1 (-3%)  | 22.7 |
| scroll.over33pct | 0.00 | 0.00 |
| scroll.tileP50 | 0.14 (+5%)  | 0.13 |
| scroll.tileP95 | 0.36 (-22%)  | 0.46 |
| scroll.tilesRecorded | 18.0 (+0%)  | 18.0 |
| turn.commitP50 | 1.85 (-1%)  | 1.87 |
| turn.commitP95 | 2.68 (-3%)  | 2.76 |
| turn.count | 50.0 (+0%)  | 50.0 |
| turn.crossingLatencyMax | 16.4 (+2%)  | 16.1 |
| turn.crossingMisses | 0.00 | 0.00 |
| turn.crossings | 2.00 (+0%)  | 2.00 |
| turn.latencyMax | 21.6 (+15%) ❌ | 18.7 |
| turn.latencyP50 | 15.5 (-1%)  | 15.6 |
| turn.latencyP95 | 18.1 (+5%)  | 17.3 |
| turn.recordedPerTurn | 0.82 (+0%)  | 0.82 |
| wuthering.open.index | 0.19 (+8%)  | 0.17 |
| wuthering.open.ms | 8.05 (+4%)  | 7.76 |
| wuthering.open.nav | 3.64 (-9%)  | 3.99 |
| wuthering.open.opf | 3.59 (+2%)  | 3.53 |
| wuthering.pipeline.chapterMax | 33.6 (+76%) ❌ | 19.1 |
| wuthering.pipeline.chapterP50 | 15.2 (+76%) ❌ | 8.64 |
| wuthering.pipeline.chapterP95 | 28.9 (+73%) ❌ | 16.7 |
| wuthering.pipeline.charsPerMs | 3003 (+2%)  | 2938 |
| wuthering.pipeline.gcCount | 52.0 (+189%) ❌ | 18.0 |
| wuthering.pipeline.gcMs | 24.1 (+100%) ❌ | 12.0 |
| wuthering.pipeline.heapPeakMB | 34.0 (+0%)  | 34.0 |
| wuthering.pipeline.livePagesPeak | 12.0 (+0%)  | 12.0 |
| wuthering.pipeline.liveParagraphsPeak | 304 (+0%)  | 304 |
| wuthering.pipeline.pageDrawP50 | 0.03 (-2%)  | 0.03 |
| wuthering.pipeline.pageDrawP95 | 0.04 (-3%)  | 0.04 |
| wuthering.pipeline.pages | 750 (+0%)  | 750 |
| wuthering.pipeline.total | 567 (+73%) ❌ | 327 |
| wuthering.stage.blocks | 152 (+178%) ❌ | 54.8 |
| wuthering.stage.images | 0.44 (-2%)  | 0.45 |
| wuthering.stage.paginate | 1.64 (-11%)  | 1.83 |
| wuthering.stage.parse | 65.9 |  |
| wuthering.stage.picture | 21.1 (-5%)  | 22.2 |
| wuthering.stage.read | 78.8 |  |
| wuthering.stage.typeset | 220 (-2%)  | 225 |
