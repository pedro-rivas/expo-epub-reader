# Benchmark · builder-ab

- Platform: android 34 (device emulator-5554) · JS dev mode: false
- Variants: legacy, legacy+builderReuse · iterations: 4 (+1 warm-up) · phases: pipeline
- Cells: median over iterations (Δ% vs legacy); ✅/❌ = better/worse by >5%, non-overlapping ranges and >0.5 absolute
- Noise filter: runs with control workload >50% above the fastest (22.9 ms) excluded · clean runs used: legacy 4/4 · legacy+builderReuse 4/4
- Layout validity (page/CFI fingerprints equal baseline): legacy valid · legacy+builderReuse valid

| metric | legacy | legacy+builderReuse |
|---|---:|---:|
| alice.pipeline.chapterMax | 16.0 | 15.1 (-6%)  |
| alice.pipeline.chapterP50 | 14.0 | 12.6 (-10%)  |
| alice.pipeline.chapterP95 | 15.4 | 14.5 (-6%)  |
| alice.pipeline.charsPerMs | 2377 | 2596 (+9%)  |
| alice.pipeline.gcCount | 17.0 | 17.0 (+0%)  |
| alice.pipeline.gcMs | 8.21 | 6.53 (-20%)  |
| alice.pipeline.heapPeakMB | 32.0 | 32.0 (+0%)  |
| alice.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  |
| alice.pipeline.liveParagraphsPeak | 277 | 277 (+0%)  |
| alice.pipeline.pageDrawP50 | 0.02 | 0.02 (-4%)  |
| alice.pipeline.pageDrawP95 | 0.04 | 0.04 (-17%)  |
| alice.pipeline.pages | 232 | 232 (+0%)  |
| alice.pipeline.total | 190 | 177 (-7%)  |
| alice.stage.blocks | 38.4 | 35.7 (-7%)  |
| alice.stage.images | 4.05 | 4.75 (+17%)  |
| alice.stage.paginate | 0.47 | 0.45 (-4%)  |
| alice.stage.parse | 43.2 | 41.4 (-4%)  |
| alice.stage.picture | 5.99 | 5.55 (-7%)  |
| alice.stage.read | 17.4 | 16.1 (-8%)  |
| alice.stage.typeset | 69.4 | 63.5 (-8%)  |
| crime.pipeline.chapterMax | 35.5 | 35.5 (-0%)  |
| crime.pipeline.chapterP50 | 20.2 | 20.0 (-1%)  |
| crime.pipeline.chapterP95 | 31.6 | 31.2 (-1%)  |
| crime.pipeline.charsPerMs | 3264 | 3369 (+3%)  |
| crime.pipeline.gcCount | 90.0 | 89.5 (-1%)  |
| crime.pipeline.gcMs | 25.7 | 27.7 (+8%)  |
| crime.pipeline.heapPeakMB | 36.0 | 30.0 (-17%)  |
| crime.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  |
| crime.pipeline.liveParagraphsPeak | 483 | 483 (+0%)  |
| crime.pipeline.pageDrawP50 | 0.02 | 0.02 (+5%)  |
| crime.pipeline.pageDrawP95 | 0.04 | 0.04 (+4%)  |
| crime.pipeline.pages | 1314 | 1314 (+0%)  |
| crime.pipeline.total | 894 | 889 (-1%)  |
| crime.stage.blocks | 238 | 243 (+2%)  |
| crime.stage.images | 0.74 | 0.60 (-20%)  |
| crime.stage.paginate | 1.90 | 2.06 (+8%)  |
| crime.stage.parse | 107 | 113 (+5%)  |
| crime.stage.picture | 31.5 | 32.9 (+5%)  |
| crime.stage.read | 87.8 | 88.8 (+1%)  |
| crime.stage.typeset | 351 | 340 (-3%)  |
| env.calibrationMs | 23.5 | 23.3 (-1%)  |
| native.graphicsAfter_pipelineMB | 0.00 | 0.00 |
| native.pssAfter_pipelineMB | 244 | 288 (+18%)  |
| wuthering.pipeline.chapterMax | 29.7 | 28.7 (-3%)  |
| wuthering.pipeline.chapterP50 | 13.5 | 13.0 (-4%)  |
| wuthering.pipeline.chapterP95 | 26.3 | 25.9 (-2%)  |
| wuthering.pipeline.charsPerMs | 3222 | 3531 (+10%) ✅ |
| wuthering.pipeline.gcCount | 51.0 | 50.0 (-2%)  |
| wuthering.pipeline.gcMs | 16.9 | 14.5 (-15%)  |
| wuthering.pipeline.heapPeakMB | 36.0 | 32.0 (-11%)  |
| wuthering.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  |
| wuthering.pipeline.liveParagraphsPeak | 304 | 304 (+0%)  |
| wuthering.pipeline.pageDrawP50 | 0.02 | 0.02 (-3%)  |
| wuthering.pipeline.pageDrawP95 | 0.04 | 0.03 (-6%)  |
| wuthering.pipeline.pages | 753 | 753 (+0%)  |
| wuthering.pipeline.total | 510 | 483 (-5%) ✅ |
| wuthering.stage.blocks | 130 | 127 (-3%)  |
| wuthering.stage.images | 0.37 | 0.33 (-11%)  |
| wuthering.stage.paginate | 1.15 | 1.05 (-8%)  |
| wuthering.stage.parse | 61.4 | 60.6 (-1%)  |
| wuthering.stage.picture | 17.2 | 17.2 (+0%)  |
| wuthering.stage.read | 56.4 | 55.0 (-2%)  |
| wuthering.stage.typeset | 205 | 187 (-9%) ✅ |
