# expo-epub-reader

A native EPUB reader for Expo and React Native. Books are typeset and drawn with
[React Native Skia](https://wcandillon.github.io/react-native-skia/): no WebView, the same
pages on iOS and Android.

[![npm](https://img.shields.io/npm/v/expo-epub-reader.svg)](https://www.npmjs.com/package/expo-epub-reader)
[![CI](https://github.com/pedro-rivas/expo-epub-reader/actions/workflows/ci.yml/badge.svg)](https://github.com/pedro-rivas/expo-epub-reader/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/pedro-rivas/expo-epub-reader/blob/main/LICENSE)

<p align="center">
  <img src="https://raw.githubusercontent.com/pedro-rivas/expo-epub-reader/main/docs/media/page-curl.gif" width="260" alt="Turning a page of Alice's Adventures in Wonderland with the page curl" />
  &nbsp;
  <img src="https://raw.githubusercontent.com/pedro-rivas/expo-epub-reader/main/docs/media/light.png" width="260" alt="The first page of chapter one, with a drop cap and a boxed subtitle" />
  &nbsp;
  <img src="https://raw.githubusercontent.com/pedro-rivas/expo-epub-reader/main/docs/media/vertical.png" width="260" alt="Japanese text set vertically, with furigana beside the kanji" />
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/pedro-rivas/expo-epub-reader/main/docs/media/read-aloud.gif" width="200" alt="Read aloud: the sentence and the word being spoken are highlighted" />
  &nbsp;
  <img src="https://raw.githubusercontent.com/pedro-rivas/expo-epub-reader/main/docs/media/dark.png" width="200" alt="Dark theme" />
  &nbsp;
  <img src="https://raw.githubusercontent.com/pedro-rivas/expo-epub-reader/main/docs/media/settings-sepia.png" width="200" alt="Sepia theme with the example app's reading settings" />
  &nbsp;
  <img src="https://raw.githubusercontent.com/pedro-rivas/expo-epub-reader/main/docs/media/search-results.png" width="200" alt="Search results across the whole book" />
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/pedro-rivas/expo-epub-reader/main/docs/media/ipad-spread.png" width="700" alt="Two-page spread on an iPad in landscape" />
</p>

<sub>Screenshots from the example app on iOS, reading public-domain books from Project Gutenberg.</sub>

## Features

- **Reading:** paginated (swipe or tap) or continuous scrolling, switchable at any time without losing your place; two-page spreads on tablets and foldables; page curl or slide.
- **Typography:** the book's own CSS (a practical subset), embedded fonts (TrueType, OpenType, WOFF, WOFF2, obfuscated fonts), hyphenation, drop caps, floated pictures, boxes with borders and backgrounds, tables, SVG.
- **Languages:** CJK line breaking and justification, vertical Japanese and Chinese with right-to-left page turns, ruby (furigana).
- **Navigation:** table of contents, internal links, footnote popups, EPUB CFI locations, reading progress by text with "minutes left".
- **Interaction:** search across the book, highlights, text selection, read aloud with the system voice.
- **Accessibility:** VoiceOver and TalkBack read the page; reduce motion and system text size are respected.
- **Themes:** light, sepia and dark built in, or your own colours, fonts, size, line height and margins.
- **Performance:** time-sliced layout, a disk cache of parsed chapters, optional UI-thread page turns.
- **Parsing only:** `expo-epub-reader/core` parses EPUBs in Node or on a server, with no React Native.

## Install

In an Expo project:

```sh
npx expo install expo-epub-reader react-native-skia expo-file-system
```

The reader draws with native code, so it runs in a [development build](https://docs.expo.dev/develop/development-builds/introduction/), not in Expo Go:

```sh
npx expo run:ios       # or npx expo run:android, or an EAS build
```

That's all: no config plugin, Babel or `app.json` changes. `expo-file-system` lets you open books by `uri` or `url` and keeps a cache of parsed chapters; without it, pass the book's bytes (`{ bytes }`).

Add these for the features that need them:

| Feature | Install |
| --- | --- |
| Page curl, and UI-thread page turns | `npx expo install react-native-reanimated react-native-worklets react-native-gesture-handler` |
| Read aloud | `npx expo install expo-speech` |
| Books bundled with the app | `npx expo install expo-asset`, and see [Bundling a book with your app](#bundling-a-book-with-your-app) |

Rebuild the development build after adding any of them.

**Requirements:** React Native 0.79 or later, React 19, `react-native-skia` 3. Tested with Expo SDK 58 (React Native 0.88) on iOS and Android.

## Quick start

```tsx
import { useMemo, useRef } from 'react';
import { ActivityIndicator, Linking, Text } from 'react-native';
import { EpubReader, useEpub, sepiaTheme, type EpubReaderRef } from 'expo-epub-reader';

export function Reader({ uri, savedCfi }: { uri: string; savedCfi?: string }) {
  const source = useMemo(() => ({ uri }), [uri]); // a file:// uri, or { url } / { bytes }
  const { book, loading, error } = useEpub(source);
  const reader = useRef<EpubReaderRef>(null);

  if (!book) return loading ? <ActivityIndicator /> : <Text>{error?.message}</Text>;
  return (
    <EpubReader
      ref={reader}
      book={book}
      flow="paginated"                                 // or 'scrolled'; switch any time, the position is kept
      spread="auto"                                    // two pages side by side on tablets in landscape
      pageTurn="curl"                                  // pages curl like paper ('slide' by default)
      theme={{ ...sepiaTheme, fontSize: 20 }}
      initialLocation={savedCfi}                       // CFI, href#fragment or spine index
      onLocationChange={(loc) => saveLocation(loc.cfi)} // your storage; { cfi, page, totalPagesInSection, progress, minutesLeftInChapter, … }
      onLinkPress={(href) => Linking.openURL(href)}   // external links only
      onPress={toggleToolbar}                         // tap in the middle of the page: show your UI
    />
  );
}

// Navigation (paginated: next page · scrolled: one screen down)
reader.current?.next();
reader.current?.display(book.navigation.toc[3].href);
```

The [example app](https://github.com/pedro-rivas/expo-epub-reader/tree/main/example) is a complete reader built on the library: a library screen, a table of contents, search, highlights, footnote popups, read aloud and a reading settings sheet.

## How it works

- **`core/`:** a TypeScript port of [epub.js](https://github.com/futurepress/epub.js)'s parsing layer: container, OPF, spine, manifest, metadata, the EPUB3 nav and EPUB2 NCX table of contents, page-list and EPUB CFI. It has no DOM or browser dependencies (`@xmldom/xmldom` and `htmlparser2` for markup, `fflate` for unzipping).
- **`content/`:** turns chapter XHTML into styled blocks (headings, paragraphs, lists, tables, pictures, floats, drop caps) and applies the book's stylesheets through a small CSS engine.
- **`layout/`:** typesets the blocks with Skia's Paragraph API and paginates them: line-level page breaks, widows and orphans, headings kept with what follows, full-page pictures.
- **`react/`:** `<EpubReader>`, its paged and scrolled views, and `useEpub()`.

## Guides

### Bundling a book with your app

Metro doesn't bundle `.epub` files by default. Add the extension in `metro.config.js`:

```js
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.resolver.assetExts.push('epub');
module.exports = config;
```

Declare the module for TypeScript, for example in `declarations.d.ts`:

```ts
declare module '*.epub' {
  const asset: number;
  export default asset;
}
```

Then copy the asset to a local file with `expo-asset` (`npx expo install expo-asset`) and open that:

```tsx
import { Asset } from 'expo-asset';

const [uri, setUri] = useState<string | null>(null);
useEffect(() => {
  Asset.fromModule(require('./assets/book.epub'))
    .downloadAsync()
    .then((asset) => setUri(asset.localUri));
}, []);
const source = useMemo(() => (uri ? { uri } : null), [uri]);
const { book } = useEpub(source);
```

### Reading progress

`onLocationChange` reports progress by the book's text, so it stays the same when the font size, theme, screen or flow changes:

| Field | Meaning |
| --- | --- |
| `progress` | 0..1 through the book's linear chapters, by characters |
| `progressIsEstimate` | true until the text index is ready (`progress` is then estimated from chapter positions) |
| `chapterProgress` | 0..1 through the current chapter |
| `minutesLeftInChapter` | reading time left in the chapter, at `wordsPerMinute` (default 230) |
| `minutesLeftInBook` | reading time left in the book; undefined until the text index is ready |

- **Text index:** after the first page, the reader counts the text of every chapter in the background, one chapter per idle moment.
  - The counts are saved with the chapter cache, so the next open is instant.
  - When the index is ready, the current location is reported again with exact values.
  - Turn this off with `bookProgress={false}`.
- **`cfi` and `endCfi`:** where the page starts and ends (the end is exclusive: the start of the next page). A saved position is on screen when `EpubCFI.compare(saved, cfi) >= 0 && EpubCFI.compare(saved, endCfi) < 0`, for example to show a bookmark on its page after the font size changed.
- **`progressOf(cfi)`:** `reader.current.progressOf(cfi)` gives the percentage at any saved position, for example to label bookmarks or highlights.
- **Non-linear chapters:** chapters marked non-linear in the spine (notes, extras) don't count toward the total.

### Search and highlights

`search()` walks the whole book chapter by chapter, ignoring case and accents ("cafe" finds "Café"). Each hit has a range CFI: pass it to `display()` to go there, or to the `highlights` prop to mark it.

```tsx
const [hits, setHits] = useState<SearchHit[]>([]);

async function find(query: string, signal: AbortSignal) {
  const found: SearchHit[] = [];
  for await (const hit of reader.current!.search(query, { signal })) found.push(hit); // { cfi, excerpt, excerptMatch, sectionIndex, href }
  setHits(found);
}

<EpubReader
  ref={reader}
  book={book}
  highlights={useMemo(() => hits.map((h) => ({ cfiRange: h.cfi })), [hits])} // { cfiRange, color?, id? }
/>;

reader.current?.display(hits[0].cfi); // opens the page with the hit
```

- **Search options:** `{ exact, wholeWords, context, signal }`.
- **Highlights:** drawn behind the text, in paged and scrolled flows. They follow font, theme and size changes.
- **Colours:** any CSS colour; translucent ones work best on every theme. The default is `DEFAULT_HIGHLIGHT_COLOR`.
- **Saving highlights:** the app owns them. Store the `cfiRange` strings and pass them back in.
- **Tapping a highlight:** `onHighlightPress` gets your highlight object back, its text, and `rect`, the text's bounds relative to the reader, to place a menu (edit, note, delete). Links inside a highlight still work as links. Without the prop, a tap on a highlight turns the page or calls `onPress` as before.

  ```tsx
  <EpubReader
    highlights={marks}
    onHighlightPress={({ highlight, text, rect }) => openMenu(highlight.id, text, rect)}
  />
  ```
- **Without a reader:** `searchContent`, `cfiForRange` and `locateRange` work on a chapter's content model (`htmlToBlocks`).

### Footnotes

Pass `onFootnote` and tapping a note reference shows the note in a popup (your UI) instead of jumping to it:

```tsx
const [note, setNote] = useState<Footnote | null>(null); // { text, label, href, sectionIndex }

<EpubReader book={book} onFootnote={setNote} />;

// in your popup: note.label ("1"), note.text; "Go to note" → reader.current?.display(note.href)
```

- **Recognised references:**
  - links marked `epub:type="noteref"` or `role="doc-noteref"`
  - in books without semantics, internal links whose text is a short marker ("1", "[2]", "*", "†") and that are superscript, have a note-like class, or point at a note-like id (`#fn3`, `#note12`)
- **Note text:**
  - It comes from the target element, or the paragraph or list item around it.
  - Links back to the reference are dropped: `epub:type="backlink"`, arrows such as ↩, and the note's own number.
  - If no text is found, the link is followed as usual.
- **Hidden asides:** with `onFootnote`, `<aside epub:type="footnote">` notes (also endnote, rearnote and `role="doc-footnote"`) are left out of the text, as most reading apps do.
- **Without `onFootnote`:** nothing changes, and note references are followed like any other link.
- **Sample book:** the example app includes one with three note styles, `example/assets/samples/footnotes.epub`, built by `example/scripts/make-footnotes-sample.mjs`.

### Two-page spreads

In the paginated flow the reader can show two pages side by side, like an open book:

```tsx
<EpubReader book={book} spread="auto" />   // 'none' (default) · 'auto' · 'always'
```

- **`auto`:** two pages when the reader is landscape and at least 760×500 (`AUTO_SPREAD_MIN`). That covers tablets and an unfolded iPhone Duo, but not a phone turned sideways.
- **Layout:** each page has the theme's margins, and text runs from the left page to the right one.
- **Page turns:** a turn moves a whole spread, and `page` / `totalPagesInSection` count spreads.
- **Chapter starts:** a chapter starts on a left page, and a chapter that ends on a left page leaves the right one blank.
- **Size changes:** rotating, folding or resizing re-lays out the book and keeps the reading position.
- **Scrolled flow:** always one column.

To offer a one/two-page toggle only where it does something, ask `spreadColumns('auto', flow, width, height)` with the reader's size (from `onLayout`). Keep the reader inside the safe area on all sides. On the iPhone Duo the camera sits in a corner and iOS reports it as a side inset. With two pages, give the reader the larger side inset on both sides: it is then centred on the screen, and the gap between the pages falls on the fold (the example app does this).

### Page curl

```tsx
<EpubReader book={book} pageTurn="curl" />   // 'slide' (default) · 'curl'
```

With `pageTurn="curl"` the page curls like paper:

- **Swipes:** the corner nearest your finger lifts and follows it. Let go and the page curls the rest of the way over, or falls back if the swipe was short.
- **Going back:** the previous page curls back in from the side.
- **Taps and `next()` / `prev()`:** the bottom corner curls over.
- **The back of the page:** shows the theme's paper, with a trace of the print.
- **Right-to-left books:** (vertical Japanese and Chinese) curl from the left edge.
- **Two-page spreads:** the whole spread curls as one sheet.
- **Reduce motion:** pages change without curling.

The curl runs on the UI thread, so it needs the optional `react-native-reanimated`, `react-native-worklets` and `react-native-gesture-handler`. Without them, pages slide. The scrolled flow ignores `pageTurn`.

### Typography

- **Hyphenation:** pass a function that inserts soft hyphens, e.g. from the [`hyphen`](https://www.npmjs.com/package/hyphen) package:

  ```tsx
  import { hyphenateSync } from 'hyphen/en-us'; // one import per language

  <EpubReader book={book} hyphenate={hyphenateSync} />;
  ```

  - Body paragraphs are hyphenated at layout time, not headings or preformatted text. The book's text, CFIs, search, selection and progress don't change.
  - A hyphen is drawn at each hyphenated line end; Skia versions that draw their own are detected.
  - Keep the function identity stable, because changing it re-lays out the book.
- **Publisher fonts:** `publisherFonts` uses the fonts embedded in the book (`@font-face`, in TrueType, OpenType, WOFF or WOFF2) wherever its CSS asks for them; other text keeps the theme's fonts.
  - Obfuscated fonts (IDPF and Adobe schemes) are decoded.
  - With a `fontProvider`, the book's fonts are registered in it.
  - Fonts load once per book, when the first chapter is laid out.
- **Superscript and subscript** are raised and lowered. Skia's paragraph API has no baseline shift, so the glyphs are drawn as an offset copy while the line keeps its normal metrics.
- **Small caps** (`font-variant: small-caps`) are synthesized as reduced capitals, which works with any font.

### Accessibility

- **Screen readers:** pages are drawn on a canvas, so while VoiceOver or TalkBack is running the reader adds invisible accessible elements over the text.
  - **What's included:** one element per paragraph or heading (only the lines visible on that page or screen), one per image (its alt text), and one per link. Footnote references are read as "Note 1" and open the note.
  - **Page turns:** every element has "Next page" and "Previous page" actions (VoiceOver: swipe up or down with the Actions rotor; TalkBack: the actions menu).
  - **Toolbar:** double-tapping a paragraph or a magic tap calls `onPress`, so the app can show its toolbar.
  - **Focus:** after a turn, focus moves to the new page's first paragraph. At either end of the book the reader announces "Start of book" or "End of book".
  - **Turning it on or off:** `accessibilityLayer="always"` adds the elements for other assistive tech too (Switch Control, Voice Control); `"off"` disables them.
- **Reduce motion:** with the system "reduce motion" setting on, pages change without the slide animation.
- **System text size:** with `respectSystemFontScale`, `theme.fontSize` follows the system text size setting (Dynamic Type, Android font size). It's off by default, because reading apps usually have their own font-size control.

### Text selection

Long-press a word to select it. Keep the finger down and drag to extend the selection (paginated flow), or use the two handles in either flow. A tap or a page swipe clears it. The reader reports the selection; your app draws its own menu.

```tsx
const [selection, setSelection] = useState<ReaderSelection | null>(null); // { cfiRange, text, sectionIndex, rect }

<EpubReader
  ref={reader}
  book={book}
  onSelectionChange={setSelection}
  highlights={marks}
  selectionColor="rgba(0, 122, 255, 0.26)" // optional
/>;

// e.g. a "Highlight" button: keep the range, then dismiss the selection
setMarks((m) => [...m, { cfiRange: selection!.cfiRange }]);
reader.current?.clearSelection();
```

- **Placing the menu:** `selection.rect` is the selected text's bounds on screen, in the reader's coordinates (like `rect` in `onHighlightPress`). In the scrolled flow it's reported again when scrolling stops, and it's undefined while the selection is off screen.
- **Scope:** a selection stays within one chapter.
- **Clearing:** theme, size and flow changes clear the selection, and so do jumps.
- **Reanimated pager:** the opt-in UI-thread pager (`experimental={{ pager: 'reanimated' }}`) selects the same way: a finger held still selects, and a swipe that starts moving at once turns the page.

### Read aloud

The reader can read the book aloud with the system voice, sentence by sentence, from the current page, a selection or any CFI, and on through the following chapters. The sentence being read is highlighted, the word being spoken more strongly, and the page turns (or scrolls) to follow the voice.

It needs `expo-speech` (`npx expo install expo-speech`) and a new development build. [Watch a short demo](https://github.com/pedro-rivas/expo-epub-reader/blob/main/docs/media/read-aloud.mp4) (silent: the simulator recording has no sound).

```tsx
const [speech, setSpeech] = useState<ReadAloudState>({ status: 'idle' }); // { status, sentence?: { cfi, text, sectionIndex } }

<EpubReader ref={reader} book={book} onReadAloudChange={setSpeech} />;

reader.current?.readAloud.start({ rate: 1.1 });  // from the selection, else the top of the page
reader.current?.readAloud.start({ from: cfi });  // from a CFI (e.g. a bookmark)
reader.current?.readAloud.pause();                // resume() goes on from the current word
reader.current?.readAloud.skip(1);                // next sentence; skip(-1) goes back
reader.current?.readAloud.setOptions({ rate: 1.5, voice: id });
reader.current?.readAloud.stop();
```

- **Voices:** `voice` takes an identifier from `Speech.getAvailableVoicesAsync()`. The language defaults to the book's.
- **Colours:** `readAloudColors={{ sentence, word }}` changes the highlights; `null` hides one.
- **Sentences:** headings and paragraphs are read separately, and note markers (the "1" of a footnote link) are skipped. Abbreviations like "Mr." and "e.g." don't end a sentence.
- **Other voices:** `speechSynthesizer` takes any object with `expo-speech`'s `speak` / `stop` shape, for example a cloud voice.
- **Not covered yet:** reading on with the screen locked or the app in the background, and media controls on the lock screen (see [TODO.md](https://github.com/pedro-rivas/expo-epub-reader/blob/main/TODO.md)).

### Parsing only (Node, servers, no Skia)

The `expo-epub-reader/core` entry has the parser without React Native or Skia: use it in Node, on a server, or in tests. In an app, the main entry exports the same classes.

```ts
import { Book } from 'expo-epub-reader/core';

const book = await Book.open(bytes);              // Uint8Array | ArrayBuffer
book.metadata.title;                              // creators, language, publisher, …
book.navigation.toc;                              // NavItem[] (resolved hrefs, depth)
book.spine.get('#chapter1') ?? book.spine.get(2); // by idref / index / href / CFI
const doc = await book.spine.get(2)!.load();      // xmldom Document
await book.coverBytes();
await book.spine.get(2)!.find('rabbit');          // [{ cfi, excerpt }]
```

### Errors

Problems with the book itself reject with an `EpubError` whose `code` you can switch on:

```ts
import { isEpubError } from 'expo-epub-reader';

const { error } = useEpub(source);
if (isEpubError(error, 'DRM_PROTECTED')) showMessage('This book is protected by DRM.');
```

| `code` | Meaning |
| --- | --- |
| `INVALID_ARCHIVE` | not a zip file |
| `INVALID_CONTAINER` | no usable `META-INF/container.xml` (and no `.opf` to fall back to) |
| `INVALID_PACKAGE` | the OPF is missing, malformed, or lacks metadata/manifest/spine |
| `RESOURCE_NOT_FOUND` | a referenced file isn't in the archive (`ResourceNotFoundError`) |
| `DRM_PROTECTED` | content is encrypted (Adobe DRM, Readium LCP, …); font obfuscation alone is fine |
| `BOOK_CLOSED` | the book was read after `destroy()` |
| `MISSING_DEPENDENCY` | opening a `uri`/`url` without `expo-file-system` installed |

### epub.js → expo-epub-reader

| epub.js | here |
| --- | --- |
| `ePub(url)` + `book.loaded.*` | `await Book.open(bytes)` (everything parsed on open) |
| `book.packaging.metadata` | `book.metadata` (adds `creators[]`, `subjects[]`, `version`) |
| `book.navigation.toc` | same – hrefs are resolved archive paths |
| `book.spine.get(target)` | same (index, href, `#idref`, CFI) |
| `section.load()` | same – returns an xmldom `Document` |
| `new EpubCFI(str)`, `compare` | `new EpubCFI(str)`, `EpubCFI.compare`, `cfi.resolve(doc)` |
| `book.renderTo(el).display()` | `<EpubReader book={book} />` |

## Performance

- **Metrics:** `<EpubReader onMetric={…}>` and `ReaderEngine` report timing for each stage: open, read, parse, blocks, typeset, paginate, picture, commit, firstPage and resolve.
- **Benchmarks:** the example app includes an automated A/B benchmark (`example/bench/`, `example/scripts/bench.mjs`). Results and methodology are in [`example/bench-results/README.md`](https://github.com/pedro-rivas/expo-epub-reader/blob/main/example/bench-results/README.md).
- **Current defaults** (iOS Release, compared with the first version):
  - whole-book layout about 25% faster
  - typesetting about 44% faster
  - relayouts 19–27% faster
  - page turns about 16 ms beyond the slide animation

## Performance features

- **Time-sliced layout (default):**
  - Chapters are laid out in small slices, so a page can show before its whole chapter is laid out, and prefetching never blocks the JS thread for long.
  - While a chapter is still being laid out, `onLocationChange` may report an estimated `totalPagesInSection` first and the exact total a moment later.
- **Chapter cache (default, when `expo-file-system` is installed):**
  - Parsed chapters are stored in the app's cache directory, so reopening a book skips parsing (first page about 25–35% faster in the benchmarks).
  - The OS may clear it at any time.
  - It is capped at 64 MB (least recently used chapters are removed first); change the cap with `setContentCacheLimit(bytes)` and empty it with `clearContentCache()`.
  - Disable with `experimental={{ contentCache: 'off' }}`.
- **UI-thread page turns (opt-in):** with `react-native-reanimated`, `react-native-worklets` and `react-native-gesture-handler` installed, `experimental={{ pager: 'reanimated' }}` runs the drag and turn animation on the UI thread.
- **Off-thread parsing (experimental, opt-in):** `experimental={{ parseThread: 'worklet' }}` parses chapters on a background worklet runtime.
  - It needs react-native-worklets *bundle mode* in the app: see `example/babel.config.js` and `example/metro.config.js`.
  - It frees the JS thread, but delays the first page slightly.

Measurements and methodology: [`example/bench-results/README.md`](https://github.com/pedro-rivas/expo-epub-reader/blob/main/example/bench-results/README.md).

## Known limitations

- Book stylesheets are applied with a subset of CSS:
  - **Selectors:** type, class, id, attribute, descendant/child/sibling combinators, `:first-child`, `:last-child`, `:link` and `::first-letter` (for drop caps). Rules using anything else (other pseudo-elements, `:hover`, `:not()`, `:nth-child()`) are skipped.
  - **Properties:** the ones the renderer understands: alignment, text-indent, vertical margins, left margin, padding, font size/weight/style/variant, text-transform, text-decoration, line-height, page breaks, `display: none`/`block`, `float` with `width` for pictures and first letters, `clear`, and borders and backgrounds on block elements (below).
  - **Boxes:** a block element with a border or a background colour (a note, a sidebar, a code block, a heading with a rule under it) is drawn as a box behind its text, which is set inside its padding; `border` (each side's width, `solid`/`dashed`/`dotted`/`double` style and colour), `background-color` (or the colour in `background`), `padding`, `margin-right` and `border-radius` are applied, and boxes nest. A box that crosses a page break is drawn open at the break. On a light theme the book's light background colours and dark border colours are used; otherwise (a dark theme, or a dark background in the book) backgrounds are a faint wash of the theme's text colour and borders take the theme's muted colour, so the text stays readable. A picture that is a whole chapter (a cover page) is drawn without its box.
  - **Not supported:** background images and gradients, borders and backgrounds on inline elements (`<span>`) and table cells, outlines and shadows, and widths other than of tables and floated pictures.
  - **Reader control:** text colours, font families and page margins always follow the reader's theme. `text-align: justify` defers to `theme.textAlign`.
  - **Opting out:** set `publisherStyles={false}` to ignore book CSS.
- Floats: a floated picture (an `<img>`, `<svg>`, or a box holding just one picture) sits at the left or right with the text wrapping beside it, and a floated first letter (`::first-letter { float: left }` or a floated `<span>`) is a drop cap. A floated box holding a picture with a short caption after it floats as a whole, the caption under the picture. Other floated content (boxes of text, several pictures, long captions) is laid out as a full-width block, as is a picture too wide to leave room for text beside it (over 60% of the column). A left and a right float can be beside the same text, which runs between them; a float starts below another on the same side (or when there would be less than 8em for text between them), and CSS `clear` starts a paragraph or picture below the floats.
- Embedded fonts load from TrueType, OpenType, WOFF and WOFF2 files. WOFF2 is decoded in JavaScript (Hermes has no WebAssembly): tens of milliseconds for a book font, a few seconds for a complete CJK font, once per book; when an `@font-face` lists another format too, that one is used first. WOFF2 font collections aren't supported.
- Tables are laid out as a grid with content-based column widths; rows are never split across pages (a row taller than a page is cut), and a cell spanning rows keeps its text in its first row. Tables used for layout (pictures beside text, nested tables, prose in cells) are read in order instead; in a data table of three or more columns a picture shows as its alt text. Of table CSS only `width` and `margin: auto` are applied (not cell borders or backgrounds; a table inside a bordered box is drawn in that box); `border="1"` draws cell borders.
- Pictures on a dark page: a book's own `@media (prefers-color-scheme: dark)` rules are followed for pictures when the theme's `backgroundColor` is dark, whatever the system's setting is. `filter: invert(100%)` inverts the picture (black drawings without a background, as in Standard Ebooks' editions), and a `background` puts a sheet of the theme's text colour behind it. Other rules for dark pages are ignored: those colours are the theme's. A black drawing in a book that says nothing stays black.
- SVG images (files and inline `<svg>` drawings) are drawn with Skia's SVG renderer: shapes, paths, gradients, text and embedded pictures work; scripts, animation, CSS stylesheets inside the SVG and `<foreignObject>` don't.
- Chinese, Japanese and Korean text follows the CJK line-breaking rules (closing marks and small kana don't start a line, opening brackets don't end one, `word-break: keep-all` keeps Korean words whole). Justified Chinese and Japanese lines are stretched evenly between all their characters, the same on iOS and Android; Korean lines are stretched at their spaces.
- Ruby (furigana, `<ruby>`/`<rt>`, with `<rb>` and `<rp>`) is set small over its base, centred, or beside it in vertical text; a base is never broken across lines, and a reading wider than its base and half a character on each side is squeezed. Chapters with ruby get half a line of extra spacing for it. The readings are not part of the text (search, selection and read aloud see the base); `<rtc>` is treated like `<rt>`, and ruby inside table cells shows its base only.
- Vertical writing (`writing-mode: vertical-rl` on `html` or `body`, also `-epub-` and `-webkit-` prefixed) is laid out in columns, top to bottom and right to left, in paged reading: kana, kanji, Hangul and full-width forms stand upright with the font's vertical forms of brackets and punctuation, Latin words and numbers run sideways, and pictures stay upright. Pages of a vertical book (or of a book whose spine says `page-progression-direction="rtl"`) turn right to left: swipe right (or tap the left edge) for the next page, and a two-page spread starts on the right. Scrolled reading lays vertical chapters out horizontally. Not supported: upright digits (`text-combine-upright`), vertical text inside horizontal chapters (only whole chapters), floats and drop caps in vertical chapters, and `vertical-lr` (Mongolian). Box borders keep their sides turned with the text (a `border-top` is drawn on the right).
- Fixed-layout (pre-paginated) EPUBs, MathML, audio and video, and right-to-left scripts (Arabic, Hebrew) are not rendered specially. Right-to-left page turns are supported for vertical books and books whose spine says `page-progression-direction="rtl"`.
- DRM-protected books can't be opened (they fail with `DRM_PROTECTED`).

## Development

```sh
npm install
npm test          # unit and real-book integration tests
npm run typecheck
npm run lint
cd example && npm install && npx expo run:ios   # or run:android
```

- **Example books:** the example app bundles three public-domain books from Project Gutenberg (EPUB3 with illustrations, EPUB3, EPUB2 with an NCX) in `example/assets/books/`, plus generated sample books for footnotes, SVG, tables, floats, CJK, boxes, web fonts and vertical writing (`example/scripts/make-*-sample.mjs`).
- **Changes:** see [CHANGELOG.md](https://github.com/pedro-rivas/expo-epub-reader/blob/main/CHANGELOG.md). Planned work is in [TODO.md](https://github.com/pedro-rivas/expo-epub-reader/blob/main/TODO.md).
- **Releases:** published from version tags by GitHub Actions; see [RELEASING.md](https://github.com/pedro-rivas/expo-epub-reader/blob/main/RELEASING.md).
- **Contributing:** issues and pull requests are welcome. Please run `npm test`, `npm run typecheck` and `npm run lint` before opening a pull request.

## License

MIT. The EPUB parser in `src/core/` is a port of [epub.js](https://github.com/futurepress/epub.js) (BSD); see [THIRD_PARTY_NOTICES.md](https://github.com/pedro-rivas/expo-epub-reader/blob/main/THIRD_PARTY_NOTICES.md).
