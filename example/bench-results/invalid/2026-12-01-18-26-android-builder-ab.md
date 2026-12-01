# Benchmark · builder-ab

- Platform: android 34 (device emulator-5554) · JS dev mode: false
- Variants: legacy, legacy+builderReuse · iterations: 4 (+1 warm-up) · phases: pipeline
- Cells: median over iterations (Δ% vs legacy); ✅/❌ = better/worse by >5%, non-overlapping ranges and >0.5 absolute
- Noise filter: runs with control workload >9800% above the fastest (24.5 ms) excluded · clean runs used: legacy 4/4 · legacy+builderReuse 4/4
- Layout validity (page/CFI fingerprints equal baseline): legacy valid · legacy+builderReuse valid

| metric | legacy | legacy+builderReuse |
|---|---:|---:|
| alice.pipeline.chapterMax | 91.5 | 87.7 (-4%)  |
| alice.pipeline.chapterP50 | 79.1 | 69.6 (-12%)  |
| alice.pipeline.chapterP95 | 90.2 | 85.9 (-5%)  |
| alice.pipeline.charsPerMs | 406 | 478 (+18%)  |
| alice.pipeline.gcCount | 17.0 | 18.0 (+6%)  |
| alice.pipeline.gcMs | 39.1 | 40.4 (+3%)  |
| alice.pipeline.heapPeakMB | 32.0 | 28.0 (-13%)  |
| alice.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  |
| alice.pipeline.liveParagraphsPeak | 277 | 277 (+0%)  |
| alice.pipeline.pageDrawP50 | 0.12 | 0.12 (+0%)  |
| alice.pipeline.pageDrawP95 | 0.28 | 0.28 (+3%)  |
| alice.pipeline.pages | 232 | 232 (+0%)  |
| alice.pipeline.total | 1079 | 974 (-10%)  |
| alice.stage.blocks | 237 | 207 (-13%)  |
| alice.stage.images | 24.7 | 25.3 (+3%)  |
| alice.stage.paginate | 3.05 | 2.95 (-3%)  |
| alice.stage.parse | 236 | 225 (-5%)  |
| alice.stage.picture | 36.1 | 34.3 (-5%)  |
| alice.stage.read | 69.8 | 68.4 (-2%)  |
| alice.stage.typeset | 406 | 345 (-15%)  |
| crime.pipeline.chapterMax | 209 | 181 (-13%)  |
| crime.pipeline.chapterP50 | 105 | 106 (+0%)  |
| crime.pipeline.chapterP95 | 169 | 163 (-4%)  |
| crime.pipeline.charsPerMs | 591 | 627 (+6%)  |
| crime.pipeline.gcCount | 89.5 | 90.0 (+1%)  |
| crime.pipeline.gcMs | 152 | 143 (-6%)  |
| crime.pipeline.heapPeakMB | 30.0 | 28.0 (-7%)  |
| crime.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  |
| crime.pipeline.liveParagraphsPeak | 483 | 483 (+0%)  |
| crime.pipeline.pageDrawP50 | 0.11 | 0.11 (-0%)  |
| crime.pipeline.pageDrawP95 | 0.28 | 0.28 (-3%)  |
| crime.pipeline.pages | 1314 | 1314 (+0%)  |
| crime.pipeline.total | 4743 | 4596 (-3%)  |
| crime.stage.blocks | 1363 | 1354 (-1%)  |
| crime.stage.images | 4.02 | 3.17 (-21%)  |
| crime.stage.paginate | 12.2 | 13.3 (+9%)  |
| crime.stage.parse | 543 | 536 (-1%)  |
| crime.stage.picture | 182 | 179 (-2%)  |
| crime.stage.read | 350 | 358 (+2%)  |
| crime.stage.typeset | 1939 | 1829 (-6%)  |
| env.calibrationMs | 153 | 162 (+6%)  |
| native.graphicsAfter_pipelineMB | 0.00 | 0.00 |
| native.pssAfter_pipelineMB | 190 | 232 (+22%) ❌ |
| wuthering.pipeline.chapterMax | 152 | 167 (+10%)  |
| wuthering.pipeline.chapterP50 | 66.0 | 65.4 (-1%)  |
| wuthering.pipeline.chapterP95 | 136 | 137 (+1%)  |
| wuthering.pipeline.charsPerMs | 611 | 604 (-1%)  |
| wuthering.pipeline.gcCount | 51.0 | 49.5 (-3%)  |
| wuthering.pipeline.gcMs | 81.8 | 77.9 (-5%)  |
| wuthering.pipeline.heapPeakMB | 32.0 | 28.0 (-13%)  |
| wuthering.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  |
| wuthering.pipeline.liveParagraphsPeak | 304 | 304 (+0%)  |
| wuthering.pipeline.pageDrawP50 | 0.11 | 0.12 (+6%)  |
| wuthering.pipeline.pageDrawP95 | 0.24 | 0.28 (+15%)  |
| wuthering.pipeline.pages | 753 | 753 (+0%)  |
| wuthering.pipeline.total | 2580 | 2650 (+3%)  |
| wuthering.stage.blocks | 719 | 742 (+3%)  |
| wuthering.stage.images | 2.20 | 2.49 (+13%)  |
| wuthering.stage.paginate | 7.44 | 7.27 (-2%)  |
| wuthering.stage.parse | 286 | 309 (+8%)  |
| wuthering.stage.picture | 98.5 | 105 (+7%)  |
| wuthering.stage.read | 212 | 213 (+1%)  |
| wuthering.stage.typeset | 1081 | 1093 (+1%)  |
