# Benchmark · ios-pipeline-css

- Platform: ios 27.2 (device 42157EA0-A46F-4720-8565-6528D4BE3554) · JS dev mode: false
- Variants: baseline · iterations: 2 (+1 warm-up) · phases: pipeline
- Cells: median over iterations (Δ% vs baseline); ✅/❌ = better/worse by >5%, non-overlapping ranges and >0.5 absolute
- Noise filter: runs with control workload >50% above the fastest (32.5 ms) excluded · clean runs used: baseline 2/2
- Layout validity (page/CFI fingerprints equal baseline): baseline valid

| metric | baseline |
|---|---:|
| alice.pipeline.chapterMax | 18.6 |
| alice.pipeline.chapterP50 | 16.0 |
| alice.pipeline.chapterP95 | 18.4 |
| alice.pipeline.charsPerMs | 2519 |
| alice.pipeline.gcCount | 24.5 |
| alice.pipeline.gcMs | 10.2 |
| alice.pipeline.heapPeakMB | 38.0 |
| alice.pipeline.livePagesPeak | 12.0 |
| alice.pipeline.liveParagraphsPeak | 277 |
| alice.pipeline.pageDrawP50 | 0.02 |
| alice.pipeline.pageDrawP95 | 0.04 |
| alice.pipeline.pages | 258 |
| alice.pipeline.total | 223 |
| alice.stage.blocks | 66.1 |
| alice.stage.images | 4.95 |
| alice.stage.paginate | 0.63 |
| alice.stage.parse | 44.9 |
| alice.stage.picture | 6.18 |
| alice.stage.read | 18.6 |
| alice.stage.typeset | 65.6 |
| crime.pipeline.chapterMax | 38.7 |
| crime.pipeline.chapterP50 | 21.9 |
| crime.pipeline.chapterP95 | 34.8 |
| crime.pipeline.charsPerMs | 3458 |
| crime.pipeline.gcCount | 121 |
| crime.pipeline.gcMs | 32.6 |
| crime.pipeline.heapPeakMB | 46.0 |
| crime.pipeline.livePagesPeak | 12.0 |
| crime.pipeline.liveParagraphsPeak | 483 |
| crime.pipeline.pageDrawP50 | 0.02 |
| crime.pipeline.pageDrawP95 | 0.04 |
| crime.pipeline.pages | 1324 |
| crime.pipeline.total | 986 |
| crime.stage.blocks | 346 |
| crime.stage.images | 0.73 |
| crime.stage.paginate | 2.44 |
| crime.stage.parse | 112 |
| crime.stage.picture | 30.3 |
| crime.stage.read | 98.9 |
| crime.stage.typeset | 332 |
| env.calibrationMs | 33.1 |
| native.footprintAfter_pipelineMB | 96.0 |
| wuthering.pipeline.chapterMax | 30.8 |
| wuthering.pipeline.chapterP50 | 14.3 |
| wuthering.pipeline.chapterP95 | 28.0 |
| wuthering.pipeline.charsPerMs | 3617 |
| wuthering.pipeline.gcCount | 66.0 |
| wuthering.pipeline.gcMs | 17.6 |
| wuthering.pipeline.heapPeakMB | 46.0 |
| wuthering.pipeline.livePagesPeak | 12.0 |
| wuthering.pipeline.liveParagraphsPeak | 304 |
| wuthering.pipeline.pageDrawP50 | 0.02 |
| wuthering.pipeline.pageDrawP95 | 0.03 |
| wuthering.pipeline.pages | 752 |
| wuthering.pipeline.total | 537 |
| wuthering.stage.blocks | 178 |
| wuthering.stage.images | 0.55 |
| wuthering.stage.paginate | 1.33 |
| wuthering.stage.parse | 62.4 |
| wuthering.stage.picture | 15.6 |
| wuthering.stage.read | 61.2 |
| wuthering.stage.typeset | 183 |
