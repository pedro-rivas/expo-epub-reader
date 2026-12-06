# Changelog

## Unreleased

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
