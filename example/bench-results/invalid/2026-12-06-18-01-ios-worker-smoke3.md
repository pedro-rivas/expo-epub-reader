# Benchmark · worker-smoke3

- Platform: ios 27.2 (device 42157EA0-A46F-4720-8565-6528D4BE3554) · JS dev mode: false
- Variants: baseline, worker · iterations: 1 (+1 warm-up) · phases: pipeline
- Cells: median over iterations (Δ% vs baseline); ✅/❌ = better/worse by >5%, non-overlapping ranges and >0.5 absolute
- Noise filter: runs with control workload >50% above the fastest (33.2 ms) excluded · clean runs used: baseline 1/1 · worker 1/1
- Layout validity (page/CFI fingerprints equal baseline): baseline valid · worker valid

| metric | baseline | worker |
|---|---:|---:|
| alice.pipeline.chapterMax | 18.6 | 20.1 (+8%) ❌ |
| alice.pipeline.chapterP50 | 15.0 | 17.6 (+17%) ❌ |
| alice.pipeline.chapterP95 | 17.5 | 19.7 (+13%) ❌ |
| alice.pipeline.charsPerMs | 2614 | 2629 (+1%)  |
| alice.pipeline.gcCount | 23.0 | 11.0 (-52%) ✅ |
| alice.pipeline.gcMs | 7.42 | 3.95 (-47%) ✅ |
| alice.pipeline.heapPeakMB | 36.0 | 36.0 (+0%)  |
| alice.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  |
| alice.pipeline.liveParagraphsPeak | 277 | 277 (+0%)  |
| alice.pipeline.pageDrawP50 | 0.02 | 0.02 (-2%)  |
| alice.pipeline.pageDrawP95 | 0.03 | 0.04 (+8%)  |
| alice.pipeline.pages | 258 | 258 (+0%)  |
| alice.pipeline.total | 206 | 240 (+16%) ❌ |
| alice.stage.blocks | 58.3 | 9.36 (-84%) ✅ |
| alice.stage.images | 5.24 | 5.07 (-3%)  |
| alice.stage.paginate | 0.66 | 0.65 (-0%)  |
| alice.stage.parse | 46.7 |  |
| alice.stage.picture | 5.06 | 5.06 (+0%)  |
| alice.stage.read | 18.2 | 20.0 (+10%) ❌ |
| alice.stage.typeset | 63.1 | 62.7 (-1%)  |
| crime.pipeline.chapterMax | 38.7 | 39.6 (+2%)  |
| crime.pipeline.chapterP50 | 21.5 | 24.1 (+12%) ❌ |
| crime.pipeline.chapterP95 | 34.0 | 36.1 (+6%) ❌ |
| crime.pipeline.charsPerMs | 3269 | 3354 (+3%)  |
| crime.pipeline.gcCount | 113 | 46.0 (-59%) ✅ |
| crime.pipeline.gcMs | 30.9 | 16.9 (-45%) ✅ |
| crime.pipeline.heapPeakMB | 44.0 | 40.0 (-9%) ✅ |
| crime.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  |
| crime.pipeline.liveParagraphsPeak | 483 | 483 (+0%)  |
| crime.pipeline.pageDrawP50 | 0.02 | 0.02 (-10%)  |
| crime.pipeline.pageDrawP95 | 0.04 | 0.04 (-11%)  |
| crime.pipeline.pages | 1324 | 1324 (+0%)  |
| crime.pipeline.total | 972 | 1058 (+9%) ❌ |
| crime.stage.blocks | 329 | 37.7 (-89%) ✅ |
| crime.stage.images | 0.60 | 0.51 (-15%)  |
| crime.stage.paginate | 3.20 | 2.80 (-12%)  |
| crime.stage.parse | 117 |  |
| crime.stage.picture | 32.3 | 28.3 (-12%) ✅ |
| crime.stage.read | 101 | 106 (+4%)  |
| crime.stage.typeset | 350 | 341 (-3%)  |
| env.calibrationMs | 33.5 | 33.2 (-1%)  |
| native.footprintAfter_pipelineMB | 92.0 | 90.0 (-2%)  |
| wuthering.pipeline.chapterMax | 31.7 | 34.8 (+10%) ❌ |
| wuthering.pipeline.chapterP50 | 14.0 | 15.2 (+8%) ❌ |
| wuthering.pipeline.chapterP95 | 26.9 | 30.4 (+13%) ❌ |
| wuthering.pipeline.charsPerMs | 3504 | 3541 (+1%)  |
| wuthering.pipeline.gcCount | 62.0 | 25.0 (-60%) ✅ |
| wuthering.pipeline.gcMs | 17.4 | 9.31 (-47%) ✅ |
| wuthering.pipeline.heapPeakMB | 44.0 | 40.0 (-9%) ✅ |
| wuthering.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  |
| wuthering.pipeline.liveParagraphsPeak | 304 | 304 (+0%)  |
| wuthering.pipeline.pageDrawP50 | 0.02 | 0.02 (-4%)  |
| wuthering.pipeline.pageDrawP95 | 0.03 | 0.03 (-10%)  |
| wuthering.pipeline.pages | 752 | 752 (+0%)  |
| wuthering.pipeline.total | 525 | 575 (+10%) ❌ |
| wuthering.stage.blocks | 168 | 22.1 (-87%) ✅ |
| wuthering.stage.images | 0.39 | 0.36 (-9%)  |
| wuthering.stage.paginate | 1.59 | 1.57 (-1%)  |
| wuthering.stage.parse | 67.3 |  |
| wuthering.stage.picture | 16.0 | 16.0 (-0%)  |
| wuthering.stage.read | 61.4 | 63.3 (+3%)  |
| wuthering.stage.typeset | 188 | 186 (-1%)  |
