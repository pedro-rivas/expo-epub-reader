# Benchmark · compute

- Platform: android 34 (device emulator-5554) · JS dev mode: false
- Variants: legacy, legacy+builderReuse, legacy+styleCache, legacy+fontResolved, legacy+archiveCentral, legacy+parserSax · iterations: 6 (+1 warm-up) · phases: open,pipeline,search
- Cells: median over iterations (Δ% vs legacy); ✅/❌ = better/worse by >5%, non-overlapping ranges and >0.5 absolute
- Noise filter: runs with control workload >50% above the fastest (22.6 ms) excluded · clean runs used: legacy 1/6 · legacy+builderReuse 6/6 · legacy+styleCache 1/6 · legacy+fontResolved 1/6 · legacy+archiveCentral 1/6 · legacy+parserSax 1/6
- Layout validity (page/CFI fingerprints equal baseline): legacy valid · legacy+builderReuse valid · legacy+styleCache valid · legacy+fontResolved valid · legacy+archiveCentral valid · legacy+parserSax valid

| metric | legacy | legacy+builderReuse | legacy+styleCache | legacy+fontResolved | legacy+archiveCentral | legacy+parserSax |
|---|---:|---:|---:|---:|---:|---:|
| alice.open.index | 0.32 | 1.24 (+293%)  | 0.38 (+21%)  | 0.26 (-19%)  | 0.36 (+15%)  | 0.38 (+21%)  |
| alice.open.ms | 32.8 | 145 (+340%) ❌ | 45.6 (+39%) ❌ | 29.9 (-9%) ✅ | 30.0 (-9%) ✅ | 30.7 (-6%) ✅ |
| alice.open.nav | 28.3 | 130 (+361%) ❌ | 39.6 (+40%) ❌ | 25.2 (-11%) ✅ | 25.2 (-11%) ✅ | 26.3 (-7%) ✅ |
| alice.open.opf | 4.21 | 12.6 (+200%) ❌ | 5.51 (+31%) ❌ | 4.35 (+3%)  | 4.36 (+4%)  | 4.00 (-5%)  |
| alice.pipeline.chapterMax | 22.4 | 96.7 (+332%) ❌ | 26.5 (+19%) ❌ | 19.6 (-12%) ✅ | 17.6 (-21%) ✅ | 17.6 (-21%) ✅ |
| alice.pipeline.chapterP50 | 16.1 | 63.7 (+296%) ❌ | 16.8 (+4%)  | 15.6 (-3%)  | 14.7 (-8%) ✅ | 15.2 (-5%) ✅ |
| alice.pipeline.chapterP95 | 20.1 | 92.8 (+361%) ❌ | 22.7 (+13%) ❌ | 18.3 (-9%) ✅ | 17.5 (-13%) ✅ | 17.4 (-14%) ✅ |
| alice.pipeline.charsPerMs | 1958 | 498 (-75%) ❌ | 1567 (-20%) ❌ | 1913 (-2%)  | 1974 (+1%)  | 1898 (-3%)  |
| alice.pipeline.gcCount | 18.0 | 18.0 (+0%)  | 18.0 (+0%)  | 18.0 (+0%)  | 16.0 (-11%) ✅ | 15.0 (-17%) ✅ |
| alice.pipeline.gcMs | 11.9 | 40.3 (+240%) ❌ | 12.2 (+3%)  | 9.29 (-22%) ✅ | 9.47 (-20%) ✅ | 9.52 (-20%) ✅ |
| alice.pipeline.heapPeakMB | 40.0 | 32.0 (-20%) ✅ | 40.0 (+0%)  | 28.0 (-30%) ✅ | 40.0 (+0%)  | 36.0 (-10%) ✅ |
| alice.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  |
| alice.pipeline.liveParagraphsPeak | 277 | 277 (+0%)  | 277 (+0%)  | 277 (+0%)  | 277 (+0%)  | 277 (+0%)  |
| alice.pipeline.pageDrawP50 | 0.03 | 0.12 (+316%)  | 0.03 (+4%)  | 0.03 (-0%)  | 0.03 (-3%)  | 0.03 (+4%)  |
| alice.pipeline.pageDrawP95 | 0.06 | 0.31 (+412%)  | 0.06 (+8%)  | 0.08 (+35%)  | 0.06 (-5%)  | 0.06 (+8%)  |
| alice.pipeline.pages | 232 | 232 (+0%)  | 232 (+0%)  | 232 (+0%)  | 232 (+0%)  | 232 (+0%)  |
| alice.pipeline.total | 229 | 930 (+307%) ❌ | 240 (+5%) ❌ | 220 (-4%)  | 207 (-10%) ✅ | 214 (-6%) ✅ |
| alice.stage.blocks | 46.9 | 192 (+310%) ❌ | 40.5 (-14%) ✅ | 42.5 (-9%) ✅ | 37.7 (-20%) ✅ | 42.6 (-9%) ✅ |
| alice.stage.images | 7.45 | 27.7 (+272%) ❌ | 7.42 (-0%)  | 6.97 (-6%)  | 2.82 (-62%) ✅ | 4.67 (-37%) ✅ |
| alice.stage.paginate | 0.65 | 2.62 (+301%) ❌ | 0.61 (-6%)  | 0.70 (+7%)  | 0.72 (+10%)  | 0.70 (+6%)  |
| alice.stage.parse | 47.1 | 219 (+365%) ❌ | 47.4 (+1%)  | 44.6 (-5%) ✅ | 45.8 (-3%)  | 38.6 (-18%) ✅ |
| alice.stage.picture | 9.70 | 33.3 (+244%) ❌ | 7.54 (-22%) ✅ | 8.00 (-17%) ✅ | 7.06 (-27%) ✅ | 7.74 (-20%) ✅ |
| alice.stage.read | 18.4 | 63.8 (+246%) ❌ | 18.5 (+0%)  | 18.0 (-3%)  | 16.6 (-10%) ✅ | 18.4 (-0%)  |
| alice.stage.typeset | 84.2 | 331 (+293%) ❌ | 105 (+25%) ❌ | 86.2 (+2%)  | 83.5 (-1%)  | 86.9 (+3%)  |
| crime.open.index | 0.20 | 1.10 (+452%)  | 0.26 (+33%)  | 0.19 (-6%)  | 0.26 (+31%)  | 0.34 (+69%)  |
| crime.open.ms | 11.0 | 53.6 (+389%) ❌ | 16.9 (+54%) ❌ | 10.8 (-1%)  | 11.5 (+4%)  | 11.8 (+7%) ❌ |
| crime.open.nav | 6.56 | 33.6 (+412%) ❌ | 10.4 (+59%) ❌ | 7.10 (+8%) ❌ | 7.56 (+15%) ❌ | 7.66 (+17%) ❌ |
| crime.open.opf | 4.20 | 16.7 (+298%) ❌ | 6.20 (+48%) ❌ | 3.52 (-16%) ✅ | 3.62 (-14%) ✅ | 3.75 (-11%)  |
| crime.pipeline.chapterMax | 39.9 | 187 (+368%) ❌ | 38.7 (-3%)  | 40.0 (+0%)  | 43.6 (+9%) ❌ | 40.3 (+1%)  |
| crime.pipeline.chapterP50 | 22.7 | 95.4 (+320%) ❌ | 24.0 (+6%) ❌ | 22.8 (+1%)  | 23.2 (+2%)  | 24.0 (+5%) ❌ |
| crime.pipeline.chapterP95 | 36.3 | 164 (+351%) ❌ | 35.7 (-2%)  | 34.1 (-6%) ✅ | 36.8 (+1%)  | 37.0 (+2%)  |
| crime.pipeline.charsPerMs | 2619 | 654 (-75%) ❌ | 2647 (+1%)  | 2834 (+8%) ✅ | 2634 (+1%)  | 2617 (-0%)  |
| crime.pipeline.gcCount | 91.0 | 89.5 (-2%)  | 90.0 (-1%)  | 91.0 (+0%)  | 91.0 (+0%)  | 82.0 (-10%) ✅ |
| crime.pipeline.gcMs | 40.9 | 141 (+245%) ❌ | 44.5 (+9%) ❌ | 36.0 (-12%) ✅ | 40.2 (-2%)  | 39.7 (-3%)  |
| crime.pipeline.heapPeakMB | 40.0 | 26.0 (-35%) ✅ | 40.0 (+0%)  | 20.0 (-50%) ✅ | 40.0 (+0%)  | 40.0 (+0%)  |
| crime.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  |
| crime.pipeline.liveParagraphsPeak | 483 | 483 (+0%)  | 483 (+0%)  | 483 (+0%)  | 483 (+0%)  | 483 (+0%)  |
| crime.pipeline.pageDrawP50 | 0.03 | 0.12 (+314%)  | 0.03 (+5%)  | 0.03 (-8%)  | 0.03 (+0%)  | 0.03 (-2%)  |
| crime.pipeline.pageDrawP95 | 0.06 | 0.31 (+452%)  | 0.06 (+15%)  | 0.05 (-7%)  | 0.06 (+4%)  | 0.06 (+5%)  |
| crime.pipeline.pages | 1314 | 1314 (+0%)  | 1314 (+0%)  | 1314 (+0%)  | 1314 (+0%)  | 1314 (+0%)  |
| crime.pipeline.total | 1037 | 4420 (+326%) ❌ | 1060 (+2%)  | 986 (-5%)  | 1036 (-0%)  | 1066 (+3%)  |
| crime.search.hits | 12536 | 12536 (+0%)  | 12536 (+0%)  | 12536 (+0%)  | 12536 (+0%)  | 12536 (+0%)  |
| crime.search.ms | 733 | 3572 (+388%) ❌ | 742 (+1%)  | 715 (-2%)  | 715 (-2%)  | 737 (+1%)  |
| crime.stage.blocks | 262 | 1234 (+371%) ❌ | 272 (+4%)  | 250 (-5%)  | 258 (-2%)  | 263 (+0%)  |
| crime.stage.images | 2.25 | 3.98 (+77%)  | 0.96 (-58%) ✅ | 1.09 (-51%) ✅ | 1.31 (-42%) ✅ | 0.91 (-60%) ✅ |
| crime.stage.paginate | 2.85 | 12.7 (+346%) ❌ | 3.11 (+9%)  | 2.56 (-10%)  | 2.92 (+2%)  | 2.64 (-7%)  |
| crime.stage.parse | 117 | 498 (+326%) ❌ | 125 (+7%) ❌ | 120 (+3%)  | 124 (+6%) ❌ | 144 (+23%) ❌ |
| crime.stage.picture | 41.9 | 197 (+369%) ❌ | 44.7 (+7%) ❌ | 38.7 (-8%) ✅ | 42.3 (+1%)  | 42.2 (+1%)  |
| crime.stage.read | 98.6 | 314 (+219%) ❌ | 102 (+3%)  | 98.4 (-0%)  | 95.6 (-3%)  | 97.5 (-1%)  |
| crime.stage.typeset | 437 | 1751 (+300%) ❌ | 433 (-1%)  | 404 (-8%) ✅ | 435 (-1%)  | 438 (+0%)  |
| env.calibrationMs | 22.6 | 138 (+512%)  | 27.2 (+20%)  | 22.8 (+1%)  | 23.6 (+4%)  | 23.3 (+3%)  |
| native.graphicsAfter_openMB | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| native.graphicsAfter_pipelineMB | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| native.graphicsAfter_searchMB | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| native.pssAfter_openMB | 178 | 160 (-10%) ✅ | 175 (-2%)  | 160 (-10%) ✅ | 166 (-7%) ✅ | 182 (+2%)  |
| native.pssAfter_pipelineMB | 234 | 222 (-5%)  | 232 (-1%)  | 218 (-7%) ✅ | 234 (+0%)  | 237 (+2%)  |
| native.pssAfter_searchMB | 174 | 201 (+15%)  | 175 (+1%)  | 165 (-5%) ✅ | 215 (+23%) ❌ | 179 (+3%)  |
| wuthering.open.index | 0.18 | 0.56 (+204%)  | 0.33 (+81%)  | 0.16 (-14%)  | 0.24 (+31%)  | 0.76 (+315%) ❌ |
| wuthering.open.ms | 7.22 | 28.9 (+300%) ❌ | 15.8 (+119%) ❌ | 8.77 (+22%) ❌ | 7.93 (+10%) ❌ | 7.33 (+2%)  |
| wuthering.open.nav | 3.66 | 13.5 (+269%)  | 6.72 (+83%) ❌ | 3.99 (+9%)  | 3.36 (-8%)  | 3.52 (-4%)  |
| wuthering.open.opf | 3.35 | 15.2 (+355%) ❌ | 8.68 (+159%) ❌ | 4.60 (+37%) ❌ | 4.31 (+29%) ❌ | 3.03 (-10%)  |
| wuthering.pipeline.chapterMax | 36.9 | 158 (+327%) ❌ | 34.1 (-8%) ✅ | 45.4 (+23%) ❌ | 33.9 (-8%) ✅ | 34.0 (-8%) ✅ |
| wuthering.pipeline.chapterP50 | 15.5 | 62.1 (+300%) ❌ | 15.3 (-1%)  | 15.0 (-4%)  | 14.3 (-8%) ✅ | 15.6 (+1%)  |
| wuthering.pipeline.chapterP95 | 30.8 | 140 (+354%) ❌ | 29.6 (-4%)  | 30.9 (+1%)  | 27.8 (-10%) ✅ | 30.7 (-0%)  |
| wuthering.pipeline.charsPerMs | 2725 | 699 (-74%) ❌ | 2779 (+2%)  | 2704 (-1%)  | 2869 (+5%) ✅ | 2777 (+2%)  |
| wuthering.pipeline.gcCount | 50.0 | 50.5 (+1%)  | 50.0 (+0%)  | 52.0 (+4%)  | 50.0 (+0%)  | 46.0 (-8%) ✅ |
| wuthering.pipeline.gcMs | 22.6 | 87.2 (+285%) ❌ | 21.9 (-3%)  | 19.7 (-13%) ✅ | 19.7 (-13%) ✅ | 20.8 (-8%) ✅ |
| wuthering.pipeline.heapPeakMB | 40.0 | 30.0 (-25%) ✅ | 40.0 (+0%)  | 24.0 (-40%) ✅ | 40.0 (+0%)  | 40.0 (+0%)  |
| wuthering.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  |
| wuthering.pipeline.liveParagraphsPeak | 304 | 304 (+0%)  | 304 (+0%)  | 304 (+0%)  | 304 (+0%)  | 304 (+0%)  |
| wuthering.pipeline.pageDrawP50 | 0.03 | 0.10 (+270%)  | 0.03 (+3%)  | 0.03 (-3%)  | 0.03 (-0%)  | 0.03 (+6%)  |
| wuthering.pipeline.pageDrawP95 | 0.05 | 0.28 (+450%)  | 0.05 (+7%)  | 0.05 (-5%)  | 0.05 (-2%)  | 0.05 (+3%)  |
| wuthering.pipeline.pages | 753 | 753 (+0%)  | 753 (+0%)  | 753 (+0%)  | 753 (+0%)  | 753 (+0%)  |
| wuthering.pipeline.total | 576 | 2388 (+314%) ❌ | 568 (-1%)  | 582 (+1%)  | 547 (-5%) ✅ | 577 (+0%)  |
| wuthering.stage.blocks | 138 | 632 (+357%) ❌ | 141 (+2%)  | 142 (+3%)  | 131 (-5%) ✅ | 139 (+0%)  |
| wuthering.stage.images | 0.61 | 2.04 (+232%) ❌ | 0.64 (+4%)  | 0.55 (-10%)  | 0.42 (-32%)  | 0.53 (-14%)  |
| wuthering.stage.paginate | 1.60 | 6.80 (+326%) ❌ | 1.44 (-9%)  | 1.42 (-11%)  | 1.39 (-13%)  | 1.60 (+1%)  |
| wuthering.stage.parse | 70.1 | 291 (+315%) ❌ | 65.8 (-6%) ✅ | 73.4 (+5%)  | 67.1 (-4%)  | 76.3 (+9%) ❌ |
| wuthering.stage.picture | 23.5 | 101 (+331%) ❌ | 23.0 (-2%)  | 21.7 (-8%) ✅ | 22.2 (-5%) ✅ | 23.9 (+2%)  |
| wuthering.stage.read | 61.5 | 197 (+221%) ❌ | 60.4 (-2%)  | 62.9 (+2%)  | 57.9 (-6%) ✅ | 59.1 (-4%)  |
| wuthering.stage.typeset | 242 | 946 (+291%) ❌ | 237 (-2%)  | 244 (+1%)  | 230 (-5%) ✅ | 238 (-2%)  |
