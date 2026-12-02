# Rendering QA: missing content and formatting (2026-12-01)

I checked two things on the iOS simulator (iPhone 18 Pro, iOS 27.2) and the Android emulator (API 34, headless, host GPU), using Release builds of the example app:

1. **No content is lost between pages:** nothing is dropped, duplicated or clipped at page breaks, chapter boundaries or scroll seams.
2. **Formatting matches the book:** the reader is compared with the same XHTML and the book's own CSS, rendered by Safari (iOS) and Chrome (Android) at phone width.

Testing was done directly with the simulator tools and adb. The `mobile-app-tester` agent that the global CLAUDE.md asks for isn't available in this session.

## Verdict

| Check | Result |
|---|---|
| Text lost at page breaks or chapter boundaries | **None.** 12,765 pages checked automatically, plus screenshots on both platforms. |
| Lines clipped at a page bottom, or duplicated across pages | **None** |
| Scroll mode: blocks missing or overlapping in the strip, visible tile seams | **None** |
| Text dropped by the parser (source XHTML → reader) | **None.** 1.62 M characters checked; only list-marker artefacts remain (see below). |
| Images dropped | **None.** 44/44. |
| Formatting matches the book's CSS | **No.** See the table below: mostly because book stylesheets aren't applied yet (known v1 limitation), plus one bug in the reader's own defaults. |

## 1. Content coverage

### Automated sweep: every page of all 3 books, at 18pt and 24pt
- **What it checks** (`example/bench/coverage.ts`, run with `epubbench://run?phases=coverage&iterations=1`):
  - Skia's line boxes cover each paragraph's whole text, in order.
  - Every line appears on exactly one page, and page N+1 starts where page N ended.
  - No line's box extends past the bottom of its page slice.
  - Every block appears in the scroll strip, in order, without overlap.

| Platform | Pages checked | Gaps | Duplicates | Clipped lines | Clipped blocks | Scroll-strip errors |
|---|---:|---:|---:|---:|---:|---:|
| iOS | 6,401 | 0 | 0 | 0 | 0 | 0 |
| Android | 6,364 | 0 | 0 | 0 | 0 | 0 |

Raw reports: `../../bench-results/2026-12-01-19-27-{ios-ios,android-android}-coverage.{md,json}`.

Overlaps that cover only whitespace don't count as issues. Skia's line boxes share the newline character at a hard line break (`<br/>`), so no visible text is lost or repeated. The first run counted these, and that run is kept in `bench-results/invalid/`.

### Parser coverage: source XHTML → reader blocks
- **What it checks** (`qa/parserCoverage.test.ts`, run with `npx jest --roots qa` from the repo root): all text in each chapter's `<body>` against the reader's blocks, ignoring whitespace and case, plus image counts.
- **Result** (`parser-coverage.json`):

| Book | Source chars | Not matched | Images (source / rendered) |
|---|---:|---:|---:|
| Alice | 135,445 | 71 | 42 / 42 |
| Wuthering Heights | 542,846 | 97 | 1 / 1 |
| Crime and Punishment | 942,650 | 65 | 1 / 1 |

- **All 10 unmatched runs are false positives.** Each sits next to a list item.
  - The reader adds its own bullet to `<li>`, and the Gutenberg licence's `<li>` already starts with a literal "•", so the reader shows "• •".
  - A browser applying the book's CSS also shows a default bullet plus the "•", so it shows the same double bullet.
  - One more is an `<li>` containing only "." at the end of Crime and Punishment.
- No real text is missing.

### Screenshots at page breaks
Each strip shows consecutive pages. The last line of each page continues on the next page.

| File | What it shows | Result |
|---|---|---|
| `ios-pagebreak-wuthering-ch1.jpg` | Ch I p1→p2→p3: a paragraph split ("…express the hope" → "that I have not inconvenienced you…") | ✅ |
| `ios-pagebreak-wuthering-ch1-ch2.jpg` | Last page of Ch I → first page of Ch II | ✅ |
| `ios-pagebreak-alice-ch2.jpg` | Internal link "13" from CONTENTS, then Ch II p1→p3 with an illustration | ✅ text continuous ("by the" → "carrier,"; "went on all" → "the same,") |
| `android-pagebreak-wuthering-ch1.jpg` | Ch I p1→p3, Ch I last page → Ch II p1 | ✅ ("in soliciting the" → "occupation of…"; "between the" → "flags, and cattle…") |
| `android-pagebreak-alice-ch2.jpg` | The same Alice spots on Android | ✅ ("will look!" → "Alice's Right Foot…") |
| `android-crime-part1-ch1.jpg` | Crime Part I Ch I p1→p2 | ✅ ("himself, and" → "isolated from his fellows…") |
| `scroll-mode-chapter-seams.jpg` | Scroll mode across chapter boundaries (iOS Ch I→II, Android Ch II→III) | ✅ no seam, gap or overlap between tiles |

