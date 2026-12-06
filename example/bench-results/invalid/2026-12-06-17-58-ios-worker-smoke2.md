# Benchmark · worker-smoke2

- Platform: ios 27.2 (device 42157EA0-A46F-4720-8565-6528D4BE3554) · JS dev mode: false
- Variants: baseline, worker · iterations: 1 (+1 warm-up) · phases: pipeline
- Cells: median over iterations (Δ% vs baseline); ✅/❌ = better/worse by >5%, non-overlapping ranges and >0.5 absolute
- Noise filter: runs with control workload >50% above the fastest (32.7 ms) excluded · clean runs used: baseline 1/1 · worker 1/1
- Layout validity (page/CFI fingerprints equal baseline): baseline valid · worker valid

| metric | baseline | worker |
|---|---:|---:|
| alice.pipeline.chapterMax | 18.4 | 17.8 (-4%)  |
| alice.pipeline.chapterP50 | 14.5 | 14.9 (+3%)  |
| alice.pipeline.chapterP95 | 16.9 | 17.3 (+2%)  |
| alice.pipeline.charsPerMs | 2646 | 2554 (-3%)  |
| alice.pipeline.gcCount | 23.0 | 23.0 (+0%)  |
| alice.pipeline.gcMs | 6.22 | 6.94 (+12%) ❌ |
| alice.pipeline.heapPeakMB | 40.0 | 36.0 (-10%) ✅ |
| alice.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  |
| alice.pipeline.liveParagraphsPeak | 277 | 277 (+0%)  |
| alice.pipeline.pageDrawP50 | 0.02 | 0.02 (+5%)  |
| alice.pipeline.pageDrawP95 | 0.03 | 0.04 (+26%)  |
| alice.pipeline.pages | 258 | 258 (+0%)  |
| alice.pipeline.total | 201 | 209 (+4%)  |
| alice.stage.blocks | 56.8 | 59.2 (+4%)  |
| alice.stage.images | 4.85 | 4.08 (-16%) ✅ |
| alice.stage.paginate | 0.61 | 0.86 (+40%)  |
| alice.stage.parse | 44.9 | 45.7 (+2%)  |
| alice.stage.picture | 4.85 | 5.18 (+7%)  |
| alice.stage.read | 18.5 | 18.7 (+1%)  |
| alice.stage.typeset | 62.3 | 64.6 (+4%)  |
| crime.pipeline.chapterMax | 34.8 | 34.6 (-1%)  |
| crime.pipeline.chapterP50 | 21.0 | 20.6 (-2%)  |
| crime.pipeline.chapterP95 | 31.1 | 31.5 (+1%)  |
| crime.pipeline.charsPerMs | 3405 | 3410 (+0%)  |
| crime.pipeline.gcCount | 112 | 112 (+0%)  |
| crime.pipeline.gcMs | 22.7 | 24.1 (+6%) ❌ |
| crime.pipeline.heapPeakMB | 48.0 | 48.0 (+0%)  |
| crime.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  |
| crime.pipeline.liveParagraphsPeak | 483 | 483 (+0%)  |
| crime.pipeline.pageDrawP50 | 0.02 | 0.02 (+1%)  |
| crime.pipeline.pageDrawP95 | 0.03 | 0.04 (+4%)  |
| crime.pipeline.pages | 1324 | 1324 (+0%)  |
| crime.pipeline.total | 923 | 931 (+1%)  |
| crime.stage.blocks | 311 | 316 (+1%)  |
| crime.stage.images | 0.71 | 0.57 (-20%)  |
| crime.stage.paginate | 2.63 | 2.91 (+11%)  |
| crime.stage.parse | 112 | 113 (+1%)  |
| crime.stage.picture | 27.2 | 27.8 (+2%)  |
| crime.stage.read | 99.2 | 98.9 (-0%)  |
| crime.stage.typeset | 336 | 336 (-0%)  |
| env.calibrationMs | 32.7 | 33.6 (+3%)  |
| native.footprintAfter_pipelineMB | 87.0 | 81.0 (-7%) ✅ |
| wuthering.pipeline.chapterMax | 30.2 | 29.1 (-4%)  |
| wuthering.pipeline.chapterP50 | 14.3 | 13.3 (-7%) ✅ |
| wuthering.pipeline.chapterP95 | 27.1 | 26.5 (-2%)  |
| wuthering.pipeline.charsPerMs | 3533 | 3568 (+1%)  |
| wuthering.pipeline.gcCount | 62.0 | 63.0 (+2%)  |
| wuthering.pipeline.gcMs | 14.0 | 13.2 (-6%) ✅ |
| wuthering.pipeline.heapPeakMB | 48.0 | 48.0 (+0%)  |
| wuthering.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  |
| wuthering.pipeline.liveParagraphsPeak | 304 | 304 (+0%)  |
| wuthering.pipeline.pageDrawP50 | 0.02 | 0.02 (-3%)  |
| wuthering.pipeline.pageDrawP95 | 0.03 | 0.03 (-1%)  |
| wuthering.pipeline.pages | 752 | 752 (+0%)  |
| wuthering.pipeline.total | 517 | 505 (-2%)  |
| wuthering.stage.blocks | 168 | 161 (-4%)  |
| wuthering.stage.images | 0.37 | 0.35 (-4%)  |
| wuthering.stage.paginate | 1.85 | 1.64 (-11%)  |
| wuthering.stage.parse | 64.3 | 61.3 (-5%)  |
| wuthering.stage.picture | 14.3 | 14.0 (-2%)  |
| wuthering.stage.read | 61.8 | 60.8 (-2%)  |
| wuthering.stage.typeset | 187 | 185 (-1%)  |
