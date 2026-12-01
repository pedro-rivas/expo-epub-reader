# Benchmark · compute

- Platform: android 34 (device emulator-5554) · JS dev mode: false
- Variants: legacy, legacy+builderReuse, legacy+styleCache, legacy+fontResolved, legacy+archiveCentral, legacy+parserSax · iterations: 3 (+1 warm-up) · phases: open,pipeline,search
- Cells: median over iterations (Δ% vs legacy); ✅/❌ = better/worse by >5%, non-overlapping ranges and >0.5 absolute
- Layout validity (page/CFI fingerprints equal baseline): legacy valid · legacy+builderReuse valid · legacy+styleCache valid · legacy+fontResolved valid · legacy+archiveCentral valid · legacy+parserSax valid

| metric | legacy | legacy+builderReuse | legacy+styleCache | legacy+fontResolved | legacy+archiveCentral | legacy+parserSax |
|---|---:|---:|---:|---:|---:|---:|
| alice.open.index | 1.21 | 0.74 (-39%)  | 1.23 (+2%)  | 0.87 (-28%)  | 0.44 (-64%)  | 0.54 (-55%) ✅ |
| alice.open.ms | 169 | 51.3 (-70%)  | 141 (-16%)  | 41.4 (-76%)  | 32.7 (-81%) ✅ | 34.5 (-80%) ✅ |
| alice.open.nav | 149 | 38.2 (-74%)  | 127 (-15%)  | 35.9 (-76%)  | 28.1 (-81%)  | 28.7 (-81%)  |
| alice.open.opf | 16.6 | 12.3 (-26%)  | 13.1 (-21%)  | 8.06 (-51%)  | 4.12 (-75%) ✅ | 5.51 (-67%) ✅ |
| alice.pipeline.chapterMax | 103 | 75.1 (-27%)  | 21.0 (-80%)  | 19.9 (-81%)  | 18.6 (-82%)  | 18.1 (-82%)  |
| alice.pipeline.chapterP50 | 75.1 | 60.6 (-19%)  | 15.1 (-80%)  | 15.3 (-80%)  | 16.0 (-79%)  | 14.8 (-80%)  |
| alice.pipeline.chapterP95 | 98.6 | 71.0 (-28%)  | 18.9 (-81%)  | 18.5 (-81%)  | 18.3 (-81%)  | 17.9 (-82%)  |
| alice.pipeline.charsPerMs | 418 | 496 (+19%)  | 1938 (+363%)  | 1965 (+370%)  | 1948 (+366%)  | 1979 (+373%) ✅ |
| alice.pipeline.gcCount | 19.0 | 18.0 (-5%)  | 18.0 (-5%)  | 17.0 (-11%) ✅ | 17.0 (-11%) ✅ | 15.0 (-21%) ✅ |
| alice.pipeline.gcMs | 50.0 | 47.8 (-4%)  | 11.6 (-77%)  | 10.4 (-79%)  | 9.52 (-81%)  | 9.68 (-81%)  |
| alice.pipeline.heapPeakMB | 32.0 | 36.0 (+13%)  | 40.0 (+25%)  | 36.0 (+13%)  | 36.0 (+13%)  | 36.0 (+13%)  |
| alice.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  |
| alice.pipeline.liveParagraphsPeak | 277 | 277 (+0%)  | 277 (+0%)  | 277 (+0%)  | 277 (+0%)  | 277 (+0%)  |
| alice.pipeline.pageDrawP50 | 0.14 | 0.11 (-20%)  | 0.03 (-80%)  | 0.03 (-80%)  | 0.03 (-81%)  | 0.03 (-81%)  |
| alice.pipeline.pageDrawP95 | 0.33 | 0.31 (-5%)  | 0.06 (-83%)  | 0.06 (-82%)  | 0.05 (-85%)  | 0.05 (-84%)  |
| alice.pipeline.pages | 232 | 232 (+0%)  | 232 (+0%)  | 232 (+0%)  | 232 (+0%)  | 232 (+0%)  |
| alice.pipeline.total | 1103 | 851 (-23%)  | 218 (-80%)  | 220 (-80%)  | 222 (-80%)  | 210 (-81%)  |
| alice.stage.blocks | 229 | 171 (-25%)  | 43.6 (-81%)  | 41.2 (-82%)  | 43.9 (-81%)  | 42.5 (-81%)  |
| alice.stage.images | 27.6 | 23.6 (-14%)  | 4.72 (-83%)  | 5.20 (-81%)  | 3.92 (-86%) ✅ | 7.83 (-72%)  |
| alice.stage.paginate | 2.76 | 3.06 (+11%)  | 0.60 (-78%)  | 0.59 (-79%)  | 0.61 (-78%)  | 0.55 (-80%)  |
| alice.stage.parse | 249 | 180 (-28%)  | 47.4 (-81%)  | 46.4 (-81%)  | 48.8 (-80%)  | 37.6 (-85%)  |
| alice.stage.picture | 42.4 | 32.3 (-24%)  | 7.18 (-83%)  | 8.62 (-80%)  | 6.90 (-84%)  | 6.78 (-84%)  |
| alice.stage.read | 73.9 | 56.6 (-23%)  | 20.3 (-72%)  | 19.6 (-74%)  | 17.5 (-76%)  | 18.6 (-75%)  |
| alice.stage.typeset | 394 | 332 (-16%)  | 85.1 (-78%)  | 83.9 (-79%)  | 84.7 (-79%)  | 83.3 (-79%)  |
| crime.open.index | 0.65 | 0.22 (-67%)  | 0.54 (-17%)  | 0.21 (-68%)  | 0.34 (-48%)  | 0.19 (-71%)  |
| crime.open.ms | 38.6 | 12.0 (-69%)  | 60.8 (+57%)  | 11.9 (-69%)  | 12.5 (-68%)  | 11.7 (-70%)  |
| crime.open.nav | 25.4 | 8.00 (-69%)  | 36.0 (+42%)  | 7.57 (-70%)  | 7.17 (-72%)  | 7.17 (-72%)  |
| crime.open.opf | 12.2 | 4.23 (-65%)  | 21.0 (+72%)  | 4.09 (-66%)  | 4.84 (-60%)  | 4.17 (-66%)  |
| crime.pipeline.chapterMax | 204 | 132 (-35%)  | 38.7 (-81%)  | 38.3 (-81%)  | 39.8 (-80%)  | 41.0 (-80%)  |
| crime.pipeline.chapterP50 | 115 | 24.1 (-79%)  | 22.5 (-80%)  | 22.6 (-80%)  | 22.5 (-80%)  | 23.2 (-80%)  |
| crime.pipeline.chapterP95 | 173 | 97.1 (-44%)  | 35.3 (-80%)  | 34.6 (-80%)  | 36.0 (-79%)  | 35.5 (-80%)  |
| crime.pipeline.charsPerMs | 538 | 1749 (+225%)  | 2735 (+408%)  | 2794 (+419%) ✅ | 2692 (+400%) ✅ | 2733 (+408%) ✅ |
| crime.pipeline.gcCount | 90.0 | 89.0 (-1%)  | 91.0 (+1%)  | 90.0 (+0%)  | 89.0 (-1%)  | 82.0 (-9%) ✅ |
| crime.pipeline.gcMs | 178 | 51.9 (-71%)  | 35.9 (-80%)  | 36.5 (-79%)  | 31.9 (-82%) ✅ | 34.1 (-81%) ✅ |
| crime.pipeline.heapPeakMB | 28.0 | 32.0 (+14%)  | 40.0 (+43%)  | 40.0 (+43%)  | 36.0 (+29%)  | 36.0 (+29%)  |
| crime.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  |
| crime.pipeline.liveParagraphsPeak | 483 | 483 (+0%)  | 483 (+0%)  | 483 (+0%)  | 483 (+0%)  | 483 (+0%)  |
| crime.pipeline.pageDrawP50 | 0.13 | 0.03 (-75%)  | 0.03 (-79%)  | 0.03 (-79%)  | 0.03 (-79%)  | 0.03 (-78%)  |
| crime.pipeline.pageDrawP95 | 0.32 | 0.17 (-48%)  | 0.05 (-83%)  | 0.05 (-85%)  | 0.05 (-85%)  | 0.05 (-84%)  |
| crime.pipeline.pages | 1314 | 1314 (+0%)  | 1314 (+0%)  | 1314 (+0%)  | 1314 (+0%)  | 1314 (+0%)  |
| crime.pipeline.total | 5130 | 1676 (-67%)  | 1000 (-81%)  | 1001 (-80%)  | 1010 (-80%)  | 1033 (-80%)  |
| crime.search.hits | 12536 | 12536 (+0%)  | 12536 (+0%)  | 12536 (+0%)  | 12536 (+0%)  | 12536 (+0%)  |
| crime.search.ms | 1226 | 3357 (+174%)  | 653 (-47%)  | 676 (-45%)  | 680 (-45%)  | 713 (-42%)  |
| crime.stage.blocks | 1371 | 498 (-64%)  | 250 (-82%)  | 256 (-81%)  | 257 (-81%)  | 255 (-81%)  |
| crime.stage.images | 4.06 | 1.67 (-59%)  | 1.24 (-70%)  | 0.73 (-82%)  | 0.66 (-84%)  | 0.73 (-82%)  |
| crime.stage.paginate | 12.6 | 4.46 (-64%)  | 2.35 (-81%)  | 3.28 (-74%)  | 2.34 (-81%)  | 2.45 (-80%)  |
| crime.stage.parse | 592 | 184 (-69%)  | 117 (-80%)  | 121 (-80%)  | 119 (-80%)  | 143 (-76%)  |
| crime.stage.picture | 199 | 71.3 (-64%)  | 43.2 (-78%)  | 39.2 (-80%)  | 38.1 (-81%)  | 40.4 (-80%)  |
| crime.stage.read | 370 | 146 (-60%)  | 96.1 (-74%)  | 99.6 (-73%)  | 95.3 (-74%)  | 97.9 (-74%)  |
| crime.stage.typeset | 2128 | 655 (-69%)  | 419 (-80%)  | 410 (-81%) ✅ | 425 (-80%)  | 419 (-80%)  |
| native.graphicsAfter_openMB | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| native.graphicsAfter_pipelineMB | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| native.graphicsAfter_searchMB | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| native.pssAfter_openMB | 184 | 166 (-10%)  | 172 (-6%)  | 159 (-13%)  | 177 (-4%)  | 172 (-6%)  |
| native.pssAfter_pipelineMB | 185 | 216 (+17%)  | 230 (+24%)  | 240 (+30%) ❌ | 237 (+28%)  | 230 (+24%)  |
| native.pssAfter_searchMB | 153 | 208 (+36%)  | 166 (+8%)  | 174 (+13%)  | 175 (+14%)  | 214 (+39%) ❌ |
| wuthering.open.index | 0.96 | 0.19 (-80%)  | 0.92 (-4%)  | 0.20 (-79%)  | 0.30 (-68%)  | 0.18 (-82%) ✅ |
| wuthering.open.ms | 45.5 | 8.89 (-80%)  | 28.5 (-37%)  | 8.83 (-81%)  | 7.92 (-83%)  | 7.70 (-83%)  |
| wuthering.open.nav | 19.8 | 3.68 (-81%)  | 14.0 (-29%)  | 3.63 (-82%)  | 3.59 (-82%)  | 3.64 (-82%)  |
| wuthering.open.opf | 21.1 | 5.00 (-76%)  | 13.5 (-36%)  | 4.98 (-76%)  | 4.04 (-81%)  | 3.87 (-82%)  |
| wuthering.pipeline.chapterMax | 188 | 147 (-22%)  | 33.0 (-82%)  | 34.1 (-82%)  | 34.0 (-82%)  | 34.8 (-82%)  |
| wuthering.pipeline.chapterP50 | 74.7 | 62.9 (-16%)  | 15.2 (-80%)  | 15.0 (-80%)  | 15.3 (-79%)  | 15.2 (-80%)  |
| wuthering.pipeline.chapterP95 | 155 | 138 (-11%)  | 30.0 (-81%)  | 29.5 (-81%)  | 29.3 (-81%)  | 29.7 (-81%)  |
| wuthering.pipeline.charsPerMs | 546 | 712 (+30%)  | 2812 (+415%) ✅ | 2868 (+425%) ✅ | 2684 (+391%)  | 2796 (+412%) ✅ |
| wuthering.pipeline.gcCount | 51.0 | 51.0 (+0%)  | 49.0 (-4%)  | 51.0 (+0%)  | 51.0 (+0%)  | 46.0 (-10%) ✅ |
| wuthering.pipeline.gcMs | 91.9 | 99.1 (+8%)  | 23.2 (-75%)  | 21.1 (-77%)  | 20.1 (-78%)  | 19.1 (-79%)  |
| wuthering.pipeline.heapPeakMB | 28.0 | 32.0 (+14%)  | 40.0 (+43%)  | 40.0 (+43%)  | 40.0 (+43%)  | 36.0 (+29%)  |
| wuthering.pipeline.livePagesPeak | 12.0 | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  | 12.0 (+0%)  |
| wuthering.pipeline.liveParagraphsPeak | 304 | 304 (+0%)  | 304 (+0%)  | 304 (+0%)  | 304 (+0%)  | 304 (+0%)  |
| wuthering.pipeline.pageDrawP50 | 0.12 | 0.09 (-24%)  | 0.03 (-78%)  | 0.03 (-79%)  | 0.03 (-79%)  | 0.03 (-79%)  |
| wuthering.pipeline.pageDrawP95 | 0.29 | 0.28 (-5%)  | 0.05 (-84%)  | 0.04 (-85%)  | 0.04 (-86%)  | 0.05 (-84%)  |
| wuthering.pipeline.pages | 753 | 753 (+0%)  | 753 (+0%)  | 753 (+0%)  | 753 (+0%)  | 753 (+0%)  |
| wuthering.pipeline.total | 2866 | 2333 (-19%)  | 553 (-81%)  | 555 (-81%)  | 564 (-80%)  | 574 (-80%)  |
| wuthering.stage.blocks | 769 | 683 (-11%)  | 133 (-83%)  | 136 (-82%)  | 137 (-82%)  | 138 (-82%)  |
| wuthering.stage.images | 2.56 | 4.33 (+70%)  | 0.53 (-79%)  | 0.48 (-81%)  | 0.40 (-84%)  | 0.47 (-81%)  |
| wuthering.stage.paginate | 7.97 | 6.48 (-19%)  | 1.43 (-82%)  | 1.31 (-84%)  | 1.31 (-84%)  | 1.64 (-79%)  |
| wuthering.stage.parse | 321 | 280 (-13%)  | 67.8 (-79%)  | 69.9 (-78%)  | 64.4 (-80%)  | 76.1 (-76%)  |
| wuthering.stage.picture | 112 | 99.2 (-12%)  | 22.5 (-80%)  | 20.8 (-81%)  | 20.3 (-82%)  | 21.3 (-81%)  |
| wuthering.stage.read | 238 | 181 (-24%)  | 64.6 (-73%)  | 61.1 (-74%)  | 57.7 (-76%)  | 60.0 (-75%)  |
| wuthering.stage.typeset | 1207 | 927 (-23%)  | 235 (-81%)  | 230 (-81%)  | 246 (-80%)  | 236 (-80%)  |