Pages sometimes end a little early, leaving one or two blank lines. That is the widow/orphan rule moving lines forward, or an image that doesn't fit moving to the next page. No content is lost.

## 2. Formatting vs. the book's CSS

Compare `ios-format-wuthering-ch1.jpg`, `ios-format-alice-ch2.jpg`, `android-format-*.jpg` and `android-crime-part1-ch1.jpg`. Reader is on the left, the browser with the book's CSS on the right.

| # | Element | Book CSS / markup | Reader shows | Cause | Severity |
|---|---|---|---|---|---|
| 1 | Chapter headings (Wuthering, Crime: `<h2>`) | `h2 { text-align:center; font-weight:normal; font-size:150% }` | Left-aligned, **bold** | Book stylesheet not applied (v1); built-in `h2` default is bold/start | Medium: most visible on every chapter |
| 2 | Paragraph first-line indent (all 3 books) | `p { text-indent: 1em }` (Alice 1.25em) | No indent | Book stylesheet not applied | Medium |
| 3 | **Paragraph after a `<div>` or heading has no gap** (Alice: `<div class="unindent">…</div><p>And she went on…`) | Browser: `p` has top **and** bottom margins, so there's a gap | No gap. With no indent either (#2), the paragraph looks merged with the one before | **Reader default:** `<p>` got only `marginBottom`, so a `p` after a block with no bottom margin got 0. **Fixed:** see below | **High:** paragraph boundaries became invisible |
| 4 | Drop-cap image (Alice, every chapter: `<div class="figleft"><img alt='"C'>` + `URIOUSER…`) | `.figleft { float:left }`: text wraps around the decorative initial | Image centred on its own line, then "URIOUSER…" below, which reads as a broken word | Floats not supported | High in Alice; n/a in the other books |
| 5 | Illustrations (Alice `figleft`/`figright` with captions) | Floated left/right with text wrapping; `.caption { font-weight:bold; font-size:70% }`, centred | Full-width block image; caption as plain left-aligned body text | Floats + stylesheet not applied | Medium. The image-as-block fallback is reasonable on a phone, but the caption should be styled |
| 6 | Sidenotes (Alice `.sidenote`: chapter subtitle "Pool of Tears") | Boxed, floated right, smaller | Plain italic line under "CHAPTER II" | Floats/borders + stylesheet not applied | Low: readable fallback |
| 7 | Verse and letter blocks (Alice `.poem` + `<span style="margin-left: 2em">` per line) | Block indented 30%; each line stepped 2/4/6em | Flush left, no stepping | Stylesheet not applied; inline `margin-left` on `<span>` is ignored (only block-level margins are supported) | Medium: poems lose their shape |
| 8 | `.chapter` label (Alice "CHAPTER II") | `font-size:150%` | Body size | Stylesheet not applied | Low |
| 9 | `.smcap` (Alice captions, names) | `font-variant: small-caps` | Normal case | Stylesheet not applied | Low |
| 10 | Paragraph spacing (Wuthering, Crime) | `p { margin: 0.25em 0 }`: tight, novel-style | About 0.5em between paragraphs (the reader's `paragraphSpacing` theme option) | Deliberate reader theme choice | Info |
| 11 | Toolbar title in Alice shows "LIST OF THE PLATES" inside Chapter II | n/a | Nearest TOC entry | Alice's nav has no per-chapter entries; the example app labels by the nearest TOC entry | Low: example app only |
| 12 | Link "13" in CONTENTS opens the end of Chapter I, not the start of Chapter II | The `Page_13` anchor sits after the last `<hr>` of Chapter I's file | Lands on the anchor's position (correct per source) | Gutenberg page-number anchors at the end of a file | Low. Possible improvement: when an anchor is at the very end of a section, open the next section |

What already matches: text content, italics (`<i>`), quotes and dashes, justification, scene breaks (`* * * * * *`), `<hr>` rules, image presence and aspect ratio, and link colour/underline.

## Fix applied: paragraph spacing (#3)
- **Change:** `<p>` now gets `paragraphSpacing` above as well as below (`src/content/htmlToBlocks.ts`). Margins collapse, so the gap between two paragraphs is unchanged (max(0.5, 0.5) = 0.5em), and a paragraph after a `<div>` or heading is now set apart. Nothing is added at the top of a page.
- **Unit tests:** 2 new tests in `src/content/__tests__/htmlToBlocks.test.ts`; 88/88 pass.
- **Coverage re-run:** iOS 6,402 pages and Android 6,365 pages, **0 issues** (`../../bench-results/2026-12-01-19-4{5,8}-*-coverage-pfix.*`). Alice gained one page on each platform; the other books are unchanged.
- **Screenshots:** `paragraph-spacing-fix.jpg`, before/after on both platforms. On iOS the next paragraph now moves to the following page (the orphan rule keeps at least 2 lines together), and page 2 shows the gap before "Just then her head…".
- **Side effect:** an empty paragraph (`<p>&nbsp;</p>`) now leaves 1.3em instead of 0.8em. That is closer to what a browser shows (about 2.4em).

## Book stylesheets: implemented

The reader now applies each chapter's linked and embedded CSS (`src/content/css.ts`):
- **Cascade:** reader defaults < book CSS < inline `style`. Specificity and source order work as in a browser.
- **Reader keeps control of:** colours and backgrounds (themes and dark mode), font families (generic `monospace` is kept), margins/padding/line-height/absolute font size on `html`/`body`, and `text-align: justify` (the theme's `textAlign` decides).
- **Opting out:** `publisherStyles={false}` (default `true`).

Screenshots: `stylesheets-wuthering-ios.jpg` (before / book CSS / book CSS in dark mode / Safari), `stylesheets-wuthering-android.jpg`, `stylesheets-alice-android.jpg`.

| # | Element | Now |
|---|---|---|
| 1 | Chapter headings | ✅ Centred, normal weight, 150%, as in Safari/Chrome |
| 2 | First-line indent | ✅ 1em (Wuthering, Crime) / 1.25em (Alice); `.unindent` / `p.noindent` stay flush |
| 3 | Paragraph after a div | ✅ (paragraph-spacing fix) |
| 4 | Drop-cap image | ❌ Still a centred block. Needs floats |
| 5 | Illustrations | ⚠️ Captions now styled (bold, 70%, centred); images are still full-width blocks (no float wrap) |
| 6 | Sidenotes | ⚠️ Centred and smaller as styled; no box or float |
| 7 | Verse blocks | ⚠️ Block indent applied (`.poem` margin-left 30%); per-line `<span style="margin-left">` stepping still ignored |
| 8 | `.chapter` label size | ✅ 150% |
| 9 | `.smcap` | ⚠️ Applied, but the serif font shows no small caps (no `smcp` feature): needs synthesised small caps |
| 10 | Paragraph spacing | ✅ Follows the book (0.25em in Wuthering/Crime, 0.75em in Alice) |
| — | Links | ✅ Underlined per `a[href]`; colour stays the theme's (dark mode safe) |

**Checks:**
- **Content:** layout coverage with book CSS: iOS 6,432 pages, Android 6,391 pages, 0 issues. Parser coverage with book CSS is unchanged, so no text is hidden by `display: none`.
- **Tests:** 100/100 pass, including 7 CSS-engine tests and 5 integration tests in `htmlToBlocks.test.ts`.
- **Cost:** iOS A/B in the same session (`../../bench-results/2026-12-01-19-59-ios-ios-css-cost.md`, `noBookCss` vs `baseline`):
  - `blocks` stage: +4% (Wuthering), +8% (Crime), +18% (Alice)
  - whole-book layout: +2–8%, about 0.5 ms per chapter
  - matched declarations and parsed styles are memoized per stylesheet set

**Still open, for you to decide:**
- floats: drop caps (#4), wrapped figures (#5), sidenote boxes (#6)
- per-line indents from inline `margin-left` on spans (#7)
- synthesised small caps (#9)
- anchors at the end of a file (#12)

## Options for fixing (for you to decide)

1. ~~**Paragraph spacing after non-`p` blocks (#3).**~~ Done (see above).
2. ~~**Book stylesheet support (#1, #2, #7–#9, part of #5).**~~ Done (see above).
   - Parse the EPUB's linked CSS with a small subset: type/class/descendant selectors, specificity, and the properties the renderer already supports (text-align, text-indent, margins, font-size/weight/style/variant, colour).
   - This is the larger item and makes most differences disappear.
   - It needs a "publisher styles on/off" option, since readers often override the book's spacing and fonts.
3. **Floats (#4, #5, #6).**
   - Option (a): text wrapping around floated images. This is significant layout work with Skia paragraphs.
   - Option (b): cheaper heuristics, i.e. render small `figleft` initial images inline as a drop cap, and floated figures as centred blocks with styled captions.
4. **Inline `margin-left` on spans in verse (#7).** Map to a leading indent per line.
5. **Anchor at the end of a file (#12).** Jump to the next section.

## Reproduce
```sh
# layout coverage (in-app, both platforms; results in example/bench-results/)
cd example
node scripts/bench.mjs --variants baseline --iterations 1 --phases coverage --label ios-coverage
node scripts/bench.mjs --platform android --variants baseline --iterations 1 --phases coverage --label android-coverage
# parser coverage (Node)
cd .. && npx jest --roots qa
```
