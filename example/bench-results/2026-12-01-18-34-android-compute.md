# Benchmark · compute

- Platform: android 34 (device emulator-5554) · JS dev mode: false
- Variants: legacy, legacy+builderReuse, legacy+styleCache, legacy+fontResolved, legacy+archiveCentral, legacy+parserSax · iterations: 6 (+1 warm-up) · phases: open,pipeline,search
- Cells: median over iterations (Δ% vs legacy); ✅/❌ = better/worse by >5%, non-overlapping ranges and >0.5 absolute
- Noise filter: runs with control workload >50% above the fastest (21.9 ms) excluded · clean runs used: legacy 6/6 · legacy+builderReuse 6/6 · legacy+styleCache 6/6 · legacy+fontResolved 6/6 · legacy+archiveCentral 6/6 · legacy+parserSax 6/6
- Layout validity (page/CFI fingerprints equal baseline): legacy valid · legacy+builderReuse valid · legacy+styleCache valid · legacy+fontResolved valid · legacy+archiveCentral valid · legacy+parserSax valid

| metric | legacy | legacy+builderReuse | legacy+styleCache | legacy+fontResolved | legacy+archiveCentral | legacy+parserSax |
|---|---:|---:|---:|---:|---:|---:|
| alice.open.index | 0.28 | 0.28 (+1%)  | 0.28 (-0%)  | 0.36 (+30%)  | 0.36 (+29%)  | 0.27 (-3%)  |
| alice.open.ms | 28.8 | 28.4 (-2%)  | 28.1 (-2%)  | 28.3 (-2%)  | 27.5 (-5%)  | 28.0 (-3%)  |
| alice.open.nav | 24.6 | 24.0 (-2%)  | 24.0 (-2%)  | 24.1 (-2%)  | 23.3 (-5%)  | 24.0 (-3%)  |
| alice.open.opf | 3.77 | 4.07 (+8%)  | 3.76 (-0%)  | 3.99 (+6%)  | 3.84 (+2%)  | 3.83 (+2%)  |
| alice.pipeline.chapterMax | 19.2 | 17.4 (-10%)  | 18.5 (-4%)  | 18.2 (-5%)  | 17.7 (-8%)  | 14.8 (-23%)  |
| alice.pipeline.chapterP50 | 13.9 | 12.8 (-8%)  | 13.1 (-6%)  | 14.3 (+3%)  | 13.3 (-4%)  | 12.5 (-10%)  |
| alice.pipeline.chapterP95 | 17.5 | 16.0 (-8%)  | 17.2 (-2%)  | 17.3 (-1%)  | 15.9 (-9%)  | 14.5 (-17%)  |
| alice.pipeline.charsPerMs | 2226 | 2417 (+9%)  | 2439 (+10%)  | 2225 (-0%)  | 2289 (+3%)  | 2386 (+7%)  |
| alice.pipeline.gcCount | 18.0 | 17.5 (-3%)  | 17.5 (-3%)  | 18.0 (+0%)  | 17.0 (-6%)  | 15.0 (-17%) ✅ |
| alice.pipeline.gcMs | 9.50 | 7.85 (-17%)  | 8.30 (-13%)  | 8.86 (-7%)  | 7.75 (-18%)  | 6.74 (-29%) ✅ |
| alice.pipeline.heapPeakMB | 38.0 | 38.0 (+0%)  | 38.0 (+0%)  | 36.0 (-5%)  | 38.0 (+0%)  | 34.0 (-11%)  |
| alice.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  |
| alice.pipeline.liveParagraphsPeak | 277 | 277 (+0%)  | 277 (+0%)  | 277 (+0%)  | 277 (+0%)  | 277 (+0%)  |
| alice.pipeline.pageDrawP50 | 0.02 | 0.02 (+2%)  | 0.02 (-2%)  | 0.02 (+3%)  | 0.02 (-2%)  | 0.02 (-8%)  |
| alice.pipeline.pageDrawP95 | 0.05 | 0.04 (-13%)  | 0.04 (-11%)  | 0.04 (-8%)  | 0.04 (-14%)  | 0.04 (-22%)  |
| alice.pipeline.pages | 232 | 232 (+0%)  | 232 (+0%)  | 232 (+0%)  | 232 (+0%)  | 232 (+0%)  |
| alice.pipeline.total | 200 | 186 (-7%)  | 192 (-4%)  | 203 (+2%)  | 188 (-6%)  | 179 (-10%)  |
| alice.stage.blocks | 39.0 | 38.1 (-2%)  | 38.3 (-2%)  | 39.7 (+2%)  | 38.0 (-2%)  | 37.6 (-3%)  |
| alice.stage.images | 4.78 | 4.72 (-1%)  | 4.20 (-12%)  | 4.75 (-1%)  | 2.11 (-56%)  | 4.46 (-7%)  |
| alice.stage.paginate | 0.49 | 0.47 (-6%)  | 0.49 (-2%)  | 0.49 (-1%)  | 0.52 (+5%)  | 0.44 (-12%)  |
| alice.stage.parse | 44.5 | 42.8 (-4%)  | 44.5 (+0%)  | 45.6 (+2%)  | 43.6 (-2%)  | 33.6 (-25%) ✅ |
| alice.stage.picture | 5.98 | 6.46 (+8%)  | 6.65 (+11%)  | 6.22 (+4%)  | 6.04 (+1%)  | 5.24 (-12%)  |
| alice.stage.read | 17.2 | 16.5 (-4%)  | 17.3 (+0%)  | 17.7 (+3%)  | 16.1 (-6%)  | 16.3 (-5%)  |
| alice.stage.typeset | 74.1 | 68.2 (-8%)  | 67.6 (-9%)  | 74.1 (+0%)  | 72.1 (-3%)  | 69.1 (-7%)  |
| crime.open.index | 0.19 | 0.18 (-3%)  | 0.19 (+3%)  | 0.18 (-5%)  | 0.28 (+51%)  | 0.19 (-1%)  |
| crime.open.ms | 10.6 | 10.9 (+4%)  | 10.5 (-1%)  | 10.2 (-4%)  | 10.4 (-2%)  | 10.1 (-4%)  |
| crime.open.nav | 6.46 | 7.14 (+11%)  | 6.32 (-2%)  | 6.47 (+0%)  | 6.60 (+2%)  | 6.39 (-1%)  |
| crime.open.opf | 4.10 | 3.61 (-12%)  | 3.99 (-3%)  | 3.42 (-17%)  | 3.44 (-16%)  | 3.51 (-14%)  |
| crime.pipeline.chapterMax | 36.1 | 33.5 (-7%)  | 34.3 (-5%)  | 34.4 (-5%)  | 34.5 (-4%)  | 34.8 (-4%)  |
| crime.pipeline.chapterP50 | 20.6 | 19.7 (-4%)  | 20.3 (-2%)  | 19.9 (-4%)  | 20.1 (-3%)  | 21.3 (+3%)  |
| crime.pipeline.chapterP95 | 32.2 | 29.9 (-7%)  | 30.5 (-5%)  | 29.9 (-7%)  | 30.6 (-5%)  | 31.2 (-3%)  |
| crime.pipeline.charsPerMs | 3099 | 3350 (+8%)  | 3261 (+5%)  | 3362 (+8%)  | 3235 (+4%)  | 3176 (+2%)  |
| crime.pipeline.gcCount | 90.0 | 89.0 (-1%)  | 90.5 (+1%)  | 91.0 (+1%)  | 90.5 (+1%)  | 82.0 (-9%) ✅ |
| crime.pipeline.gcMs | 32.6 | 29.8 (-9%)  | 29.0 (-11%)  | 27.1 (-17%)  | 28.7 (-12%)  | 30.3 (-7%)  |
| crime.pipeline.heapPeakMB | 40.0 | 40.0 (+0%)  | 40.0 (+0%)  | 40.0 (+0%)  | 40.0 (+0%)  | 40.0 (+0%)  |
| crime.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  |
| crime.pipeline.liveParagraphsPeak | 483 | 483 (+0%)  | 483 (+0%)  | 483 (+0%)  | 483 (+0%)  | 483 (+0%)  |
| crime.pipeline.pageDrawP50 | 0.02 | 0.02 (-1%)  | 0.02 (-7%)  | 0.02 (-9%)  | 0.02 (-7%)  | 0.02 (-1%)  |
| crime.pipeline.pageDrawP95 | 0.05 | 0.04 (-4%)  | 0.04 (-14%)  | 0.04 (-16%)  | 0.04 (-12%)  | 0.04 (-5%)  |
| crime.pipeline.pages | 1314 | 1314 (+0%)  | 1314 (+0%)  | 1314 (+0%)  | 1314 (+0%)  | 1314 (+0%)  |
| crime.pipeline.total | 915 | 873 (-5%)  | 884 (-3%)  | 862 (-6%)  | 888 (-3%)  | 924 (+1%)  |
| crime.search.hits | 12536 | 12536 (+0%)  | 12536 (+0%)  | 12536 (+0%)  | 12536 (+0%)  | 12536 (+0%)  |
| crime.search.ms | 655 | 630 (-4%)  | 641 (-2%)  | 627 (-4%)  | 637 (-3%)  | 668 (+2%)  |
| crime.stage.blocks | 243 | 239 (-2%)  | 239 (-2%)  | 235 (-3%)  | 236 (-3%)  | 241 (-1%)  |
| crime.stage.images | 0.69 | 0.66 (-4%)  | 0.71 (+4%)  | 0.55 (-20%)  | 0.64 (-7%)  | 0.62 (-9%)  |
| crime.stage.paginate | 2.20 | 2.08 (-5%)  | 1.90 (-14%)  | 1.90 (-13%)  | 1.98 (-10%)  | 2.07 (-6%)  |
| crime.stage.parse | 111 | 109 (-2%)  | 106 (-4%)  | 107 (-3%)  | 109 (-2%)  | 130 (+17%) ❌ |
| crime.stage.picture | 34.8 | 34.1 (-2%)  | 32.4 (-7%)  | 30.7 (-12%)  | 31.8 (-9%)  | 33.9 (-3%)  |
| crime.stage.read | 89.7 | 88.5 (-1%)  | 87.5 (-2%)  | 87.7 (-2%)  | 86.4 (-4%)  | 87.4 (-3%)  |
| crime.stage.typeset | 370 | 342 (-8%)  | 351 (-5%)  | 341 (-8%)  | 354 (-4%)  | 361 (-2%)  |
| env.calibrationMs | 23.1 | 23.0 (-0%)  | 23.0 (-0%)  | 23.0 (-0%)  | 23.0 (-0%)  | 23.1 (-0%)  |
| native.graphicsAfter_openMB | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| native.graphicsAfter_pipelineMB | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| native.graphicsAfter_searchMB | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| native.pssAfter_openMB | 194 | 177 (-9%)  | 262 (+35%)  | 212 (+9%)  | 178 (-8%)  | 182 (-6%)  |
| native.pssAfter_pipelineMB | 243 | 277 (+14%)  | 240 (-1%)  | 243 (+0%)  | 243 (-0%)  | 243 (+0%)  |
| native.pssAfter_searchMB | 172 | 265 (+54%) ❌ | 210 (+22%)  | 175 (+2%)  | 179 (+4%)  | 192 (+11%)  |
| wuthering.open.index | 0.17 | 0.18 (+5%)  | 0.16 (-8%)  | 0.16 (-8%)  | 0.23 (+35%)  | 0.16 (-5%)  |
| wuthering.open.ms | 7.00 | 7.34 (+5%)  | 6.68 (-5%)  | 7.42 (+6%)  | 7.06 (+1%)  | 7.33 (+5%)  |
| wuthering.open.nav | 3.33 | 3.25 (-2%)  | 3.34 (+0%)  | 3.85 (+16%)  | 3.11 (-7%)  | 3.41 (+3%)  |
| wuthering.open.opf | 3.24 | 3.93 (+21%)  | 3.19 (-2%)  | 3.31 (+2%)  | 3.75 (+16%)  | 3.27 (+1%)  |
| wuthering.pipeline.chapterMax | 32.6 | 30.4 (-7%)  | 29.1 (-11%)  | 29.0 (-11%)  | 29.7 (-9%)  | 30.2 (-7%)  |
| wuthering.pipeline.chapterP50 | 13.6 | 13.8 (+2%)  | 13.3 (-2%)  | 13.0 (-4%)  | 13.1 (-4%)  | 13.6 (+0%)  |
| wuthering.pipeline.chapterP95 | 26.8 | 26.6 (-1%)  | 25.5 (-5%)  | 25.8 (-4%)  | 26.9 (+0%)  | 26.9 (+1%)  |
| wuthering.pipeline.charsPerMs | 3111 | 3242 (+4%)  | 3372 (+8%)  | 3353 (+8%)  | 3263 (+5%)  | 3241 (+4%)  |
| wuthering.pipeline.gcCount | 50.0 | 50.5 (+1%)  | 51.0 (+2%)  | 51.0 (+2%)  | 51.0 (+2%)  | 46.0 (-8%) ✅ |
| wuthering.pipeline.gcMs | 18.8 | 20.2 (+8%)  | 14.8 (-21%)  | 16.3 (-13%)  | 16.4 (-13%)  | 16.9 (-10%)  |
| wuthering.pipeline.heapPeakMB | 40.0 | 40.0 (+0%)  | 40.0 (+0%)  | 40.0 (+0%)  | 40.0 (+0%)  | 40.0 (+0%)  |
| wuthering.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  |
| wuthering.pipeline.liveParagraphsPeak | 304 | 304 (+0%)  | 304 (+0%)  | 304 (+0%)  | 304 (+0%)  | 304 (+0%)  |
| wuthering.pipeline.pageDrawP50 | 0.02 | 0.02 (+8%)  | 0.02 (-7%)  | 0.02 (-3%)  | 0.02 (-3%)  | 0.02 (-2%)  |
| wuthering.pipeline.pageDrawP95 | 0.04 | 0.04 (+4%)  | 0.03 (-14%)  | 0.03 (-8%)  | 0.03 (-10%)  | 0.04 (-3%)  |
| wuthering.pipeline.pages | 753 | 753 (+0%)  | 753 (+0%)  | 753 (+0%)  | 753 (+0%)  | 753 (+0%)  |
| wuthering.pipeline.total | 522 | 507 (-3%)  | 485 (-7%)  | 490 (-6%)  | 500 (-4%)  | 510 (-2%)  |
| wuthering.stage.blocks | 133 | 131 (-1%)  | 126 (-5%)  | 129 (-3%)  | 128 (-4%)  | 130 (-2%)  |
| wuthering.stage.images | 0.41 | 0.42 (+2%)  | 0.32 (-20%)  | 0.36 (-11%)  | 0.35 (-14%)  | 0.36 (-12%)  |
| wuthering.stage.paginate | 1.15 | 1.17 (+2%)  | 1.04 (-9%)  | 1.10 (-4%)  | 1.10 (-4%)  | 1.24 (+8%)  |
| wuthering.stage.parse | 62.9 | 62.4 (-1%)  | 61.5 (-2%)  | 61.4 (-2%)  | 61.9 (-2%)  | 70.6 (+12%)  |
| wuthering.stage.picture | 18.4 | 20.2 (+9%)  | 17.1 (-7%)  | 17.4 (-6%)  | 17.3 (-6%)  | 18.1 (-2%)  |
| wuthering.stage.read | 57.7 | 55.8 (-3%)  | 55.6 (-4%)  | 55.0 (-5%)  | 55.3 (-4%)  | 55.8 (-3%)  |
| wuthering.stage.typeset | 212 | 204 (-4%)  | 196 (-8%)  | 197 (-7%)  | 202 (-5%)  | 204 (-4%)  |
