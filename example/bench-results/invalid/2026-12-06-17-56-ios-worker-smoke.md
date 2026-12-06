# Benchmark · worker-smoke

- Platform: ios 27.2 (device 42157EA0-A46F-4720-8565-6528D4BE3554) · JS dev mode: false
- Variants: baseline, worker · iterations: 1 (+1 warm-up) · phases: pipeline
- Cells: median over iterations (Δ% vs baseline); ✅/❌ = better/worse by >5%, non-overlapping ranges and >0.5 absolute
- Noise filter: runs with control workload >50% above the fastest (33.5 ms) excluded · clean runs used: baseline 1/1 · worker 1/1
- Layout validity (page/CFI fingerprints equal baseline): baseline valid · worker valid

| metric | baseline | worker |
|---|---:|---:|
| alice.pipeline.chapterMax | 18.9 | 18.1 (-5%)  |
| alice.pipeline.chapterP50 | 14.7 | 14.8 (+1%)  |
| alice.pipeline.chapterP95 | 18.5 | 18.1 (-3%)  |
| alice.pipeline.charsPerMs | 2526 | 2577 (+2%)  |
| alice.pipeline.gcCount | 23.0 | 23.0 (+0%)  |
| alice.pipeline.gcMs | 8.41 | 7.46 (-11%) ✅ |
| alice.pipeline.heapPeakMB | 40.0 | 36.0 (-10%) ✅ |
| alice.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  |
| alice.pipeline.liveParagraphsPeak | 277 | 277 (+0%)  |
| alice.pipeline.pageDrawP50 | 0.02 | 0.02 (-5%)  |
| alice.pipeline.pageDrawP95 | 0.04 | 0.03 (-14%)  |
| alice.pipeline.pages | 258 | 258 (+0%)  |
| alice.pipeline.total | 211 | 207 (-2%)  |
| alice.stage.blocks | 59.9 | 59.6 (-1%)  |
| alice.stage.images | 5.34 | 3.83 (-28%) ✅ |
| alice.stage.paginate | 0.67 | 0.97 (+46%)  |
| alice.stage.parse | 46.1 | 44.7 (-3%)  |
| alice.stage.picture | 5.28 | 4.93 (-7%)  |
| alice.stage.read | 18.8 | 18.2 (-3%)  |
| alice.stage.typeset | 65.3 | 64.0 (-2%)  |
| crime.pipeline.chapterMax | 35.8 | 34.7 (-3%)  |
| crime.pipeline.chapterP50 | 21.7 | 20.2 (-7%) ✅ |
| crime.pipeline.chapterP95 | 33.3 | 31.9 (-4%)  |
| crime.pipeline.charsPerMs | 3278 | 3421 (+4%)  |
| crime.pipeline.gcCount | 113 | 112 (-1%)  |
| crime.pipeline.gcMs | 32.9 | 25.9 (-22%) ✅ |
| crime.pipeline.heapPeakMB | 48.0 | 48.0 (+0%)  |
| crime.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  |
| crime.pipeline.liveParagraphsPeak | 483 | 483 (+0%)  |
| crime.pipeline.pageDrawP50 | 0.02 | 0.02 (-7%)  |
| crime.pipeline.pageDrawP95 | 0.04 | 0.04 (-11%)  |
| crime.pipeline.pages | 1324 | 1324 (+0%)  |
| crime.pipeline.total | 970 | 932 (-4%)  |
| crime.stage.blocks | 329 | 318 (-3%)  |
| crime.stage.images | 1.00 | 0.53 (-47%)  |
| crime.stage.paginate | 2.91 | 3.08 (+6%)  |
| crime.stage.parse | 116 | 112 (-3%)  |
| crime.stage.picture | 31.0 | 28.0 (-10%) ✅ |
| crime.stage.read | 102 | 98.9 (-3%)  |
| crime.stage.typeset | 349 | 335 (-4%)  |
| env.calibrationMs | 33.5 | 34.5 (+3%)  |
| native.footprintAfter_pipelineMB | 81.0 | 82.0 (+1%)  |
| wuthering.pipeline.chapterMax | 31.6 | 30.0 (-5%)  |
| wuthering.pipeline.chapterP50 | 14.2 | 13.6 (-4%)  |
| wuthering.pipeline.chapterP95 | 27.5 | 26.8 (-3%)  |
| wuthering.pipeline.charsPerMs | 3509 | 3617 (+3%)  |
| wuthering.pipeline.gcCount | 62.0 | 63.0 (+2%)  |
| wuthering.pipeline.gcMs | 18.0 | 14.3 (-20%) ✅ |
| wuthering.pipeline.heapPeakMB | 48.0 | 48.0 (+0%)  |
| wuthering.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  |
| wuthering.pipeline.liveParagraphsPeak | 304 | 304 (+0%)  |
| wuthering.pipeline.pageDrawP50 | 0.02 | 0.02 (-7%)  |
| wuthering.pipeline.pageDrawP95 | 0.03 | 0.03 (-9%)  |
| wuthering.pipeline.pages | 752 | 752 (+0%)  |
| wuthering.pipeline.total | 531 | 511 (-4%)  |
| wuthering.stage.blocks | 175 | 165 (-6%) ✅ |
| wuthering.stage.images | 0.39 | 0.36 (-7%)  |
| wuthering.stage.paginate | 1.59 | 1.74 (+9%)  |
| wuthering.stage.parse | 65.1 | 61.6 (-5%) ✅ |
| wuthering.stage.picture | 15.8 | 14.4 (-8%) ✅ |
| wuthering.stage.read | 62.4 | 61.2 (-2%)  |
| wuthering.stage.typeset | 188 | 182 (-3%)  |
