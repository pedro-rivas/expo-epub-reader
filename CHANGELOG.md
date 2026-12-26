# Changelog

## 0.12.6 — 2026-12-26

### Fixes

- **Dark themes:** black drawings without a background are readable on a dark page. The book's `@media (prefers-color-scheme: dark)` rules are now followed for pictures: `filter: invert(100%)` inverts them, and a `background` puts a light sheet behind the ones that shouldn't be inverted. Title pages, logos, maps and signatures in Standard Ebooks' editions were black on black.
- **Light themes:** other rules in `@media (prefers-color-scheme: dark)` no longer apply; they did on every page.

## 0.12.5 — 2026-12-24

### Fixes

- **Pictures:** a picture with margins on both sides is centred between them. Its left margin was kept and its right one ignored, so it sat too far right and was too wide: every figure in Standard Ebooks' editions, for example. Its caption follows it. Text still uses the column's full width on the right.

## 0.12.4 — 2026-12-23

### Fixes

- **Memory after closing a book:** `destroy()` (also called by `useEpub`) now lets go of the EPUB file. It only emptied a small cache, so the whole file stayed in memory for as long as anything pointed at the closed book: one more copy each time a book was opened. Reading a book after `destroy()` now fails with the new error code `BOOK_CLOSED`.
- **Pictures:** a chapter's pictures are let go a few seconds after its pages, instead of all staying until the book closes. `ImageCache` has `hold()` for this; what is loaded without it stays until `clear()`, as before.

## 0.12.3 — 2026-12-23

### Fixes

- **Scrolled flow:** short chapters in a row (a title page, a copyright page, a dedication…) no longer flicker. More of them fit on the screen than the engine kept laid out, so each one that was laid out pushed out another, which went blank and came back, over and over. What's on display is now kept, whatever `maxLayouts` and `maxPictures` say.

## 0.12.2 — 2026-12-22

### Fixes

- **Saved positions:** folding, unfolding or turning a phone no longer moves the reading position. When the size changed twice in a row (new insets, then a new size), the old page number was read against the new pages and saved, so the book went back or forward a few pages each time. Applies to the paged views and the scrolled flow.
- **Locations after a size change:** the exact page count and the end of the page (`endCfi`) are reported again when the chapter is laid out. A dropped layout used to take the new one's unfinished pages with it, and the estimate stayed on screen.

## 0.12.1 — 2026-12-22

### Fixes

