# Benchmark · ios-css-cost

- Platform: ios 27.2 (device 42157EA0-A46F-4720-8565-6528D4BE3554) · JS dev mode: false
- Variants: noBookCss, baseline · iterations: 3 (+1 warm-up) · phases: pipeline
- Cells: median over iterations (Δ% vs baseline); ✅/❌ = better/worse by >5%, non-overlapping ranges and >0.5 absolute
- Noise filter: runs with control workload >50% above the fastest (32.3 ms) excluded · clean runs used: noBookCss 3/3 · baseline 3/3
- Layout validity (page/CFI fingerprints equal baseline): noBookCss **INVALID** · baseline valid

| metric | noBookCss | baseline |
|---|---:|---:|
| alice.pipeline.chapterMax | 15.4 (-11%) ✅ | 17.3 |
| alice.pipeline.chapterP50 | 13.4 (-8%) ✅ | 14.6 |
| alice.pipeline.chapterP95 | 15.2 (-8%) ✅ | 16.5 |
| alice.pipeline.charsPerMs | 2776 (+4%)  | 2660 |
| alice.pipeline.gcCount | 21.0 (-9%) ✅ | 23.0 |
| alice.pipeline.gcMs | 6.80 (-10%)  | 7.53 |
| alice.pipeline.heapPeakMB | 36.0 (+0%)  | 36.0 |
| alice.pipeline.livePagesPeak | 12.0 (+0%)  | 12.0 |
| alice.pipeline.liveParagraphsPeak | 277 (+0%)  | 277 |
| alice.pipeline.pageDrawP50 | 0.02 (-1%)  | 0.02 |
| alice.pipeline.pageDrawP95 | 0.04 (+4%)  | 0.03 |
| alice.pipeline.pages | 242 (-6%)  | 258 |
| alice.pipeline.total | 187 (-8%) ✅ | 203 |
| alice.stage.blocks | 42.7 (-18%) ✅ | 52.2 |
| alice.stage.images | 5.44 (+11%)  | 4.90 |
| alice.stage.paginate | 0.54 (-3%)  | 0.56 |
| alice.stage.parse | 45.2 (-1%)  | 45.7 |
| alice.stage.picture | 5.27 (+3%)  | 5.11 |
| alice.stage.read | 20.1 (+2%)  | 19.6 |
| alice.stage.typeset | 59.4 (-4%)  | 62.0 |
| crime.pipeline.chapterMax | 34.6 (-5%) ✅ | 36.6 |
| crime.pipeline.chapterP50 | 20.0 (-5%) ✅ | 21.1 |
| crime.pipeline.chapterP95 | 30.8 (-7%) ✅ | 33.0 |
| crime.pipeline.charsPerMs | 3575 (+4%)  | 3432 |
| crime.pipeline.gcCount | 109 (-4%)  | 114 |
| crime.pipeline.gcMs | 24.7 (-3%)  | 25.5 |
| crime.pipeline.heapPeakMB | 48.0 (+9%)  | 44.0 |
| crime.pipeline.livePagesPeak | 12.0 (+0%)  | 12.0 |
| crime.pipeline.liveParagraphsPeak | 483 (+0%)  | 483 |
| crime.pipeline.pageDrawP50 | 0.02 (-6%)  | 0.02 |
| crime.pipeline.pageDrawP95 | 0.03 (-9%)  | 0.04 |
| crime.pipeline.pages | 1331 (+1%)  | 1324 |
| crime.pipeline.total | 904 (-5%) ✅ | 951 |
| crime.stage.blocks | 279 (-8%) ✅ | 303 |
| crime.stage.images | 0.73 (+36%)  | 0.54 |
| crime.stage.paginate | 2.34 (+1%)  | 2.31 |
| crime.stage.parse | 115 (+0%)  | 114 |
| crime.stage.picture | 27.0 (-6%) ✅ | 28.7 |
| crime.stage.read | 104 (-1%)  | 105 |
| crime.stage.typeset | 320 (-4%)  | 334 |
| env.calibrationMs | 32.7 (-1%)  | 32.9 |
| native.footprintAfter_pipelineMB | 75.0 (+4%)  | 72.0 |
| wuthering.pipeline.chapterMax | 30.9 (+2%)  | 30.3 |
| wuthering.pipeline.chapterP50 | 13.7 (+1%)  | 13.5 |
| wuthering.pipeline.chapterP95 | 26.0 (-4%)  | 27.0 |
| wuthering.pipeline.charsPerMs | 3658 (-0%)  | 3664 |
| wuthering.pipeline.gcCount | 60.0 (-5%)  | 63.0 |
| wuthering.pipeline.gcMs | 14.1 (-1%)  | 14.3 |
| wuthering.pipeline.heapPeakMB | 48.0 (+9%)  | 44.0 |
| wuthering.pipeline.livePagesPeak | 12.0 (+0%)  | 12.0 |
| wuthering.pipeline.liveParagraphsPeak | 304 (+0%)  | 304 |
| wuthering.pipeline.pageDrawP50 | 0.02 (-4%)  | 0.02 |
| wuthering.pipeline.pageDrawP95 | 0.03 (-1%)  | 0.03 |
| wuthering.pipeline.pages | 762 (+1%)  | 752 |
| wuthering.pipeline.total | 503 (-2%)  | 513 |
| wuthering.stage.blocks | 149 (-4%)  | 155 |
| wuthering.stage.images | 0.38 (+11%)  | 0.34 |
| wuthering.stage.paginate | 1.26 (+1%)  | 1.25 |
| wuthering.stage.parse | 64.1 (+0%)  | 63.9 |
| wuthering.stage.picture | 14.4 (-2%)  | 14.7 |
| wuthering.stage.read | 65.3 (+0%)  | 65.3 |
| wuthering.stage.typeset | 180 (+0%)  | 180 |
