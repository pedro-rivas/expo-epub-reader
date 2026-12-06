# Changelog

## Unreleased

- **Typography:**
  - **Hyphenation:** a `hyphenate` prop (e.g. `hyphenateSync` from the `hyphen` package) inserts soft hyphens at layout time, without changing the book's text or positions; hyphens are drawn at broken line ends.
  - **Publisher fonts:** `publisherFonts` loads `@font-face` fonts embedded in the book, including obfuscated ones (IDPF/Adobe), and uses them where the book's CSS asks for them.
  - **Superscripts and subscripts** are raised and lowered.
  - **Small caps** are synthesized.
  - **Exports:** `Hyphenator`, `deobfuscateFont`, `FontObfuscation`; `Book.fontBytes()` and `Book.obfuscatedFonts`; a new `fonts` metric.
- **Accessibility:**
  - **Screen readers:** while VoiceOver or TalkBack is running, invisible accessible elements cover the page text: paragraphs and headings (the visible lines), images (alt text) and links (footnote references read as "Note N" and open the note).
    - "Next page" and "Previous page" actions turn pages; double tap or magic tap calls `onPress`.
    - Focus moves to the new page after a turn.
    - Works in paged (both pagers) and scrolled flows.
  - **Reduce motion** turns pages without the slide.
  - **New props:** `accessibilityLayer` (`'auto' | 'always' | 'off'`) and `respectSystemFontScale`.
- **Stable reading progress:** `ReaderLocation.progress` is measured in characters of the book's linear text, so it no longer depends on the page size, and chapters are no longer weighted equally. New fields: `progressIsEstimate`, `chapterProgress`, `minutesLeftInChapter`, `minutesLeftInBook`. A text index is built in the background after the first page and cached, after which the location is re-reported. New props `bookProgress` and `wordsPerMinute`, and `ref.progressOf(cfi)`.
- **Footnote popups:** `onFootnote({ text, label, href, sectionIndex })` is called when a note reference is tapped (EPUB 3 `noteref`, `doc-noteref`, or a superscript/short-marker link to a note). Backlinks are stripped from the note text. With it set, `<aside epub:type="footnote">` notes are hidden from the text. Note markers get a larger tap area. Helpers `noteElement` / `noteText` are exported. The content cache format is bumped (cached chapters are re-parsed once).
- **Fix:** in the scrolled flow, a long-press right after opening or switching flow is no longer cancelled by the list settling its scroll position.
- **Text selection:** long-press selects a word; drag to extend (paginated) or use the handles (both flows); a tap clears it. `onSelectionChange({ cfiRange, text, sectionIndex } | null)`, `selectionColor`, and `getSelection()` / `clearSelection()` on the ref. Exported helpers: `wordRangeAt`, `comparePositions`, `unionRanges`.
- **Fix:** highlights and selections that end at the end of a paragraph no longer stretch to the right margin (seen on Android).
- **Search:** `reader.search(query, { exact, wholeWords, signal })` streams hits for the whole book (ignoring case and accents by default), each with a range CFI and an excerpt. `display()` accepts range CFIs and opens the page with the range's start.
- **Highlights:** the `highlights` prop (`{ cfiRange, color?, id? }[]`) draws text ranges behind the text in paged and scrolled flows; they follow relayouts. Range helpers `cfiForRange`, `locateRange`, `rangeText` and `searchContent` are exported.
- **Fix:** forward page turns on Android no longer flash a blank page for a frame or two.
- **Scrolled flow:** `flow="scrolled"` reads chapters as one continuous scroll; switching flows keeps the position.
- **Book stylesheets:** linked and embedded CSS is applied (a subset: alignment, indents, vertical margins, font size/weight/style, text-transform, line-height, page breaks, `display: none`). Colours, font families and page margins stay under the reader's theme. `publisherStyles={false}` turns it off.
- **Faster defaults:**
  - Chapters are laid out in time slices, so a page shows before its whole chapter is laid out. `onLocationChange` may report an estimated `totalPagesInSection` first, then the exact total.
  - Parsed chapters are cached on disk (with `expo-file-system`), so reopening a book skips parsing. The cache is capped at 64 MB with least-recently-used eviction; `setContentCacheLimit(bytes)` and `clearContentCache()` are exported.
- **Typed errors:** problems with a book reject with an `EpubError` carrying a `code` (`INVALID_ARCHIVE`, `INVALID_CONTAINER`, `INVALID_PACKAGE`, `RESOURCE_NOT_FOUND`, `DRM_PROTECTED`, `MISSING_DEPENDENCY`). DRM-encrypted books now fail on open with `DRM_PROTECTED`. `ResourceNotFoundError` is now an `EpubError`.
- **UI-thread page turns (opt-in):** with `react-native-reanimated`, `react-native-worklets` and `react-native-gesture-handler` installed (optional peers), `experimental={{ pager: 'reanimated' }}` runs the drag and turn animation on the UI thread.
- **Off-thread parsing (experimental, opt-in):** `experimental={{ parseThread: 'worklet' }}` parses chapters on a background worklet runtime. It needs react-native-worklets *bundle mode* in the app (see `example/babel.config.js` and `example/metro.config.js`).
- **Packaging:** `exports` map; repository links and license holder fixed; the epub.js license notice is included (`THIRD_PARTY_NOTICES.md`).

Measurements and methodology: [`example/bench-results/README.md`](example/bench-results/README.md).

## 0.1.0

- Initial release: TypeScript port of epub.js parsing (container, OPF, spine, nav/NCX, page-list, CFI), XHTML → blocks content model, Skia typesetter + paginator, `<EpubReader>` and `useEpub()`.