- **Hyphenation:** a word is no longer broken between letters that the font draws as one shape (`ff`, `fi`, `fl`, `ft`…). The shape was drawn on both lines, without a hyphen ("after": "aft / fter"). The word breaks at its next syllable, or moves to the next line.
- **Scrolled flow (iOS):** a tap at the very top of the screen no longer jumps to the start of the book (the system's status bar shortcut).

## 0.12.0 — 2026-12-22

Two additions for apps that draw their own bookmarks and selection menu. No breaking changes.

### New

- **`endCfi` in `ReaderLocation`:** where the page (or the scrolled view) ends, next to `cfi`, where it starts. The end is exclusive: the start of the next page, or the end of the chapter on its last page. A saved position is on screen when it lies between the two, so a bookmark shows on its page after the font size, screen or flow changes.
- **`rect` in `ReaderSelection`:** the selected text's bounds on screen, in the reader's coordinates (like `rect` in `onHighlightPress`), to place a menu next to it. In the scrolled flow it's reported again when scrolling stops, and it's undefined while the selection is off screen.

## 0.11.2 — 2026-12-08

A line-by-line review of the whole codebase before the public release. Every fix below has a test. No breaking changes.

### Fixes

- **Book CSS:** when two rules have the same specificity, the later one in the chapter now wins. The order used to depend on which chapter first loaded each stylesheet, so a shared stylesheet could override a chapter's own rules.
- **Vertical books:** Japanese and Chinese text inside table cells is drawn. It used to be invisible in vertical chapters.
- **Saved positions:** CFIs point at the right chapter in books whose spine lists a file that's missing from the manifest. Chapters after the broken entry used to resolve to the wrong chapter or to nothing.
- **Footnote popups:** turning `onFootnote` on or off re-reads the chapters, so notes move between the text and the popup straight away.
- **Theme:** changing only `sansSerifFamilies`, `monospaceFamilies` or `backgroundColor` now lays the book out again.
- **Read aloud:** pausing right after changing the rate or voice stays paused; the voice used to start again. In the UI-thread pager, a read-aloud page change during a swipe no longer lands one page off.
- **Right-to-left books:** opening a right-to-left book in a reader that was showing a left-to-right one no longer shows a blank page until the first turn.
- **Switching views:** switching flow or page turn and back quickly no longer flashes the wrong view, and a jump made during a switch no longer leaves the old view on screen.
- **Damaged books:** a corrupt file inside the EPUB fails with an `EpubError` (`INVALID_ARCHIVE`) instead of a raw zip error.
- **Fonts:** obfuscated fonts in books whose unique identifier lacks the `dc:` prefix (or has no `unique-identifier`) are now de-obfuscated with the right key.
- **Images:** gzipped SVG (`.svgz`) pictures are shown. A picture cut by a page break is cropped instead of squeezed.
- **`Section.find`:** match positions are right after characters that grow when lower-cased (such as `İ`), and the query is matched literally.
- **`PageList`:** `pageFromCfi` and `cfiFromPage` work when only some pages have a CFI, and `pageFromPercentage` counts from the first page.
- **Memory:** drop-cap paragraphs, image decodes finishing after a reader closes, and engines disposed under React StrictMode are released. A disposed engine no longer receives the book's timing metrics.

### Other

- `Container.encoding` is deprecated: it was always `''`.
- New exported types: `MeasuredRow`, `PaginateOptions`.
- `npm test` and `npm run build` run once instead of watching when run in a terminal; `npm run lint` checks the same files as CI.
- Removed dead code, stale comments and template leftovers.

## 0.11.1 — 2026-12-08

### Documentation

- **README:** rewritten for the public release:
  - screenshots, plus page-curl and read-aloud demos
  - a feature list
  - install steps checked in a fresh Expo project: one `npx expo install` and a development build, with no config plugin or `minSdkVersion` change
  - a quick start
- **npm:** images and links in the README are absolute, so they show on the npm page.
- **`TODO.md`:** lists the planned work.

No code changes.

## 0.11.0 — 2026-12-08

### Reading

- **Page curl:** `pageTurn="curl"` turns pages like paper. The corner nearest your finger lifts and follows it, the back of the page shows the theme's paper with a trace of the print, and taps and `next()`/`prev()` curl the page over too. Right-to-left books curl from the left edge. Needs the optional Reanimated, worklets and gesture-handler packages; without them pages slide. New type: `PageTurn`.
- **UI-thread pager (`experimental.pager: 'reanimated'`, and the curl):** a drag now moves the page as soon as the finger moves. It used to wait for the long-press delay (0.42 s) before following the finger.
- **Keeping your place:** switching `pageTurn` between slide and curl (or `experimental.pager`) while reading now keeps the page. It used to reopen the book where it was last opened or jumped to, often the cover.

### Example app

- A reading settings sheet (the **Aa** button) gathers the settings that were header buttons: theme, text size, pages or scroll, page turn (slide or curl) and, where there's room, one or two pages.

### Upgrading from 0.10.x

- Nothing to change in your app: pages still slide by default. To curl them, pass `pageTurn="curl"` and install the optional `react-native-reanimated`, `react-native-worklets` and `react-native-gesture-handler` (without them pages keep sliding).
- Apps using `experimental.pager: 'reanimated'` will find that drags follow the finger at once.
- The cached-chapter format is unchanged: nothing is parsed again.

## 0.10.0 — 2026-12-08

### Rendering

- **Ruby (furigana):** readings in `<ruby>` (with `<rb>`, `<rt>` and `<rp>`) are set small over their base, or beside it in vertical text, instead of inline after it. A base is never broken across lines, a long reading is squeezed to its base and half a character on each side, and chapters with ruby get half a line of extra spacing for the readings. Search, selection and read aloud see the base text only.
- Parsed chapters are cached in a new format, so chapters cached by earlier versions are parsed again once.

### Example app

- The CJK and Vertical Samples books have ruby on some words, horizontal and vertical.

### Upgrading from 0.9.x

- Nothing to change in your app. Japanese books with ruby look different: the readings are set over (or beside) the kanji instead of after them, and their chapters' lines are a little further apart.
- The content types gain an optional field (`TextBlock.ruby`) for apps that read blocks directly; a reading is no longer part of the block's text.
- Chapters cached by 0.9.x are parsed again once, on first open.

## 0.9.0 — 2026-12-08

### Reading

- **WOFF2 embedded fonts:** with `publisherFonts`, fonts embedded as WOFF2 (common in newer books) now load; they used to be skipped, so text set in them showed in the theme's font. They are decoded to TrueType/OpenType in JavaScript, which works on Hermes (no WebAssembly). WOFF fonts are unpacked the same way. When an `@font-face` lists another format too, that one is still used first (WOFF2 takes longer to decode: tens of milliseconds for a book font, a few seconds for a complete CJK font, once per book).
- New dependency: `brotli` 1.3.3 (its pure-JS decoder, about 135KB in an app bundle).
- **Right-to-left page turns** for vertical books and books whose spine says `page-progression-direction="rtl"`: swiping right (or tapping the left edge) goes to the next page, and a two-page spread starts on the right. Horizontal books are unchanged.

### Rendering

- **Vertical writing:** chapters with `writing-mode: vertical-rl` (Japanese and Chinese books) are laid out in vertical columns, top to bottom and right to left, in paged reading. Kana, kanji and full-width forms stand upright, with the font's vertical forms of brackets, commas, stops and the long vowel mark; Latin words and numbers run sideways; pictures stay upright. CJK line breaking and even justification work down the columns, and taps, selection, highlights, search and read aloud work as in horizontal text. Scrolled reading lays vertical chapters out horizontally. Ruby (furigana) is not supported yet.
- Parsed chapters are cached in a new format, so chapters cached by earlier versions are parsed again once.

### Example app

- A "Web Font Samples" book (`example/scripts/make-webfonts-sample.mjs`) with WOFF2-only fonts: Playfair Display and Caveat (SIL Open Font License).
- A "Vertical Samples" book (`example/scripts/make-vertical-sample.mjs`): Japanese and Chinese written vertically, with Latin words, numbers, a picture and a horizontal title page.

### Upgrading from 0.8.x

- Nothing to change in your app. With `publisherFonts`, books that embed WOFF2 fonts now show them. Japanese and Chinese books written vertically are laid out in columns and turn pages right to left in paged reading, as do books whose spine is right to left; scrolled reading lays them out horizontally.
- New dependency: `brotli` (installed with the package).
- The engine gains a `verticalWriting` option (on by default; `EpubReader` sets it from `flow`), `ReaderEngine.pageDirection`, and `ChapterContent.vertical`, for apps that use them directly.
- Chapters cached by 0.8.x are parsed again once, on first open.

## 0.8.0 — 2026-12-07

### Rendering

- **Borders and backgrounds:** block elements with a CSS border or background colour (notes, sidebars, code blocks, pull quotes with a rule at the side, headings underlined by their border) are drawn as boxes behind their text, inset by their padding. Each side's border width, style (`solid`, `dashed`, `dotted`, `double`) and colour are drawn, as are `border-radius` and boxes inside boxes; a picture floated inside a box stays inside it. A box that crosses a page break is drawn open at the break, in paged and scrolled reading alike.
- Colours read on every theme: on a light theme a box shows the book's own light background and dark border colours; on dark themes (and for dark book backgrounds) the background is a faint wash of the theme's text colour and the border takes the theme's muted colour.
- Padding on elements without a border or background is space as before, now added to the element's margin instead of replacing it.
- A cover picture in its own chapter is drawn without the box it sits in (Gutenberg covers are set in a grey box).
- Parsed chapters are cached in a new format, so chapters cached by earlier versions are parsed again once.

### Example app

- A "Box Samples" book (`example/scripts/make-boxes-sample.mjs`): notes, code blocks, rounded, double and dotted borders, nested boxes and a long sidebar with a picture in it.

### Upgrading from 0.7.x

- Nothing to change in your app. Books look different where their CSS has borders or background colours on block elements: those are now drawn as boxes, with their padding inside (before, the text showed without them). An element's padding and margin are now added together when it has both (before, the last one declared won).
- The content types gain optional fields for apps that read blocks directly: `ChapterContent.boxes`, and `boxes`, `marginRight`, `insetTop` and `insetBottom` on blocks.
- Chapters cached by 0.7.x are parsed again once, on first open.

## 0.7.1 — 2026-12-07

### Rendering

- **Justified Chinese and Japanese text:** lines are stretched to the full width with the extra space shared evenly between every character (kana, kanji/hanzi and punctuation alike), the same on iOS and Android. iOS used to leave such lines unstretched, up to a character short; Android put the space only around kanji/hanzi, which left uneven gaps in lines with much kana. Line breaks don't change. Korean text is still stretched at its spaces.

### Upgrading from 0.7.0

- Nothing to change in your app. Justified Chinese and Japanese paragraphs look different (evenly spaced, full width); Korean and Latin text lay out as before. Cached chapters are kept.

## 0.7.0 — 2026-12-07

### Rendering

- **Pictures side by side:** a picture floated left and one floated right can both be beside the same text, which runs between them; where one ends, the lines beside it widen while the other continues. A float only starts below another when it is on the same side, when the two would leave less than 8em for the text between them, or when its CSS `clear` says so.
- **CSS `clear`:** a paragraph (or a floated picture) with `clear: left | right | both` starts below the floated pictures on that side.
- **Chinese, Japanese and Korean line breaking:** the reader applies the CJK line-breaking rules itself, so every platform breaks lines the same way: no line starts with a closing bracket or quote, a CJK comma or stop, an iteration mark, the prolonged sound mark or a small kana (ャ, ッ…), and none ends with an opening bracket or quote; doubled marks (…… ——) stay together. CSS `word-break: keep-all`, common in Korean books, keeps words whole (lines break between words). The text itself is unchanged for search, selection and read aloud.
- Parsed chapters are cached in a new format, so chapters cached by earlier versions are parsed again once.

### Upgrading from 0.6.x

- Nothing to change in your app. Books look different where they use these: a picture floated left and one floated right now sit side by side with the text between them (the second used to start below the first), paragraphs with CSS `clear` start below floated pictures, and Chinese, Japanese and Korean text breaks lines by the CJK rules (Korean books with `word-break: keep-all` now break between words).
- The content types gain optional fields (`TextBlock.keepAll`, and `clearFloats` on blocks) for apps that read blocks directly.
- Chapters cached by 0.6.x are parsed again once, on first open.

## 0.6.1 — 2026-12-07

### Reading

- **Two-page spreads:** `spread="auto"` now shows two pages from 760 wide (was 800), so an unfolded iPhone Duo keeps two pages with the reader centred between its side insets. Phones on their side still get one page (they are under 500 tall). The README shows how to centre the reader so the gap between the pages falls on the fold.

### Example app

- With two pages, the reader is centred between equal side insets, so on an unfolded iPhone Duo the gap between the pages is on the fold (it was about 30pt to the left, beside the camera's inset).
- The library screen keeps clear of side insets (the Duo's camera corner).

### Upgrading from 0.6.0

- Nothing to change. With `spread="auto"`, a reader 760–799 wide in landscape (and at least 500 tall) now shows two pages where it showed one. To keep the old limit, pass `spread={width >= 800 ? 'auto' : 'none'}` with the reader's width.

## 0.6.0 — 2026-12-07

### Rendering

- **Floated pictures:** a picture floated left or right (an `<img>` or `<svg>` with `float`, or a floated box holding just one picture, like Gutenberg's `figleft`/`figright`) sits at that side, sized by its CSS `width`, and the text after it wraps beside it, across paragraphs, until it is passed. Pictured initials (Alice's ornamental "A" before "LICE was beginning") now sit beside their text instead of above it. A picture too wide to leave room for text beside it (over 60% of the column, e.g. a big illustration on a phone or in a two-page spread) stays an ordinary centred picture, and pictures, rules and tables after a float start below it. Pages and the scrolled flow keep a float with the text beside it.
- **Floated pictures with captions:** a floated box holding a picture and a short caption after it (up to 300 characters: a `<figure>` with a `<figcaption>`, or Gutenberg's `figright` with a caption span, like Alice's "Curiouser and Curiouser") floats as a whole: the caption is set under the picture at its width, and the text wraps beside both. Text before the picture, more than one picture, a long text, or tables and lists in the box keep it in the flow.
- **Drop caps:** a floated first letter, from `::first-letter { float: left; font-size: … }` or a floated `<span>` at the start of a paragraph, is set large at the left with its top level with the first line's capitals, and the lines beside it wrap around it. An opening quote goes with the letter. The letter stays part of the text for search, selection, read aloud and screen readers.
- **CSS:** `::first-letter` (and the old `:first-letter`) rules are read; `float` is read for pictures and first letters.
- Parsed chapters are cached in a new format, so chapters cached by earlier versions are parsed again once.

### Upgrading from 0.5.x

- Nothing to change in your app. Books that float pictures or set drop caps now show them as designed: pictures at the side with text beside them (and their captions under them), large first letters beside the opening lines. Pictures too wide for text beside them look as before.
- The content types gain optional fields (`ImageBlock.float`, `TextBlock.dropCap`, `TextBlock.floatCaption`) for apps that read blocks directly.
- Chapters cached by 0.5.x are parsed again once, on first open.

## 0.5.0 — 2026-12-07

### Reading

- **Two-page spreads:** `spread="auto"` shows two pages side by side, like an open book, when the reader is landscape and at least 800×500 (tablets, an unfolded iPhone Duo; not a phone turned sideways); `spread="always"` always does, and `spread="none"` (the default) keeps one page. Text runs from the left page to the right one, each with the theme's margins, and a page turn moves a whole spread. Rotating or folding re-lays out and keeps the reading position. Selection, highlights, links, search, read aloud and screen readers work on both pages. The scrolled flow stays one column. `spreadColumns()` tells an app what the reader will do for a size (e.g. to show a one/two-page toggle only where it applies).

### Rendering

- **SVG images:** `<img src="….svg">` and inline `<svg>` drawings are drawn as vector images instead of an empty box. Pictures an SVG references are loaded from the book, and SVG text uses the system fonts. An `<svg>` that only frames an `<image>` (the usual cover page) still shows that image.
- **Tables:** tables are laid out as a grid instead of one line of text per row.
  - Column widths follow the cells' content, and a table is as wide as its content (as in browsers) unless the book gives it a width (`width` attribute or CSS, in % or a length). `margin: auto` or `align="center"` centres it. A table too wide even at its narrowest is set smaller (down to 55%), then squeezed.
  - Rows stay whole across page breaks, and header rows (`<thead>`, or a first row of `<th>`) repeat at the top of each page the table continues on.
  - `border="1"` tables get cell borders; others get a rule under the header. `colspan` and `rowspan` are supported, and a caption is centred over its table.
  - Tables used for page layout are read in order as ordinary paragraphs and pictures, as reading systems do: tables with a picture beside text in one or two columns (Gutenberg's illustration plates), nested tables, cells of prose, a single cell, or `role="presentation"`. A data table nested in one (Alice's contents beside the book's spine) is still a grid.
  - Cells work like other text: search, selection, highlights, links, footnotes, read aloud and screen readers, in both flows.
- Parsed chapters are cached in a new format, so chapters cached by earlier versions are parsed again once.

### Fixes

- **Oversized headings:** a heading or other large text whose longest word is wider than the page (a big title like "PUNISHMENT" on a phone) is set smaller until the word fits, instead of breaking mid-word. It never goes below the body text size, and text that already fits keeps its size.

### Upgrading from 0.4.x

- Nothing to change in your app. Two-page spreads are off unless you pass `spread="auto"` or `"always"`.
- Books look different where they use these: tables are grids instead of one line per row, SVG images are drawn instead of left empty, and oversized heading words shrink to fit narrow screens.
- Chapters cached by 0.4.x are parsed again once, on first open.

## 0.4.0 — 2026-12-06

### Reading

- **Tapping a highlight:** `onHighlightPress({ highlight, text, rect })` is called when one of your `highlights` is tapped, in both flows, with the bounds of its text to place a menu. Links inside a highlight still work as links, and read-aloud marks aren't pressable.
- **Engine:** `highlightAtPage()` and `highlightAtStrip()` find the highlight under a point.
- **Reanimated pager:** the opt-in UI-thread pager (`experimental={{ pager: 'reanimated' }}`) now supports text selection (long-press, drag to extend, handles; a tap or a page turn clears it), like the default pager.

### Fixes

- **Reanimated pager:** touches are measured on a view that doesn't move with the page strip, so taps on links, footnotes and highlights use the position under the finger. Before, positions were taken on the moving strip and came out wrong; selection was off by a line or more in testing.

### Upgrading from 0.3.x

- Nothing changes unless you pass `onHighlightPress`. Without it, a tap on a highlight turns the page or calls `onPress` as before.

## 0.3.0 — 2026-12-06

### Reading

- **Read aloud:** `ref.readAloud` reads the book with the system voice (`expo-speech`, a new optional peer dependency: `npx expo install expo-speech`, then a new development build).
  - Starts from the selection, the top of the page or a CFI, and goes on through the following chapters.
  - The sentence and the word being spoken are highlighted (`readAloudColors`), and the page follows the voice.
  - `pause()` / `resume()` (from the current word), `skip(±n)` sentences, `stop()`, and `setOptions({ rate, pitch, voice, language })`.
  - `onReadAloudChange` reports the status and the sentence being read.
  - `speechSynthesizer` plugs in another speech engine with the same API.
- **Sentences:** `sentencesOf(content)` splits a chapter into sentences with their positions (used by read aloud; also exported).
- **Word alignment:** word positions reported by the speech engine are snapped to the text, so the highlighted word stays right after URLs, where iOS reports positions a few characters off.

### Upgrading from 0.2.x

- Nothing changes unless you call `ref.readAloud`; `expo-speech` is only needed for that.

## 0.2.1 — 2026-12-06

### Fixes

- A chapter without text, such as a cover image, reports its start (`progress` and `chapterProgress` 0) instead of its end. Before the text index was built, a book's cover showed 7% (1 of 14 chapters) and the next page 0%.

### Docs

- The README explains how to bundle `.epub` files with an app: the Metro `assetExts` entry, a TypeScript module declaration, and opening the file with `expo-asset`.

## 0.2.0 — 2026-12-06

First release published to npm. 0.1.0 was never published, so the upgrade notes below only matter if you used it from git.

### Reading

- **Scrolled flow:** `flow="scrolled"` reads chapters as one continuous scroll; switching flows keeps the exact position.
- **Search:** `reader.search(query, { exact, wholeWords, signal })` streams hits for the whole book.
  - Matching ignores case and accents by default.
  - Each hit has a range CFI and an excerpt.
  - `display()` accepts range CFIs.
- **Highlights:** the `highlights` prop (`{ cfiRange, color?, id? }[]`) draws ranges behind the text in both flows, and they follow relayouts.
- **Text selection:**
  - Long-press selects a word. Drag to extend it (paginated flow), or use the handles in either flow; a tap clears it.
  - `onSelectionChange`, `selectionColor`, `getSelection()` / `clearSelection()`.
- **Footnote popups:** `onFootnote({ text, label, href, sectionIndex })` is called for tapped note references.
  - Recognised references: EPUB 3 `noteref`, `doc-noteref`, or a superscript / short-marker link.
  - Backlinks are stripped from the note text.
  - `<aside epub:type="footnote">` notes are hidden from the text.
- **Reading progress by text:**
  - `progress` is measured in characters of the book's linear text, so it is stable across font size, screen and flow.
  - New fields: `progressIsEstimate`, `chapterProgress`, `minutesLeftInChapter`, `minutesLeftInBook`.
  - Props `bookProgress` and `wordsPerMinute`; `ref.progressOf(cfi)`.

### Typography

- **Book stylesheets:** linked and embedded CSS is applied (a subset). Colours, font families and page margins follow the theme. Turn it off with `publisherStyles={false}`.
- **Hyphenation:** the `hyphenate` prop (e.g. `hyphenateSync` from the `hyphen` package) hyphenates at layout time without changing positions.
- **Publisher fonts:** `publisherFonts` uses the book's `@font-face` fonts, including IDPF/Adobe-obfuscated ones.
- **Superscripts and subscripts** are raised and lowered.
- **Small caps** are synthesized.

### Accessibility

- **Screen readers:** while VoiceOver or TalkBack runs, invisible accessible elements cover the page text (paragraphs, headings, images, links).
  - "Next page" / "Previous page" actions turn pages.
  - Focus follows page turns.
- **Reduce motion:** pages change without the slide.
- **New props:** `accessibilityLayer`, `respectSystemFontScale`.

### Performance

- **Time-sliced layout:** a page shows before its whole chapter is laid out.
- **Disk cache:** parsed chapters are cached on disk (with `expo-file-system`).
  - Capped at 64 MB, least recently used first.
  - `setContentCacheLimit()` / `clearContentCache()`.
- **Opt-in experiments:**
  - UI-thread page turns: `experimental={{ pager: 'reanimated' }}`, with the optional Reanimated / Worklets / Gesture Handler peers.
  - Off-thread parsing: `experimental={{ parseThread: 'worklet' }}`, which needs worklets bundle mode.
- Measurements: [`example/bench-results/README.md`](example/bench-results/README.md).

### Fixes

- Forward page turns on Android no longer flash a blank page.
- Highlights and selections ending a paragraph no longer stretch to the right margin.
- A long-press right after a jump in the scrolled flow is no longer ignored.

### Packaging

- **Typed errors:** `EpubError` has a `code` (`INVALID_ARCHIVE`, `INVALID_CONTAINER`, `INVALID_PACKAGE`, `RESOURCE_NOT_FOUND`, `DRM_PROTECTED`, `MISSING_DEPENDENCY`). DRM-encrypted books fail on open.
- **Parser-only entry:** `expo-epub-reader/core` has no React Native or Skia, for Node, servers and tests.
- **CommonJS build:** `build/` is now CommonJS, loadable by Node and any bundler. Apps keep using the TypeScript source via the `react-native` entry.
- **Notices:** the epub.js license notice is included in `THIRD_PARTY_NOTICES.md`.

### Upgrading from 0.1.0

- **`progress` changed meaning:** chapter-weighted before, text-weighted now. Percentages stored by an app will differ.
- **Two location reports:** `onLocationChange` can fire twice for one position. It reports an estimated page total, or `progressIsEstimate: true`, first, then the exact values.
- **Error type:** `ResourceNotFoundError` is now an `EpubError` (code `RESOURCE_NOT_FOUND`).
- **Cached chapters:** cached chapters from earlier builds are parsed again once.

## 0.1.0

- Initial version (not published): a TypeScript port of epub.js parsing (container, OPF, spine, nav/NCX, page-list, CFI), the XHTML → blocks content model, the Skia typesetter and paginator, `<EpubReader>` and `useEpub()`.
