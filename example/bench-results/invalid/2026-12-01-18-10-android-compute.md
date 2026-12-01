# Benchmark · compute

- Platform: android 34 (device emulator-5554) · JS dev mode: false
- Variants: legacy, legacy+builderReuse, legacy+styleCache, legacy+fontResolved, legacy+archiveCentral, legacy+parserSax · iterations: 4 (+1 warm-up) · phases: open,pipeline,search
- Cells: median over iterations (Δ% vs legacy); ✅/❌ = better/worse by >5%, non-overlapping ranges and >0.5 absolute
- Noise filter: runs with control workload >25% above the fastest (12.2 ms) excluded · clean runs used: legacy 4/4 · legacy+builderReuse 1/4 · legacy+styleCache 4/4 · legacy+fontResolved 1/4 · legacy+archiveCentral 4/4 · legacy+parserSax 4/4
- Layout validity (page/CFI fingerprints equal baseline): legacy valid · legacy+builderReuse valid · legacy+styleCache valid · legacy+fontResolved valid · legacy+archiveCentral valid · legacy+parserSax valid

| metric | legacy | legacy+builderReuse | legacy+styleCache | legacy+fontResolved | legacy+archiveCentral | legacy+parserSax |
|---|---:|---:|---:|---:|---:|---:|
| alice.open.index | 0.34 | 0.47 (+38%)  | 0.32 (-5%)  | 1.20 (+255%) ❌ | 0.51 (+49%)  | 0.31 (-8%)  |
| alice.open.ms | 32.8 | 33.2 (+1%)  | 32.5 (-1%)  | 34.5 (+5%)  | 35.1 (+7%)  | 33.8 (+3%)  |
| alice.open.nav | 27.3 | 28.2 (+3%)  | 27.6 (+1%)  | 28.8 (+5%)  | 30.2 (+11%)  | 28.4 (+4%)  |
| alice.open.opf | 5.21 | 4.52 (-13%)  | 4.47 (-14%)  | 4.37 (-16%)  | 4.34 (-17%)  | 5.05 (-3%)  |
| alice.pipeline.chapterMax | 18.2 | 18.9 (+4%)  | 19.5 (+7%)  | 19.2 (+5%)  | 21.1 (+16%)  | 16.9 (-7%)  |
| alice.pipeline.chapterP50 | 14.2 | 15.7 (+11%)  | 14.7 (+3%)  | 16.6 (+17%) ❌ | 15.5 (+9%)  | 14.4 (+1%)  |
| alice.pipeline.chapterP95 | 16.9 | 17.9 (+6%)  | 18.0 (+6%)  | 18.8 (+11%)  | 19.6 (+16%)  | 16.3 (-4%)  |
| alice.pipeline.charsPerMs | 2162 | 2162 (+0%)  | 2082 (-4%)  | 1863 (-14%)  | 1872 (-13%)  | 2104 (-3%)  |
| alice.pipeline.gcCount | 18.0 | 18.0 (+0%)  | 18.0 (+0%)  | 18.0 (+0%)  | 17.0 (-6%)  | 15.5 (-14%) ✅ |
| alice.pipeline.gcMs | 9.27 | 11.1 (+20%)  | 10.3 (+11%)  | 13.5 (+46%)  | 11.2 (+21%)  | 9.06 (-2%)  |
| alice.pipeline.heapPeakMB | 40.0 | 40.0 (+0%)  | 40.0 (+0%)  | 44.0 (+10%)  | 36.0 (-10%)  | 40.0 (+0%)  |
| alice.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  |
| alice.pipeline.liveParagraphsPeak | 277 | 277 (+0%)  | 277 (+0%)  | 277 (+0%)  | 277 (+0%)  | 277 (+0%)  |
| alice.pipeline.pageDrawP50 | 0.02 | 0.03 (+10%)  | 0.03 (+13%)  | 0.03 (+41%)  | 0.03 (+25%)  | 0.02 (+7%)  |
| alice.pipeline.pageDrawP95 | 0.05 | 0.06 (+24%)  | 0.06 (+22%)  | 0.09 (+99%)  | 0.06 (+29%)  | 0.05 (+16%)  |
| alice.pipeline.pages | 232 | 232 (+0%)  | 232 (+0%)  | 232 (+0%)  | 232 (+0%)  | 232 (+0%)  |
| alice.pipeline.total | 201 | 214 (+6%)  | 208 (+4%)  | 229 (+14%) ❌ | 220 (+10%)  | 200 (-1%)  |
| alice.stage.blocks | 38.3 | 43.3 (+13%) ❌ | 39.4 (+3%)  | 39.9 (+4%)  | 39.9 (+4%)  | 39.6 (+3%)  |
| alice.stage.images | 5.23 | 7.08 (+35%)  | 5.13 (-2%)  | 6.22 (+19%)  | 4.67 (-11%)  | 4.89 (-6%)  |
| alice.stage.paginate | 0.51 | 0.77 (+50%)  | 0.54 (+6%)  | 1.76 (+244%) ❌ | 0.58 (+14%)  | 0.57 (+12%)  |
| alice.stage.parse | 42.5 | 48.1 (+13%)  | 44.9 (+6%)  | 49.3 (+16%) ❌ | 47.6 (+12%)  | 36.3 (-15%)  |
| alice.stage.picture | 6.42 | 6.78 (+6%)  | 6.83 (+6%)  | 9.61 (+50%)  | 8.96 (+40%)  | 7.39 (+15%)  |
| alice.stage.read | 17.2 | 20.0 (+16%) ❌ | 18.0 (+4%)  | 19.1 (+11%) ❌ | 17.0 (-2%)  | 18.0 (+5%)  |
| alice.stage.typeset | 76.6 | 76.3 (-0%)  | 79.2 (+3%)  | 88.5 (+16%)  | 88.5 (+16%)  | 78.5 (+3%)  |
| crime.open.index | 0.24 | 0.22 (-8%)  | 0.22 (-7%)  | 0.38 (+60%)  | 0.33 (+40%)  | 0.20 (-15%)  |
| crime.open.ms | 11.3 | 12.8 (+13%)  | 12.3 (+8%)  | 17.4 (+53%) ❌ | 11.3 (+0%)  | 10.7 (-6%)  |
| crime.open.nav | 6.87 | 7.51 (+9%)  | 7.50 (+9%)  | 6.33 (-8%)  | 7.01 (+2%)  | 6.53 (-5%)  |
| crime.open.opf | 4.10 | 5.00 (+22%)  | 4.26 (+4%)  | 10.6 (+158%) ❌ | 4.17 (+2%)  | 3.90 (-5%)  |
| crime.pipeline.chapterMax | 35.3 | 36.8 (+4%)  | 39.7 (+12%)  | 37.3 (+6%)  | 39.9 (+13%)  | 38.3 (+9%)  |
| crime.pipeline.chapterP50 | 20.2 | 22.2 (+10%) ❌ | 22.3 (+10%)  | 23.2 (+15%) ❌ | 23.0 (+14%)  | 22.7 (+12%)  |
| crime.pipeline.chapterP95 | 32.2 | 34.7 (+8%) ❌ | 35.0 (+9%)  | 36.0 (+12%) ❌ | 35.7 (+11%)  | 34.1 (+6%)  |
| crime.pipeline.charsPerMs | 3053 | 2838 (-7%) ❌ | 2807 (-8%) ❌ | 2787 (-9%) ❌ | 2682 (-12%)  | 2816 (-8%)  |
| crime.pipeline.gcCount | 90.5 | 90.0 (-1%)  | 90.0 (-1%)  | 91.0 (+1%)  | 90.0 (-1%)  | 82.0 (-9%) ✅ |
| crime.pipeline.gcMs | 34.7 | 37.5 (+8%)  | 39.7 (+14%)  | 45.9 (+32%) ❌ | 42.2 (+22%)  | 37.2 (+7%)  |
| crime.pipeline.heapPeakMB | 40.0 | 40.0 (+0%)  | 40.0 (+0%)  | 40.0 (+0%)  | 40.0 (+0%)  | 40.0 (+0%)  |
| crime.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  |
| crime.pipeline.liveParagraphsPeak | 483 | 483 (+0%)  | 483 (+0%)  | 483 (+0%)  | 483 (+0%)  | 483 (+0%)  |
| crime.pipeline.pageDrawP50 | 0.02 | 0.03 (+20%)  | 0.03 (+11%)  | 0.03 (+18%)  | 0.03 (+16%)  | 0.03 (+10%)  |
| crime.pipeline.pageDrawP95 | 0.04 | 0.05 (+17%)  | 0.05 (+19%)  | 0.06 (+28%)  | 0.05 (+22%)  | 0.05 (+14%)  |
| crime.pipeline.pages | 1314 | 1314 (+0%)  | 1314 (+0%)  | 1314 (+0%)  | 1314 (+0%)  | 1314 (+0%)  |
| crime.pipeline.total | 911 | 989 (+9%) ❌ | 993 (+9%) ❌ | 1002 (+10%) ❌ | 1011 (+11%)  | 999 (+10%)  |
| crime.search.hits | 12536 | 12536 (+0%)  | 12536 (+0%)  | 12536 (+0%)  | 12536 (+0%)  | 12536 (+0%)  |
| crime.search.ms | 636 | 728 (+15%) ❌ | 698 (+10%) ❌ | 647 (+2%)  | 679 (+7%)  | 699 (+10%)  |
| crime.stage.blocks | 236 | 254 (+8%) ❌ | 253 (+7%) ❌ | 254 (+7%) ❌ | 255 (+8%)  | 252 (+7%)  |
| crime.stage.images | 0.69 | 0.76 (+10%)  | 0.80 (+17%)  | 0.94 (+37%)  | 0.91 (+33%)  | 0.92 (+34%)  |
| crime.stage.paginate | 2.21 | 2.55 (+15%)  | 2.46 (+12%)  | 2.59 (+17%)  | 2.53 (+14%)  | 2.75 (+25%)  |
| crime.stage.parse | 106 | 122 (+15%) ❌ | 117 (+10%)  | 119 (+12%) ❌ | 121 (+14%)  | 134 (+27%) ❌ |
| crime.stage.picture | 34.3 | 40.3 (+17%)  | 39.4 (+15%)  | 42.2 (+23%) ❌ | 41.3 (+20%)  | 38.8 (+13%)  |
| crime.stage.read | 88.2 | 103 (+16%) ❌ | 97.9 (+11%)  | 101 (+15%) ❌ | 94.9 (+8%)  | 91.9 (+4%)  |
| crime.stage.typeset | 375 | 404 (+8%) ❌ | 408 (+9%) ❌ | 411 (+10%) ❌ | 427 (+14%)  | 407 (+9%)  |
| env.calibrationMs | 20.3 | 14.4 (-29%)  | 19.6 (-4%)  | 12.2 (-40%)  | 25.4 (+25%)  | 26.2 (+29%)  |
| native.graphicsAfter_openMB | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| native.graphicsAfter_pipelineMB | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| native.graphicsAfter_searchMB | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| native.pssAfter_openMB | 241 | 183 (-24%)  | 244 (+1%)  | 188 (-22%)  | 183 (-24%)  | 208 (-13%)  |
| native.pssAfter_pipelineMB | 247 | 288 (+17%) ❌ | 250 (+1%)  | 249 (+1%)  | 251 (+2%)  | 252 (+2%)  |
| native.pssAfter_searchMB | 211 | 284 (+35%) ❌ | 189 (-11%)  | 192 (-9%)  | 198 (-6%)  | 190 (-10%)  |
| wuthering.open.index | 0.25 | 0.17 (-31%)  | 0.18 (-28%)  | 0.26 (+7%)  | 0.25 (+0%)  | 0.18 (-27%)  |
| wuthering.open.ms | 8.06 | 7.90 (-2%)  | 7.95 (-1%)  | 11.7 (+45%) ❌ | 7.66 (-5%)  | 7.26 (-10%)  |
| wuthering.open.nav | 3.42 | 3.14 (-8%)  | 3.75 (+10%)  | 7.45 (+118%) ❌ | 3.92 (+14%)  | 3.17 (-7%)  |
| wuthering.open.opf | 3.89 | 4.56 (+17%)  | 3.86 (-1%)  | 3.91 (+1%)  | 3.54 (-9%)  | 3.80 (-2%)  |
| wuthering.pipeline.chapterMax | 30.0 | 34.2 (+14%) ❌ | 35.7 (+19%)  | 37.3 (+24%) ❌ | 35.8 (+19%)  | 35.1 (+17%)  |
| wuthering.pipeline.chapterP50 | 13.3 | 14.9 (+12%) ❌ | 15.2 (+15%) ❌ | 15.1 (+14%) ❌ | 14.5 (+9%)  | 14.7 (+10%)  |
| wuthering.pipeline.chapterP95 | 25.7 | 29.4 (+15%) ❌ | 29.1 (+14%) ❌ | 30.2 (+18%) ❌ | 30.7 (+19%)  | 28.7 (+12%)  |
| wuthering.pipeline.charsPerMs | 3189 | 2975 (-7%) ❌ | 2856 (-10%) ❌ | 2857 (-10%) ❌ | 2735 (-14%)  | 2888 (-9%)  |
| wuthering.pipeline.gcCount | 50.5 | 49.0 (-3%)  | 51.0 (+1%)  | 51.0 (+1%)  | 50.5 (+0%)  | 46.0 (-9%) ✅ |
| wuthering.pipeline.gcMs | 17.2 | 21.6 (+25%)  | 23.1 (+34%)  | 27.5 (+59%) ❌ | 23.4 (+36%)  | 20.8 (+21%)  |
| wuthering.pipeline.heapPeakMB | 40.0 | 40.0 (+0%)  | 40.0 (+0%)  | 44.0 (+10%)  | 40.0 (+0%)  | 42.0 (+5%)  |
| wuthering.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  |
| wuthering.pipeline.liveParagraphsPeak | 304 | 304 (+0%)  | 304 (+0%)  | 304 (+0%)  | 304 (+0%)  | 304 (+0%)  |
| wuthering.pipeline.pageDrawP50 | 0.02 | 0.03 (+17%)  | 0.03 (+16%)  | 0.03 (+20%)  | 0.03 (+17%)  | 0.02 (+12%)  |
| wuthering.pipeline.pageDrawP95 | 0.04 | 0.05 (+21%)  | 0.05 (+21%)  | 0.05 (+33%)  | 0.05 (+23%)  | 0.04 (+12%)  |
| wuthering.pipeline.pages | 753 | 753 (+0%)  | 753 (+0%)  | 753 (+0%)  | 753 (+0%)  | 753 (+0%)  |
| wuthering.pipeline.total | 498 | 552 (+11%) ❌ | 562 (+13%) ❌ | 558 (+12%) ❌ | 566 (+14%)  | 555 (+11%)  |
| wuthering.stage.blocks | 124 | 142 (+15%) ❌ | 140 (+12%) ❌ | 144 (+16%) ❌ | 139 (+12%)  | 134 (+8%)  |
| wuthering.stage.images | 0.40 | 0.47 (+17%)  | 0.55 (+37%)  | 0.52 (+30%)  | 0.48 (+19%)  | 0.52 (+30%)  |
| wuthering.stage.paginate | 1.17 | 1.32 (+13%)  | 1.42 (+22%)  | 1.42 (+21%)  | 1.50 (+28%)  | 1.41 (+21%)  |
| wuthering.stage.parse | 59.5 | 71.8 (+21%) ❌ | 66.6 (+12%)  | 63.9 (+7%) ❌ | 66.8 (+12%)  | 72.6 (+22%) ❌ |
| wuthering.stage.picture | 18.1 | 21.0 (+16%)  | 21.1 (+16%)  | 22.5 (+24%) ❌ | 22.6 (+25%)  | 20.9 (+16%)  |
| wuthering.stage.read | 56.2 | 62.4 (+11%) ❌ | 60.9 (+8%)  | 59.5 (+6%) ❌ | 57.6 (+2%)  | 59.9 (+7%)  |
| wuthering.stage.typeset | 207 | 222 (+7%) ❌ | 231 (+12%) ❌ | 231 (+12%) ❌ | 241 (+17%)  | 229 (+11%)  |
