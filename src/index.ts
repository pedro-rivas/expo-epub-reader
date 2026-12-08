// Core EPUB parsing (TypeScript port of epub.js) – no React Native dependencies.
export * from './core';

// Content model (XHTML → blocks)
export { htmlToBlocks, blockText, cfiAt, domPositionAt, locateDomPosition } from './content/htmlToBlocks';
export type { Anchor, Block, ChapterContent, ImageBlock, Run, RuleBlock, TextBlock } from './content/htmlToBlocks';
export type { RunStyle, BlockStyle } from './content/styles';

// Layout (Skia)
export { paginate, pageForPosition } from './layout/paginator';
export type { MeasuredBlock, MeasuredLine, MeasuredRow, Page, PagePosition, PageSlice, PaginateOptions } from './layout/paginator';
export { ChapterLayout, layoutChapter } from './layout/typesetter';
export type { AccessibilityItem, HitResult, Hyphenator, LaidOutBlock } from './layout/typesetter';
export { ImageCache } from './layout/images';
export { darkTheme, lightTheme, mergeTheme, sepiaTheme } from './layout/theme';
export type { ReaderMargins, ReaderTheme } from './layout/theme';

// Loaders + React
export { downloadEpub, loadBytes, openEpub, readFileBytes } from './loaders';
export type { EpubSource } from './loaders';
export { ReaderEngine } from './react/engine';
export { clearContentCache, DEFAULT_CONTENT_CACHE_BYTES, setContentCacheLimit } from './react/contentStore';
export { DEFAULT_HIGHLIGHT_COLOR, DEFAULT_SELECTION_COLOR, DEFAULT_WORDS_PER_MINUTE } from './react/engine';
export type { BookSearchOptions, BookTextIndex, CaretRect, Footnote, Highlight, HighlightHit, HighlightShape, ReaderLocation, ReaderSelection, ResolvedTarget, SearchHit, TextSelection } from './react/engine';
export { cfiForRange, comparePositions, locateRange, rangeText, unionRanges, wordRangeAt } from './content/ranges';
export type { ContentRange } from './content/ranges';
export { searchContent } from './content/search';
export { alignSpokenWord, sentenceIndexAt, sentencesOf, sentenceSubrange } from './content/sentences';
export type { Sentence, SentenceOptions } from './content/sentences';
export { noteElement, noteText } from './content/notes';
export { charsBefore, countWords, textStats } from './content/stats';
export { deobfuscateFont } from './core/fonts';
export type { FontObfuscation } from './core/fonts';
export type { TextStats } from './content/stats';
export type { ContentMatch, SearchOptions } from './content/search';
export { EpubReader } from './react/EpubReader';
export { AUTO_SPREAD_MIN, DEFAULT_READ_ALOUD_SENTENCE_COLOR, DEFAULT_READ_ALOUD_WORD_COLOR, spreadColumns } from './react/EpubReader';
export type { EpubReaderProps, EpubReaderRef, HighlightPress, ReadAloudControls, ReaderFlow, ReaderSpread } from './react/EpubReader';
export type { PageTurn, ViewRect } from './react/viewTypes';
export { ReadAloud, loadSpeech } from './react/readAloud';
export type { ReadAloudCallbacks, ReadAloudMark, ReadAloudOptions, ReadAloudState, ReadAloudStatus, SpeechSynthesizer } from './react/readAloud';
export { useEpub } from './react/useEpub';
export type { UseEpubResult } from './react/useEpub';
export { now as perfNow } from './perf';
export type { Metric, MetricListener, MetricName } from './perf';
export type { EngineOptions } from './react/engine';
export type { LayoutStats } from './layout/typesetter';
export { DEFAULT_EXPERIMENTS, LEGACY_EXPERIMENTS, resolveExperiments } from './experiments';
export type { ExperimentFlags } from './experiments';
export type { EngineStats, PageDrawable } from './react/engine';
