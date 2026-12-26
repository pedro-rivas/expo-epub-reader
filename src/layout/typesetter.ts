/**
 * Skia typesetter: turns content blocks into laid-out SkParagraphs, paginates them and
 * paints pages. Measuring follows the react-native-skia examples:
 * `ParagraphBuilder.Make → pushStyle/addText/pop → build → layout(width) → getLineMetrics`.
 */
import {
  FontSlant,
  FontWeight,
  PlaceholderAlignment,
  Skia,
  TextAlign,
  TextBaseline,
  TextDecoration,
  type SkCanvas,
  type SkParagraph,
  type SkParagraphBuilder,
  type SkRect,
  type SkTextStyle,
  type SkTypefaceFontProvider,
} from 'react-native-skia';

import { DEFAULT_EXPERIMENTS, type ExperimentFlags } from '../experiments';
import { now } from '../perf';
import { blocksInRange, flowLayout, positionAtY, yForPosition, type Flow } from './flow';
import { drawPageImage, pageImageSize, type ImageCache, type ImageHold, type PageImage } from './images';
import { cjkJoins, joinedLetters, WORD_JOINER } from './linebreak';
import { Paginator, paginate, pageForPosition, type MeasuredBlock, type MeasuredLine, type Page, type PagePosition, type PageSlice } from './paginator';
import type { ReaderTheme } from './theme';
import { turnedTheme, uprightAt, verticalForm } from './vertical';
import {
  blockText,
  cfiAt,
  type Block,
  type Box,
  type BoxBorder,
  type ChapterContent,
  type ImageBlock,
  type Run,
  type TextBlock,
  stepPositionAt,
} from '../content/htmlToBlocks';
import type { RunStyle } from '../content/styles';
import { EpubCFI } from '../core/epubcfi';
import type { Section } from '../core/section';

export interface LaidOutBlock {
  block: Block;
  /** Left offset inside the content area. */
  x: number;
  width: number;
  height: number;
  paragraph?: SkParagraph;
  /** Number of leading placeholder code units (text-indent) before the block text. */
  textOffset: number;
  /** Paragraph-index → block-char-index converter (handles UTF-8 metrics). */
  toBlockIndex?: (paragraphIndex: number) => number;
  /** Block char index → UTF-16 paragraph index (indent placeholder, inserted soft hyphens). */
  toPara?: (blockIndex: number) => number;
  /** UTF-16 paragraph index → block char index (for glyph positions). */
  fromPara?: (paragraphIndex: number) => number;
  /** Hyphens to draw at the end of lines broken at a soft hyphen (paragraph coordinates). */
  hyphenMarks?: { x: number; y: number; paragraph: SkParagraph }[];
  image?: PageImage | null;
  imageWidth?: number;
  imageHeight?: number;
  lines: MeasuredLine[];
  /** Horizontal extent of each line's text (paragraph coordinates), for range rects. */
  lineSpans?: { top: number; bottom: number; left: number; right: number }[];
  /**
   * Table cells: the cell box (x and width in the content area). The block's box is the
   * whole row (`height` is the row height); the text sits `padTop` below its top.
   */
  cell?: CellBox;
  /** A floated picture: the text after it wraps beside it (it doesn't push the text down). */
  float?: 'left' | 'right';
  /** A float with a caption: the height of the picture and its caption together. */
  floatHeight?: number;
  /** A floated picture's caption: set under it, `top` below the float's top. */
  floatPart?: { top: number };
  /** The block starts below a float it would otherwise sit beside. */
  clear?: boolean;
  /** A drop cap: its letters' own paragraph, drawn at the block's left, `y` below its top. */
  dropCap?: { paragraph: SkParagraph; y: number };
  /**
   * A picture in a vertical chapter: drawn turned back, so it stands upright (its picture
   * is `imageHeight` wide and `imageWidth` tall on the page).
   */
  turned?: boolean;
  /** Each run's style, in a vertical chapter (its upright characters are drawn apart) or with ruby. */
  runStyles?: SkTextStyle[];
}

export interface CellBox {
  x: number;
  width: number;
  padTop: number;
  table: number;
  /** First cell of its row. */
  rowStart: boolean;
  repeat: boolean;
  border: boolean;
  /** The last header row (a rule is drawn under it in tables without borders). */
  headerEnd: boolean;
}

/** Cell padding, in em. */
const CELL_PAD_X = 0.45;
const CELL_PAD_Y = 0.3;

/** Release a laid-out block's paragraphs. */
function disposeLaidOut(lb: LaidOutBlock): void {
  try {
    lb.paragraph?.dispose?.();
    lb.dropCap?.paragraph.dispose?.();
    for (const m of lb.hyphenMarks ?? []) m.paragraph.dispose?.();
  } catch {
    // already released
  }
}

/**
 * Lay out one table: column widths from the cells' shortest and longest lines (like CSS
 * auto layout, filling the column width), then each cell at its column width. Returns the
 * laid-out cell blocks, each as tall as its row.
 */
function layoutTable(
  cells: TextBlock[],
  theme: ReaderTheme,
  contentWidth: number,
  parentCtx: TypesetContext,
  baseFontSize = theme.fontSize,
  shrinkPasses = 3,
): Map<TextBlock, LaidOutBlock> {
  // no hyphenation in cells: it would let columns shrink below whole words ("De-parts");
  // a smaller pass needs its own style caches, keyed by run style
  const smaller = theme.fontSize !== baseFontSize;
  const ctx: TypesetContext = smaller ? { ...parentCtx, hyphenate: null, styles: new WeakMap(), builders: new Map() } : { ...parentCtx, hyphenate: null };
  const em = theme.fontSize;
  let padX = CELL_PAD_X * em;
  const padY = CELL_PAD_Y * em;
  const x0 = (cells[0]?.marginLeft ?? 0) * em;
  const avail = Math.max(80, contentWidth - x0);
  const cols = Math.max(1, ...cells.map((c) => c.cell!.cols));

  // intrinsic widths of each cell's text
  const intrinsic = cells.map((c) => {
    const probe = buildTextBlock(c, theme, 100000 + c.marginLeft * em, ctx);
    const w = { min: probe.paragraph?.getMinIntrinsicWidth() ?? 0, max: probe.paragraph?.getMaxIntrinsicWidth() ?? 0 };
    disposeLaidOut(probe);
    return w;
  });
  const colMin = new Array<number>(cols).fill(2 * padX);
  const colMax = new Array<number>(cols).fill(2 * padX);
  // single-column cells first, then spanning cells take what they still need
  const order = cells.map((_, i) => i).sort((a, b) => cells[a].cell!.colspan - cells[b].cell!.colspan);
  for (const i of order) {
    const { col, colspan } = cells[i].cell!;
    const span: number[] = [];
    for (let c = col; c < Math.min(cols, col + colspan); c++) span.push(c);
    if (!span.length) continue;
    // a caption wraps to the table's width: only its longest word widens the table
    for (const [arr, want] of [
      [colMin, intrinsic[i].min],
      [colMax, cells[i].cell!.caption ? 0 : intrinsic[i].max],
    ] as const) {
      const have = span.reduce((n, c) => n + arr[c], 0);
      const need = want + 2 * padX + 1; // + 1 px: at exactly its width a word can still wrap
      if (need > have) for (const c of span) arr[c] += (need - have) / span.length;
    }
  }
  for (let c = 0; c < cols; c++) colMax[c] = Math.max(colMax[c], colMin[c]);
  const sumMin = colMin.reduce((a, b) => a + b, 0);
  const sumMax = colMax.reduce((a, b) => a + b, 0);
  const minFontSize = baseFontSize * 0.55;
  if (sumMin > avail && shrinkPasses > 0 && theme.fontSize > minFontSize + 0.01) {
    // too wide even with every column at its longest word: set the table smaller (down
    // to 55%) rather than cutting words; bold or short words don't shrink exactly in
    // proportion, so try again at the new size
    const fontSize = Math.max(minFontSize, theme.fontSize * (avail / sumMin) * 0.98);
    return layoutTable(cells, { ...theme, fontSize }, contentWidth, parentCtx, baseFontSize, shrinkPasses - 1);
  }
  // the table's width: its own (CSS / attribute), else as wide as its content (CSS auto
  // layout), never narrower than its longest words nor wider than the page
  const own = cells[0]?.cell!.width;
  const wanted = own ? ('pct' in own ? (avail * own.pct) / 100 : own.em * baseFontSize) : sumMax;
  const target = Math.min(avail, Math.max(sumMin, wanted));
  let widths: number[];
  if (sumMax <= target) widths = colMax.map((m) => m + ((target - sumMax) * m) / sumMax);
  else if (sumMin <= target) widths = colMin.map((m, c) => m + ((colMax[c] - m) * (target - sumMin)) / Math.max(1e-6, sumMax - sumMin));
  else {
    // still too wide: take the room from the cell padding first, then squeeze (words are cut)
    const text = colMin.map((m) => m - 2 * padX);
    const sumText = text.reduce((a, b) => a + b, 0);
    const k = (avail - sumText) / (cols * 2 * padX);
    if (k >= 0.2) {
      padX *= Math.min(1, k);
      widths = text.map((t) => t + 2 * padX);
    } else widths = colMin.map((m) => (m * avail) / sumMin);
  }
  const colX: number[] = [];
  const tableWidth = widths.reduce((a, b) => a + b, 0);
  let x = x0 + (cells[0]?.cell!.center ? Math.max(0, (avail - tableWidth) / 2) : 0);
  for (const w of widths) {
    colX.push(x);
    x += w;
  }

  const out = new Map<TextBlock, LaidOutBlock>();
  const rowHeight = new Map<number, number>();
  const laid = cells.map((c) => {
    const { col, colspan, row } = c.cell!;
    let w = 0;
    for (let k = col; k < Math.min(cols, col + colspan); k++) w += widths[k];
    const inner = Math.max(1, w - 2 * padX);
    const lb = buildTextBlock(c, theme, inner + c.marginLeft * em, ctx);
    rowHeight.set(row, Math.max(rowHeight.get(row) ?? 0, lb.height + 2 * padY));
    return { lb, x: colX[Math.min(col, cols - 1)], w, inner };
  });
  const lastHeaderRow = cells.reduce((r, c) => (c.cell!.header ? Math.max(r, c.cell!.row) : r), -1);
  let prevRow: number | undefined; // (a caption is row -1)
  laid.forEach(({ lb, x: cx, w, inner }, i) => {
    const cell = cells[i].cell!;
    lb.x = cx + padX;
    lb.width = inner;
    lb.height = rowHeight.get(cell.row)!;
    lb.cell = {
      x: cx,
      width: w,
      padTop: padY,
      table: cell.table,
      rowStart: cell.row !== prevRow,
      repeat: cell.repeat,
      border: cell.border,
      headerEnd: cell.header && cell.row === lastHeaderRow,
    };
    prevRow = cell.row;
    out.set(cells[i], lb);
  });
  return out;
}

export interface HitResult {
  block: number;
  charIndex: number;
  href?: string;
  /** The link is a note reference; `label` is its text ("1", "*"). */
  noteref?: boolean;
  label?: string;
}

/**
 * What a screen reader sees on a page or scroll tile: paragraphs and headings (the lines
 * that are visible there), images (alt text) and links, with their rectangles.
 */
export interface AccessibilityItem {
  kind: 'text' | 'heading' | 'image' | 'link';
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  headingLevel?: number;
  href?: string;
  /** A note reference (footnote marker); `text` is its label. */
  noteref?: boolean;
}

/**
 * Inserts soft hyphens (U+00AD) where words may break, e.g. `hyphenateSync` from the
 * `hyphen` package. Called per text run of body paragraphs.
 */
export type Hyphenator = (text: string) => string;

export interface TypesetOptions {
  width: number;
  height: number;
  theme: ReaderTheme;
  fontProvider?: SkTypefaceFontProvider | null;
  hyphenate?: Hyphenator | null;
  images: ImageCache;
  experiments?: ExperimentFlags;
  /**
   * Columns per page (default 1). With 2 a page is a two-page spread: each half has the
   * theme's margins and text runs from the left half to the right one (`rtl`: the right
   * half to the left one).
   */
  columns?: number;
  /**
   * Lay out chapters written vertically (`ChapterContent.vertical`) in vertical columns, right
   * to left (paginated reading); otherwise they are laid out horizontally.
   */
  vertical?: boolean;
  /** Pages progress right to left: a spread's first column is its right half. */
  rtl?: boolean;
}

/** Width of one column of text: the page split into `columns` halves, each with the margins. */
function columnWidth(width: number, theme: ReaderTheme, columns = 1): number {
  const n = Math.max(1, Math.floor(columns));
  return (width - n * (theme.margins.left + theme.margins.right)) / n;
}

/** Per-chapter typesetting state used by the experiment variants. */
interface TypesetContext {
  flags: ExperimentFlags;
  reuseBuilders: boolean;
  fontProvider?: SkTypefaceFontProvider | null;
  hyphenate?: Hyphenator | null;
  builders: Map<TextAlign, SkParagraphBuilder>;
  styles: WeakMap<RunStyle, Map<string, SkTextStyle>>;
  /** A vertical chapter: upright characters are laid out invisibly (drawn one by one, upright). */
  vertical?: boolean;
  /** The chapter has ruby: extra line height (em) for the readings above the lines. */
  rubyRoom?: number;
}

// ---------------------------------------------------------------- index units --

let indexUnits: 'utf16' | 'utf8' | undefined;

/**
 * Skia's LineMetrics indices may be UTF-8 byte offsets depending on the platform
 * build. Detect once with a two-line paragraph whose first line contains a 2-byte char.
 */
function detectIndexUnits(): 'utf16' | 'utf8' {
  if (indexUnits) return indexUnits;
  try {
    const p = Skia.ParagraphBuilder.Make({}).pushStyle({ fontSize: 14 }).addText('é\nab').pop().build();
    p.layout(1000);
    const lines = p.getLineMetrics();
    indexUnits = lines[1] && lines[1].startIndex === 3 ? 'utf8' : 'utf16';
    p.dispose?.();
  } catch {
    indexUnits = 'utf16';
  }
  return indexUnits;
}

function utf8ToUtf16Mapper(text: string): (i: number) => number {
  // byte offset → utf16 offset; built lazily only for non-ASCII text
  if (!/[^\x00-\x7f]/.test(text)) return (i) => i;
  const map: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const code = text.codePointAt(i)!;
    const bytes = code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
    for (let b = 0; b < bytes; b++) map.push(i);
    if (code > 0xffff) i++; // surrogate pair
  }
  return (byte) => (byte >= map.length ? text.length : map[byte]);
}

// ---------------------------------------------------------------- styling -------

let systemFamilies: Set<string> | undefined;
const resolvedFamilies = new Map<string, string[]>();

/** First family of `list` that is installed (case-insensitive), cached per list. */
function resolveFamilies(list: string[]): string[] {
  const key = list.join('\u0000');
  const hit = resolvedFamilies.get(key);
  if (hit) return hit;
  if (!systemFamilies) {
    systemFamilies = new Set();
    try {
      const mgr = Skia.FontMgr.System();
      for (let i = 0; i < mgr.countFamilies(); i++) systemFamilies.add(mgr.getFamilyName(i).toLowerCase());
    } catch {
      // keep empty: fall back to the full list
    }
  }
  const found = list.find((f) => systemFamilies!.has(f.toLowerCase()));
  const out = found ? [found] : list;
  resolvedFamilies.set(key, out);
  return out;
}

function familiesFor(
  style: RunStyle,
  theme: ReaderTheme,
  heading: boolean,
  flags: ExperimentFlags = DEFAULT_EXPERIMENTS,
  hasFontProvider = false,
): string[] {
  const list = familiesForList(style, theme, heading);
  // Resolution only knows system fonts; with a custom provider keep the full list so
  // the app's own families are not skipped.
  return flags.fontResolution === 'resolved' && !hasFontProvider ? resolveFamilies(list) : list;
}

function familiesForList(style: RunStyle, theme: ReaderTheme, heading: boolean): string[] {
  const base =
    style.family === 'monospace'
      ? theme.monospaceFamilies
      : style.family === 'sans-serif'
        ? theme.sansSerifFamilies
        : heading && theme.headingFontFamilies
          ? theme.headingFontFamilies
          : theme.fontFamilies;
  return style.families ? [...style.families, ...base] : base;
}

function safeColor(value: string | undefined, fallback: string) {
  if (value) {
    try {
      return Skia.Color(value);
    } catch {
      // invalid CSS color
    }
  }
  return Skia.Color(fallback);
}

function textStyleFor(run: Run, theme: ReaderTheme, heading: boolean, lineHeight: number, ctx?: TypesetContext): SkTextStyle {
  if (ctx?.flags.styleCache) {
    let perStyle = ctx.styles.get(run.style);
    if (!perStyle) {
      perStyle = new Map();
      ctx.styles.set(run.style, perStyle);
    }
    const key = `${heading ? 1 : 0}|${lineHeight}|${run.style.link && run.href ? 1 : 0}`;
    let cached = perStyle.get(key);
    if (!cached) {
      cached = makeTextStyle(run, theme, heading, lineHeight, ctx.flags, !!ctx.fontProvider);
      perStyle.set(key, cached);
    }
    return cached;
  }
  return makeTextStyle(run, theme, heading, lineHeight, ctx?.flags ?? DEFAULT_EXPERIMENTS, !!ctx?.fontProvider);
}

function makeTextStyle(
  run: Run,
  theme: ReaderTheme,
  heading: boolean,
  lineHeight: number,
  flags: ExperimentFlags,
  hasFontProvider: boolean,
): SkTextStyle {
  const s = run.style;
  const color = safeColor(s.link && run.href ? theme.linkColor : s.color, s.link && run.href ? theme.linkColor : theme.textColor);
  let decoration = TextDecoration.NoDecoration;
  if (s.underline) decoration |= TextDecoration.Underline;
  if (s.strike) decoration |= TextDecoration.LineThrough;
  const style: SkTextStyle = {
    color,
    fontSize: theme.fontSize * s.fontScale,
    fontFamilies: familiesFor(s, theme, heading, flags, hasFontProvider),
    fontStyle: {
      weight: s.bold ? FontWeight.Bold : FontWeight.Normal,
      slant: s.italic ? FontSlant.Italic : FontSlant.Upright,
    },
    heightMultiplier: lineHeight,
    halfLeading: true,
  };
  if (decoration !== TextDecoration.NoDecoration) {
    style.decoration = decoration;
    style.decorationColor = color;
  }
  // small caps are synthesized in addSmallCaps (most fonts have no 'smcp' feature)
  if (s.verticalAlign) {
    // Skia's paragraph API has no baseline shift: draw the glyphs transparent and paint a
    // sharp shadow raised (or lowered) by part of the run's size. Line metrics, hit tests
    // and selection keep the unshifted box, which is what CSS super/sub do to line boxes.
    const size = style.fontSize ?? theme.fontSize;
    const dy = s.verticalAlign === 'super' ? -SUPER_SHIFT * size : SUB_SHIFT * size;
    style.shadows = [{ color, offset: Skia.Point(0, dy), blurRadius: 0 }];
    style.color = Skia.Color('transparent');
    if (style.decoration !== undefined) style.decorationColor = color;
  }
  return style;
}

/** Superscript raise / subscript drop, as a fraction of the (already reduced) run size. */
const SUPER_SHIFT = 0.5;
const SUB_SHIFT = 0.25;

function alignFor(block: TextBlock, theme: ReaderTheme): TextAlign {
  switch (block.align) {
    case 'center':
      return TextAlign.Center;
    case 'right':
      return TextAlign.Right;
    case 'justify':
      return TextAlign.Justify;
    case 'left':
      return TextAlign.Left;
    default:
      return theme.textAlign === 'justify' && !block.headingLevel && block.tag !== 'pre' ? TextAlign.Justify : TextAlign.Start;
  }
}

// ---------------------------------------------------------------- building ------

function builderFor(ctx: TypesetContext, align: TextAlign): SkParagraphBuilder {
  const make = () =>
    ctx.fontProvider
      ? Skia.ParagraphBuilder.Make({ textAlign: align }, ctx.fontProvider)
      : Skia.ParagraphBuilder.Make({ textAlign: align });
  if (!ctx.reuseBuilders) return make();
  let b = ctx.builders.get(align);
  if (!b) {
    b = make();
    ctx.builders.set(align, b);
  }
  return b;
}

const SHY = '\u00ad';
const TRANSPARENT = Skia.Color('transparent');

function safeHyphenate(fn: Hyphenator, text: string): string {
  try {
    const out = fn(text);
    // only accept output that is the input plus soft hyphens
    return typeof out === 'string' && out.replace(/\u00ad/g, '') === text.replace(/\u00ad/g, '') ? out : text;
  } catch {
    return text;
  }
}

/** Size of synthesized small capitals relative to the run's size. */
const SMALL_CAPS_SCALE = 0.78;

/**
 * Small caps, synthesized: lower-case letters become capitals at a reduced size, other
 * characters keep the run's style. Characters are mapped one to one (letters whose
 * capital is more than one character, like "ß", stay as they are), so paragraph indices
 * still match the text.
 */
function addSmallCaps(builder: SkParagraphBuilder, text: string, style: SkTextStyle, theme: ReaderTheme): void {
  const small: SkTextStyle = { ...style, fontSize: (style.fontSize ?? theme.fontSize) * SMALL_CAPS_SCALE };
  let i = 0;
  while (i < text.length) {
    const lower = isLowerSingle(text[i]);
    let j = i + 1;
    while (j < text.length && isLowerSingle(text[j]) === lower) j++;
    const part = text.slice(i, j);
    builder.pushStyle(lower ? small : style);
    builder.addText(lower ? part.toUpperCase() : part);
    builder.pop();
    i = j;
  }
}

/** A lower-case letter whose capital is a single UTF-16 unit. */
function isLowerSingle(ch: string): boolean {
  const up = ch.toUpperCase();
  return up !== ch && up.length === 1;
}

/** Block char index → paragraph index of a laid-out block. */
const toPara = (lb: LaidOutBlock, i: number) => (lb.toPara ? lb.toPara(i) : i + lb.textOffset);

/** Index of the run containing block char `i`. */
function runAt(block: TextBlock, i: number): number {
  let pos = 0;
  for (let r = 0; r < block.runs.length; r++) {
    pos += block.runs[r].text.length;
    if (i < pos) return r;
  }
  return block.runs.length - 1;
}

/** A one-glyph paragraph "‐" in a run's style, for hyphens at soft-hyphen breaks. */
function hyphenParagraph(style: SkTextStyle, ctx: TypesetContext): SkParagraph {
  const b = ctx.fontProvider ? Skia.ParagraphBuilder.Make({}, ctx.fontProvider) : Skia.ParagraphBuilder.Make({});
  b.pushStyle(style).addText('-').pop();
  const p = b.build();
  p.layout(1000);
  return p;
}

let shyRendered: boolean | undefined;
/**
 * Whether this Skia build draws a hyphen itself when it breaks a line at a soft hyphen
 * (newer SkParagraph does; older builds break silently). Measured once.
 */
function skiaDrawsSoftHyphens(ctx: TypesetContext): boolean {
  if (shyRendered !== undefined) return shyRendered;
  try {
    const make = (text: string) => {
      const b = ctx.fontProvider ? Skia.ParagraphBuilder.Make({}, ctx.fontProvider) : Skia.ParagraphBuilder.Make({});
      b.pushStyle({ fontSize: 20, fontFamilies: ['serif', 'sans-serif'] }).addText(text).pop();
      return b.build();
    };
    const plain = make('aaaa');
    plain.layout(1000);
    const broken = make('aaaa\u00adaaaa');
    broken.layout(plain.getMaxIntrinsicWidth() + 2);
    const lines = broken.getLineMetrics();
    shyRendered = lines.length > 1 && lines[0].width > plain.getMaxIntrinsicWidth() + 1;
    plain.dispose?.();
    broken.dispose?.();
  } catch {
    shyRendered = false;
  }
  return shyRendered;
}

/** Passes for fitting large text whose longest word is wider than the column. */
const FIT_PASSES = 3;
const UNBOUNDED = 1e6;

function scaledStyle(style: SkTextStyle, scale: number): SkTextStyle {
  if (scale === 1) return style;
  const out: SkTextStyle = { ...style, fontSize: (style.fontSize ?? 0) * scale };
  if (style.shadows) out.shadows = style.shadows.map((sh) => ({ ...sh, offset: sh.offset && Skia.Point(sh.offset.x * scale, sh.offset.y * scale) }));
  return out;
}

/**
 * Text wrapping beside floats: on each side, the block's lines whose top is above `until`
 * (px from the block's top) are shortened by `width` (the float and its gap, from the
 * content area's edge). A left and a right float can both be beside the same lines.
 */
interface Wrap {
  left?: { width: number; until: number };
  right?: { width: number; until: number };
}

const OBJECT = '\ufffc';

/**
 * How a paragraph is set beyond its text: an alignment other than the block's, and letter
 * spacing for ranges of the block's text (inter-character justification of CJK lines).
 */
interface ComposeLook {
  align?: TextAlign;
  /** Sorted, non-overlapping block ranges [start, end) and their extra letter spacing (px). */
  spacing?: { start: number; end: number; ls: number }[];
}

/** A text block's paragraph and how its positions map to the block's text. */
interface Composed {
  paragraph: SkParagraph;
  paraText: string;
  runStyles: SkTextStyle[];
  textOffset: number;
  /** Block index each inserted code unit (soft hyphen, float spacer, CJK joiner) precedes, in order. */
  inserted: number[];
  /** Some soft hyphens were inserted. */
  hyphenated: boolean;
  /** The float spacers it was built with (block positions and widths). */
  spacerAt: number[];
  spacerWidths: number[];
}

/**
 * Build a text block's paragraph. `spacers` are block positions where a placeholder
 * `spacerWidth` wide is inserted (the lines beside a float start or end with one).
 */
function composeParagraph(
  block: TextBlock,
  theme: ReaderTheme,
  ctx: TypesetContext,
  scale: number,
  hyphenate: Hyphenator | null,
  spacers: number[] = [],
  spacerWidth: number | number[] = 0,
  hidden = 0,
  joins: number[] = [],
  look: ComposeLook = {},
): Composed {
  const em = theme.fontSize;
  const heading = block.headingLevel !== undefined;
  const lineHeight = (block.lineHeight ?? (heading ? Math.max(1.2, theme.lineHeight - 0.2) : theme.lineHeight)) + (ctx.rubyRoom ?? 0);
  const builder = builderFor(ctx, look.align ?? alignFor(block, theme));
  const spacing = look.spacing ?? [];
  let nextSpacing = 0;
  let textOffset = 0;
  const indentPx = block.indent * em;
  if (indentPx > 0.5) {
    builder.addPlaceholder(indentPx, 1, PlaceholderAlignment.Baseline, TextBaseline.Alphabetic, 0);
    textOffset = 1;
  }
  // soft hyphens and spacers are only in the paragraph (the content model keeps the book's
  // text), so positions are mapped between the two through `inserted`
  const inserted: number[] = [];
  let hyphenated = false;
  const runStyles: SkTextStyle[] = [];
  let paraText = textOffset ? OBJECT : '';
  let blockPos = 0;
  let nextSpacer = 0;
  let nextJoin = 0;
  const addSpacer = () => {
    const width = typeof spacerWidth === 'number' ? spacerWidth : spacerWidth[nextSpacer];
    builder.addPlaceholder(width, 1, PlaceholderAlignment.Baseline, TextBaseline.Alphabetic, 0);
    inserted.push(spacers[nextSpacer++]);
    paraText += OBJECT;
  };
  for (const run of block.runs) {
    const runStyle = scaledStyle(textStyleFor(run, theme, heading, lineHeight, ctx), scale);
    runStyles.push(runStyle);
    const text = hyphenate ? safeHyphenate(hyphenate, run.text) : run.text;
    // emit the run in pieces: a spacer goes before the block char it precedes (after a soft
    // hyphen inserted there, which ends the line before); a drop cap's letters (`hidden`)
    // stay in the paragraph, invisible and without width (they are drawn apart)
    let piece = '';
    let pieceHidden = false;
    let pieceSpacing = 0;
    let pieceUpright = false;
    const flush = () => {
      if (!piece) return;
      let style = pieceSpacing ? { ...runStyle, letterSpacing: (runStyle.letterSpacing ?? 0) + pieceSpacing } : runStyle;
      if (pieceUpright) style = { ...style, color: TRANSPARENT, shadows: undefined };
      if (pieceHidden) {
        builder.pushStyle({ ...style, fontSize: 0.01, color: Skia.Color('transparent'), shadows: undefined, decoration: TextDecoration.NoDecoration });
        builder.addText(piece);
        builder.pop();
      } else if (run.style.smallCaps) addSmallCaps(builder, piece, style, theme);
      else {
        builder.pushStyle(style);
        builder.addText(piece);
        builder.pop();
      }
      paraText += piece;
      piece = '';
    };
    let k = 0;
    for (let i = 0; i < text.length; i++) {
      if (text !== run.text && text[i] === SHY && run.text[k] !== SHY) {
        if (joinedLetters(text[i - 1], text[i + 1])) continue;
        inserted.push(blockPos + k);
        hyphenated = true;
        piece += SHY;
        continue;
      }
      if (nextSpacer < spacers.length && spacers[nextSpacer] <= blockPos + k) {
        flush();
        while (nextSpacer < spacers.length && spacers[nextSpacer] <= blockPos + k) addSpacer();
      }
      if (blockPos + k < hidden !== pieceHidden) {
        flush();
        pieceHidden = !pieceHidden;
      }
      // inter-character justification: each justified line's own letter spacing
      while (nextSpacing < spacing.length && spacing[nextSpacing].end <= blockPos + k) nextSpacing++;
      const ls = nextSpacing < spacing.length && spacing[nextSpacing].start <= blockPos + k ? spacing[nextSpacing].ls : 0;
      if (ls !== pieceSpacing) {
        flush();
        pieceSpacing = ls;
      }
      // vertical writing: upright characters take their place invisibly (drawn apart, upright)
      const upright = !!ctx.vertical && uprightAt(text, i);
      if (upright !== pieceUpright) {
        flush();
        pieceUpright = upright;
      }
      // CJK line-breaking rules: an invisible joiner where the line must not break
      while (nextJoin < joins.length && joins[nextJoin] < blockPos + k) nextJoin++;
      if (nextJoin < joins.length && joins[nextJoin] === blockPos + k) {
        inserted.push(blockPos + k);
        if (pieceSpacing) {
          // without the line's spacing: it would widen the gap it sits in
          flush();
          const ls = pieceSpacing;
          pieceSpacing = 0;
          piece = WORD_JOINER;
          flush();
          pieceSpacing = ls;
        } else piece += WORD_JOINER;
        nextJoin++;
      }
      piece += text[i];
      k++;
    }
    flush();
    blockPos += run.text.length;
  }
  while (nextSpacer < spacers.length) addSpacer();
  const paragraph = builder.build();
  if (ctx.reuseBuilders) builder.reset();
  const spacerWidths = typeof spacerWidth === 'number' ? spacers.map(() => spacerWidth) : spacerWidth;
  return { paragraph, paraText, runStyles, textOffset, inserted, hyphenated, spacerAt: spacers, spacerWidths };
}

/** The paragraph's lines beside floats start and end with their spacers (laid out already). */
function spacersEndLines(c: Composed, lines: { left?: number; right?: number }[]): boolean {
  const fromSkia = detectIndexUnits() === 'utf8' ? utf8ToUtf16Mapper(c.paraText) : (i: number) => i;
  const metrics = c.paragraph.getLineMetrics();
  for (let i = 0; i < lines.length; i++) {
    const m = metrics[i];
    if (!m) return false;
    if (lines[i].right !== undefined && c.paraText[fromSkia(m.endExcludingWhitespaces ?? m.endIndex) - 1] !== OBJECT) return false;
    if (lines[i].left !== undefined) {
      let start = fromSkia(m.startIndex);
      if (start < c.textOffset) start = c.textOffset; // (after a first-line indent)
      if (c.paraText[start] !== OBJECT) return false;
    }
  }
  return true;
}

/** Text that is justified between characters: kana and CJK ideographs (not Hangul). */
const INTER_CHARACTER = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
function needsInterCharacter(text: string): boolean {
  return INTER_CHARACTER.test(text);
}

/**
 * Inter-character justification: a paragraph laid out unjustified at `w` is set again with
 * each full line's spare width spread as letter spacing over its characters (not the last
 * line, nor a line ended by a line break, nor a line with too much spare to spread). The
 * spacing makes no line wider than `w`, so the lines break where they did; if one doesn't
 * (rounding), the paragraph is left unjustified. Returns the new paragraph, or null.
 */
function justifyLines(
  c: Composed,
  w: number,
  em: number,
  compose: (at: number[], widths: number[], spacing: NonNullable<ComposeLook['spacing']>) => Composed,
): Composed | null {
  const fromSkia = detectIndexUnits() === 'utf8' ? utf8ToUtf16Mapper(c.paraText) : (i: number) => i;
  const fromPara = paraMapper(c);
  const metrics = c.paragraph.getLineMetrics();
  const spacing: NonNullable<ComposeLook['spacing']> = [];
  for (let li = 0; li < metrics.length - 1; li++) {
    const m = metrics[li];
    if (m.isHardBreak) continue;
    const from = fromSkia(m.startIndex);
    const to = fromSkia(m.endExcludingWhitespaces ?? m.endIndex);
    // every character in the paragraph's line takes the spacing (soft hyphens too, not
    // float spacers or joiners)
    const units = Array.from(c.paraText.slice(from, to).replace(new RegExp(`[${OBJECT}${WORD_JOINER}]`, 'g'), '')).length;
    const slack = w - m.width - 0.5;
    const ls = units > 1 ? slack / units : 0;
    if (ls <= 0.01 || ls > em * 0.5) continue;
    spacing.push({ start: fromPara(from), end: fromPara(to), ls });
  }
  if (!spacing.length) return null;
  const j = compose(c.spacerAt, c.spacerWidths, spacing);
  j.paragraph.layout(w);
  const before = metrics.map((m) => fromPara(fromSkia(m.startIndex)));
  const jFromSkia = detectIndexUnits() === 'utf8' ? utf8ToUtf16Mapper(j.paraText) : (i: number) => i;
  const jFromPara = paraMapper(j);
  const after = j.paragraph.getLineMetrics().map((m) => jFromPara(jFromSkia(m.startIndex)));
  if (after.length !== before.length || after.some((p, i) => p !== before[i])) {
    j.paragraph.dispose?.();
    return null;
  }
  return j;
}

/** Lines of a paragraph laid out at `w` (tops and block positions). */
function lineBreaks(c: Composed): { top: number; start: number; end: number }[] {
  const fromPara = paraMapper(c);
  const fromSkia = detectIndexUnits() === 'utf8' ? utf8ToUtf16Mapper(c.paraText) : (i: number) => i;
  return c.paragraph.getLineMetrics().map((m) => ({
    top: m.baseline - m.ascent,
    start: fromPara(fromSkia(m.startIndex)),
    end: fromPara(fromSkia(m.endExcludingWhitespaces ?? m.endIndex)),
  }));
}

function countBelow(arr: number[], v: number, inclusive: boolean): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (inclusive ? arr[mid] <= v : arr[mid] < v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** UTF-16 paragraph index → block index. */
function paraMapper(c: Composed): (p: number) => number {
  // UTF-16 paragraph index of the i-th inserted unit = its block index + offset + units before it
  const insertedPara = c.inserted.map((b, i) => b + c.textOffset + i);
  return (p: number) => Math.max(0, p - c.textOffset - countBelow(insertedPara, p, false));
}

/** Ruby is set at this share of its base's size, in the leading above the line. */
const RUBY_SCALE = 0.5;
/** Top of a CJK character's em box above the baseline, in em (ideographic ascent). */
const EM_TOP = 0.88;

/** Joins that also keep each ruby base on one line (its reading goes over all of it). */
function withRubyJoins(joins: number[], block: TextBlock): number[] {
  if (!block.ruby?.length) return joins;
  const all = new Set(joins);
  for (const r of block.ruby) for (let i = r.start + 1; i < r.end; i++) all.add(i);
  return [...all].sort((a, b) => a - b);
}

/**
 * Lay out a text block. Text set larger than the body (headings, titles) whose longest word
 * doesn't fit the column is set again smaller, never below the body size, so a word like
 * "PUNISHMENT" in a 2.5em heading stays whole on a narrow screen instead of breaking mid-word.
 * With a `wrap`, the lines beside a float are shortened (a spacer at their start or end).
 */
function buildTextBlock(block: TextBlock, theme: ReaderTheme, width: number, ctx: TypesetContext, wrap?: Wrap, scale = 1, passes = FIT_PASSES): LaidOutBlock {
  const em = theme.fontSize;
  const x = block.marginLeft * em;
  // cells are laid out at their column width, however narrow; other blocks keep a floor
  const w = Math.max(block.cell ? 1 : 40, width - x);
  const heading = block.headingLevel !== undefined;
  const hyphenate = ctx.hyphenate && !heading && block.tag !== 'pre' ? ctx.hyphenate : null;
  const indentPx = block.indent * em;

  const length = block.runs.reduce((n, r) => n + r.text.length, 0);
  const capLength = block.dropCap && !block.cell && !wrap && !ctx.vertical && block.dropCap < length ? block.dropCap : 0;
  const text = blockText(block);
  const joins = withRubyJoins(cjkJoins(text, block.keepAll), block);
  // justified CJK (Chinese, Japanese): set unjustified, then each full line spaced evenly
  // between its characters (Skia's own justification stretches spaces only on iOS, and only
  // around ideographs on Android); Korean justifies at its spaces like Latin text
  const interCharacter = !block.cell && alignFor(block, theme) === TextAlign.Justify && needsInterCharacter(text);
  const look: ComposeLook = interCharacter ? { align: TextAlign.Left } : {};
  let c = composeParagraph(block, theme, ctx, scale, hyphenate, [], 0, capLength, joins, look);
  if (passes > 0 && !block.cell && block.tag !== 'pre') {
    const largest = Math.max(...c.runStyles.map((st) => st.fontSize ?? em));
    const floor = em / largest; // the body size, as a factor of the current size
    if (floor < 0.99) {
      // the longest word, measured unbroken (once laid out at `w` Skia reports the pieces)
      c.paragraph.layout(UNBOUNDED);
      // (that width leaves out a first-line indent, which may share the word's line)
      const room = w - (c.textOffset ? indentPx : 0);
      const longest = c.paragraph.getMinIntrinsicWidth();
      if (longest > room + 0.5 && room > 0) {
        c.paragraph.dispose?.();
        return buildTextBlock(block, theme, width, ctx, wrap, scale * Math.max(floor, (room / longest) * 0.98), passes - 1);
      }
    }
  }

  // ---- drop cap: its letters set large at the left, their tops level with the first line's
  // capitals; the lines beside them wrap like beside a float
  let dropCap: LaidOutBlock['dropCap'];
  if (capLength) {
    const cap = composeDropCap(block, theme, ctx, scale, capLength);
    c.paragraph.layout(w);
    const first = c.paragraph.getLineMetrics()[0];
    const capLine = cap.paragraph.getLineMetrics()[0];
    if (first && capLine) {
      const bodySize = c.runStyles[runAt(block, capLength)]?.fontSize ?? em;
      const y = first.baseline - CAP_HEIGHT * bodySize - (capLine.baseline - CAP_HEIGHT * cap.size);
      dropCap = { paragraph: cap.paragraph, y };
      // (a line is beside it if it starts above its baseline: capitals don't descend)
      wrap = { left: { width: cap.width + DROP_CAP_GAP * em, until: y + capLine.baseline } };
    } else cap.paragraph.dispose?.();
  }

  // ---- wrap beside floats: find the lines beside them at the narrower width, then set the
  // paragraph again at full width with a spacer starting (left) or ending (right) each line.
  // Where one float ends before the other, the lines below it are measured again at their
  // own width ("bands"), the lines above keeping their breaks with spacers for what ended.
  const sides: { side: 'left' | 'right'; width: number; until: number }[] = [];
  if (wrap?.left && wrap.left.until > 0) {
    // the float covers the content area's edge; a block indented past part of it needs less
    const width = Math.max(0, wrap.left.width - x);
    if (width > 0.5) sides.push({ side: 'left', width, until: wrap.left.until });
  }
  if (wrap?.right && wrap.right.until > 0 && wrap.right.width > 0.5) sides.push({ side: 'right', ...wrap.right });
  /** Lines beside floats: where they start and end, and their spacers' widths. */
  const besides: { start: number; end: number; left?: number; right?: number }[] = [];
  const spacersFor = (lines: typeof besides, keep: (side: 'left' | 'right') => boolean) => {
    const at: number[] = [];
    const widths: number[] = [];
    for (const l of lines) {
      if (l.left !== undefined && keep('left')) {
        at.push(l.start);
        widths.push(l.left);
      }
      if (l.right !== undefined && keep('right')) {
        at.push(l.end);
        widths.push(l.right);
      }
    }
    return { at, widths };
  };
  if (sides.length && w - sides.reduce((n, sd) => n + sd.width, 0) > 2 * em) {
    for (const until of [...new Set(sides.map((sd) => sd.until))].sort((p, q) => p - q)) {
      const active = sides.filter((sd) => sd.until >= until);
      const left = active.find((sd) => sd.side === 'left');
      const right = active.find((sd) => sd.side === 'right');
      // the lines above keep their breaks: spacers for the floats they had that have ended
      const { at, widths } = spacersFor(besides, (side) => !active.some((sd) => sd.side === side));
      if (at.length) {
        c.paragraph.dispose?.();
        c = composeParagraph(block, theme, ctx, scale, hyphenate, at, widths, capLength, joins, look);
      }
      c.paragraph.layout(w - active.reduce((n, sd) => n + sd.width, 0));
      const lines = lineBreaks(c);
      // (a line ending with a spacer is shaped apart from the word after it: a pixel more
      // keeps a word that only just missed the narrow line from fitting after the spacer)
      for (let i = besides.length; i < lines.length && lines[i].top < until - 0.5; i++) {
        besides.push({ start: lines[i].start, end: lines[i].end, left: left?.width, right: right ? right.width + 1 : undefined });
      }
    }
    if (besides.length) {
      for (const extra of [0, 2, 5]) {
        const lines = extra ? besides.map((l) => (l.right === undefined ? l : { ...l, right: l.right + extra })) : besides;
        const { at, widths } = spacersFor(lines, () => true);
        c.paragraph.dispose?.();
        c = composeParagraph(block, theme, ctx, scale, hyphenate, at, widths, capLength, joins, look);
        c.paragraph.layout(w);
        if (spacersEndLines(c, lines)) {
          if (extra) besides.splice(0, besides.length, ...lines);
          break;
        }
      }
    }
  }
  if (interCharacter) {
    c.paragraph.layout(w);
    const justified = justifyLines(c, w, em, (at, widths, spacing) =>
      composeParagraph(block, theme, ctx, scale, hyphenate, at, widths, capLength, joins, { ...look, spacing }),
    );
    if (justified) {
      c.paragraph.dispose?.();
      c = justified;
    }
  }
  const { paragraph, paraText, runStyles, textOffset, inserted } = c;
  paragraph.layout(w);

  const fromSkia = detectIndexUnits() === 'utf8' ? utf8ToUtf16Mapper(paraText) : (i: number) => i;
  const toPara = (b: number) => b + textOffset + countBelow(inserted, b, true);
  const fromPara = paraMapper(c);
  const toBlockIndex = (i: number) => fromPara(fromSkia(i));

  const metrics = paragraph.getLineMetrics();
  const lines: MeasuredLine[] = [];
  // a line's text extent leaves out its float spacer
  const spacerAtPara = (k: number) => paraText[k] === OBJECT && k >= textOffset;
  const spacerAt = (i: number) => spacerAtPara(fromSkia(i));
  const lineSpans = metrics.map((m, li) => {
    let left = m.left;
    let right = m.left + m.width;
    const beside = besides[li];
    if (beside) {
      const end = m.endExcludingWhitespaces ?? m.endIndex;
      if (beside.left !== undefined && (spacerAt(m.startIndex) || (m.startIndex === 0 && textOffset && spacerAtPara(textOffset)))) left += beside.left;
      if (beside.right !== undefined && end > 0 && spacerAt(end - 1)) right -= beside.right;
    }
    return { top: m.baseline - m.ascent, bottom: m.baseline + m.descent, left, right };
  });
  let prevBottom = 0;
  for (const m of metrics) {
    const bottom = Math.max(prevBottom, m.baseline + m.descent);
    lines.push({
      top: prevBottom,
      bottom,
      start: toBlockIndex(m.startIndex),
      end: toBlockIndex(m.endIncludingNewline ?? m.endIndex),
    });
    prevBottom = bottom;
  }
  // (a short paragraph is as tall as its drop cap)
  const height = Math.max(paragraph.getHeight(), prevBottom, dropCap ? dropCap.y + dropCap.paragraph.getHeight() : 0);
  if (lines.length) lines[lines.length - 1].bottom = height;

  // lines broken at a soft hyphen: draw the hyphen when Skia doesn't
  let hyphenMarks: LaidOutBlock['hyphenMarks'];
  if (c.hyphenated && !skiaDrawsSoftHyphens(ctx)) {
    metrics.forEach((m, li) => {
      let end = fromSkia(m.endExcludingWhitespaces ?? m.endIndex);
      // (a line beside a right float ends with its spacer, after the hyphen)
      if (besides[li]?.right !== undefined && paraText[end - 1] === OBJECT) end--;
      if (paraText[end - 1] !== SHY && paraText[end] !== SHY) return;
      const runIndex = runAt(block, fromPara(end - 1));
      const mark = hyphenParagraph(runStyles[runIndex] ?? runStyles[0], ctx);
      const markBaseline = mark.getLineMetrics()[0]?.baseline ?? 0;
      (hyphenMarks ??= []).push({ x: lineSpans[li].right, y: m.baseline - markBaseline, paragraph: mark });
    });
  }
  const lb: LaidOutBlock = { block, x, width: w, height, paragraph, textOffset, toBlockIndex, toPara, fromPara, lines, lineSpans, hyphenMarks, dropCap };
  if (ctx.vertical || block.ruby?.length) lb.runStyles = runStyles;
  return lb;
}

/** Capital height as a share of the font size (for lining a drop cap up with the text). */
const CAP_HEIGHT = 0.7;
/** Space between a drop cap and the text beside it (em). */
const DROP_CAP_GAP = 0.2;

/** A drop cap's letters as their own paragraph (at their own size, tight line height). */
function composeDropCap(block: TextBlock, theme: ReaderTheme, ctx: TypesetContext, scale: number, length: number): { paragraph: SkParagraph; width: number; size: number } {
  const builder = Skia.ParagraphBuilder.Make({ textAlign: TextAlign.Left }, ...(ctx.fontProvider ? [ctx.fontProvider] : []));
  const heading = block.headingLevel !== undefined;
  let pos = 0;
  let size = 0;
  for (const run of block.runs) {
    if (pos >= length) break;
    const text = run.text.slice(0, length - pos).trimStart();
    pos += run.text.length;
    if (!text) continue;
    const style = scaledStyle(textStyleFor(run, theme, heading, 1, ctx), scale);
    size = Math.max(size, style.fontSize ?? theme.fontSize);
    builder.pushStyle({ ...style, heightMultiplier: 1, halfLeading: false });
    builder.addText(text);
    builder.pop();
  }
  const paragraph = builder.build();
  paragraph.layout(UNBOUNDED);
  return { paragraph, width: paragraph.getMaxIntrinsicWidth(), size: size || theme.fontSize };
}

// ---------------------------------------------------------------- boxes --

/** Rough lightness of a Skia colour (0 black … 1 white). */
function lightness(c: Float32Array | number[]): number {
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

function parseColor(css: string | undefined): Float32Array | undefined {
  if (!css) return undefined;
  try {
    return Skia.Color(css) as Float32Array;
  } catch {
    return undefined;
  }
}

/** The theme's page is dark, as in night mode. */
function isDarkPage(theme: ReaderTheme): boolean {
  const page = parseColor(theme.backgroundColor);
  return !!page && lightness(page) < 0.5;
}

/**
 * A box's background as drawn: the book's colour on a light theme when it is light too
 * (the theme's dark text reads on it); otherwise a faint wash of the theme's text colour,
 * so a box stays visible and its text readable in dark and sepia themes alike.
 */
function boxFill(css: string, theme: ReaderTheme): Float32Array | undefined {
  const c = parseColor(css);
  if (!c || c[3] < 0.05) return undefined;
  const page = parseColor(theme.backgroundColor) ?? Skia.Color('white');
  if (lightness(page) > 0.6 && lightness(c) > 0.6) {
    // (a white box on a white page: nothing to draw)
    return Math.abs(lightness(c) - lightness(page)) < 0.01 && c[3] > 0.99 ? undefined : c;
  }
  const tint = new Float32Array(parseColor(theme.textColor) ?? Skia.Color('black'));
  tint[3] = 0.1;
  return tint;
}

/** A border's colour: the book's on a light theme when it shows there, else the theme's muted colour. */
function borderColor(css: string | undefined, theme: ReaderTheme): Float32Array {
  const muted = parseColor(theme.mutedColor) ?? Skia.Color('gray');
  const c = parseColor(css);
  const page = parseColor(theme.backgroundColor);
  if (!c || !page || c[3] < 0.3 || lightness(page) < 0.6 || lightness(c) > 0.75) return muted;
  return c;
}

/**
 * Draw a box between x0 and x1, top and bottom (canvas coordinates): its background, then
 * its borders inside its edges. `open`/`close`: the box starts/ends here (else its top or
 * bottom side is a page break and isn't drawn).
 */
function drawBox(canvas: SkCanvas, box: Box, theme: ReaderTheme, x0: number, x1: number, top: number, bottom: number, open: boolean, close: boolean): void {
  if (x1 - x0 < 1 || bottom - top < 1) return;
  const em = theme.fontSize;
  const radius = box.radius && open && close ? Math.min(box.radius * em, (x1 - x0) / 2, (bottom - top) / 2) : 0;
  const rect = Skia.XYWHRect(x0, top, x1 - x0, bottom - top);
  const fill = box.background ? boxFill(box.background, theme) : undefined;
  if (fill) {
    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    paint.setColor(fill);
    if (radius) canvas.drawRRect(Skia.RRectXY(rect, radius, radius), paint);
    else canvas.drawRect(rect, paint);
  }
  const sides = (['top', 'right', 'bottom', 'left'] as const).filter((s) => box.border[s] && (s !== 'top' || open) && (s !== 'bottom' || close));
  if (!sides.length) return;
  const strokeFor = (b: BoxBorder, width: number) => {
    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    paint.setStyle(1); // stroke
    paint.setStrokeWidth(width);
    paint.setColor(borderColor(b.color, theme));
    if (b.style === 'dashed') paint.setPathEffect(Skia.PathEffect.MakeDash([width * 3, width * 2], 0));
    else if (b.style === 'dotted') {
      paint.setStrokeCap(1); // round: zero-length dashes are dots
      paint.setPathEffect(Skia.PathEffect.MakeDash([0.01, width * 2], 0));
    }
    return paint;
  };
  const px = (b: BoxBorder) => Math.max(1, b.width * em);
  // one rounded outline when every side is drawn the same
  const t = box.border.top;
  if (radius && t && sides.length === 4 && sides.every((s) => box.border[s]!.width === t.width && box.border[s]!.style === t.style && box.border[s]!.color === t.color)) {
    const w = px(t);
    const r = Math.max(0, radius - w / 2);
    canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(x0 + w / 2, top + w / 2, x1 - x0 - w, bottom - top - w), r, r), strokeFor(t, w));
    return;
  }
  for (const side of sides) {
    const b = box.border[side]!;
    const w = px(b);
    // a double border: two lines a third as thick, at the outer and inner thirds
    const passes = b.style === 'double' && w >= 3 ? [w / 6, (w * 5) / 6].map((o) => ({ o, w: w / 3 })) : [{ o: w / 2, w }];
    for (const { o, w: lw } of passes) {
      const paint = strokeFor(b, lw);
      if (side === 'top') canvas.drawLine(x0, top + o, x1, top + o, paint);
      else if (side === 'bottom') canvas.drawLine(x0, bottom - o, x1, bottom - o, paint);
      else if (side === 'left') canvas.drawLine(x0 + o, top, x0 + o, bottom, paint);
      else canvas.drawLine(x1 - o, top, x1 - o, bottom, paint);
    }
  }
}

/** A float takes at most this share of the column, leaving at least MIN_WRAP_EMS for text. */
const MAX_FLOAT_SHARE = 0.6;
const MIN_WRAP_EMS = 8;
/** Space between a float and the text beside it (em). */
const FLOAT_GAP = 0.6;
/** Space between a floated picture and its caption (em). */
const CAPTION_GAP = 0.3;

function buildImageBlock(block: ImageBlock, image: PageImage | null, width: number, pageHeight: number, theme: ReaderTheme, turned = false): LaidOutBlock {
  const x = block.marginLeft * theme.fontSize;
  const avail = Math.max(40, width - x);
  if (image && turned) {
    // a vertical chapter: the picture stands upright, so on the page it is at most a column
    // tall (`avail`) and a page wide (`pageHeight`); in the turned frame its sides swap
    const natural = pageImageSize(image);
    const nw = block.width ?? natural.width;
    const nh = block.height ?? (block.width ? (natural.height * block.width) / natural.width : natural.height);
    const maxW = block.fullPage ? pageHeight : pageHeight * 0.92;
    const fit = block.fullPage ? Math.min(maxW / natural.width, avail / natural.height) : Math.min(1, maxW / nw, avail / nh);
    const w = (block.fullPage ? natural.width : nw) * fit;
    const h = (block.fullPage ? natural.height : nh) * fit;
    return { block, x: x + (avail - h) / 2, width: h, height: w, image, imageWidth: h, imageHeight: w, textOffset: 0, lines: [], turned: true };
  }
  if (!image) {
    // alt-text placeholder box
    const h = theme.fontSize * 3;
    return { block, x, width: avail, height: h, image: null, imageWidth: avail, imageHeight: h, textOffset: 0, lines: [] };
  }
  const natural = pageImageSize(image);
  if (block.float && !block.fullPage) {
    // its box's CSS width (Gutenberg sizes the box, not the picture), else its own size
    const fw = block.float.width;
    let fwPx = fw ? ('pct' in fw ? (avail * fw.pct) / 100 : fw.em * theme.fontSize) : (block.width ?? natural.width);
    let fh = block.height && !fw ? block.height : (natural.height * fwPx) / natural.width;
    const capH = pageHeight * 0.92;
    if (fh > capH) {
      fwPx *= capH / fh;
      fh = capH;
    }
    // only when there is room for text beside it; a wider one is an ordinary picture
    if (fwPx <= avail * MAX_FLOAT_SHARE && avail - fwPx >= MIN_WRAP_EMS * theme.fontSize) {
      const fx = block.float.side === 'left' ? x : x + avail - fwPx;
      return { block, x: fx, width: fwPx, height: fh, image, imageWidth: fwPx, imageHeight: fh, textOffset: 0, lines: [], float: block.float.side };
    }
  }
  let w = block.width ?? natural.width;
  let h = block.height ?? (block.width ? (natural.height * block.width) / natural.width : natural.height);
  const maxH = block.fullPage ? pageHeight : pageHeight * 0.92;
  const scale = Math.min(1, avail / w, maxH / h);
  // small inline-ish images (e.g. ornaments) keep their size; big ones fit the column
  w *= scale;
  h *= scale;
  if (block.fullPage) {
    const fit = Math.min(avail / natural.width, pageHeight / natural.height);
    w = natural.width * fit;
    h = natural.height * fit;
  }
  return { block, x: x + (avail - w) / 2, width: w, height: h, image, imageWidth: w, imageHeight: h, textOffset: 0, lines: [] };
}

// ---------------------------------------------------------------- ChapterLayout --

export interface LayoutStats {
  imagesMs: number;
  typesetMs: number;
  paginateMs: number;
  images: number;
  paragraphs: number;
  chars: number;
  pages: number;
}

/** How a chapter's layout sits on the page (see `ChapterLayout`). */
interface LayoutFrame {
  turned?: { width: number; height: number };
  rtl?: boolean;
  fontProvider?: SkTypefaceFontProvider | null;
}

export class ChapterLayout {
  /**
   * Final pages. For a progressive layout (time-sliced) this grows while the chapter is
   * typeset; pages already listed never change. Check `complete` before relying on the
   * total (`pageCount`, last page, scroll height).
   */
  pages: Page[] = [];
  /** Timings/counters of the last layout pass. */
  stats?: LayoutStats;
  /** The pictures on its pages, let go of with the layout. */
  images?: ImageHold;
  /** Width of one column of text (the page's text width with one column). */
  readonly contentWidth: number;
  readonly contentHeight: number;
  /** Columns per page (2: a two-page spread). */
  readonly columns: number;
  /**
   * A vertical chapter: the page's size (the layout's own `width`, `height` and `theme` are
   * those of the frame turned 90°, see vertical.ts). Page coordinates in and out of the
   * methods below are the page's.
   */
  readonly turned?: { width: number; height: number };
  /** Pages progress right to left (a spread's first column is its right half). */
  readonly rtl: boolean;
  /** Font provider for the upright characters of a vertical chapter and for ruby. */
  private readonly fontProvider?: SkTypefaceFontProvider | null;
  /** Upright characters by style (vertical chapters), laid out once each. */
  private glyphs = new Map<SkTextStyle, Map<string, { paragraph: SkParagraph; width: number; height: number }>>();
  /** Ruby readings by style, laid out once each, and the ruby style of each base style. */
  private rubies = new Map<SkTextStyle, Map<string, { paragraph: SkParagraph; width: number; height: number; style: SkTextStyle }>>();
  private rubyStyles = new Map<SkTextStyle, SkTextStyle>();
  /** All blocks are laid out and paginated. Always true for a non-progressive layout. */
  complete: boolean;
  /** Resolves when `complete` becomes true. */
  readonly whenComplete: Promise<void>;
  /** Blocks measured in px (shared by the paginator and the scrolled flow). */
  private readonly measured: MeasuredBlock[];
  private paginator?: Paginator;
  private listeners = new Set<() => void>();
  private resolveComplete!: () => void;

  /**
   * `progressive`: start empty and receive blocks through `appendBlocks()` /
   * `finishLayout()` (time-sliced layout); otherwise paginate `blocks` right away.
   */
  constructor(
    readonly section: Section,
    readonly content: ChapterContent,
    readonly blocks: LaidOutBlock[],
    readonly theme: ReaderTheme,
    readonly width: number,
    readonly height: number,
    progressive = false,
    columns = 1,
    frame: LayoutFrame = {},
  ) {
    this.columns = Math.max(1, Math.floor(columns));
    this.turned = frame.turned;
    this.rtl = !!frame.rtl;
    this.fontProvider = frame.fontProvider;
    // (turned: each column of a spread is a page of the turned frame, as wide as the layout)
    this.contentWidth = columnWidth(width, theme, this.turned ? 1 : this.columns);
    this.contentHeight = height - theme.margins.top - theme.margins.bottom;
    this.whenComplete = new Promise((r) => (this.resolveComplete = r));
    this.measured = blocks.map((b) => this.measure(b));
    if (progressive) {
      this.complete = false;
      this.paginator = new Paginator(this.contentHeight, { columns: this.columns });
      this.pages = this.paginator.pages;
      this.paginator.push(this.measured);
    } else {
      this.complete = true;
      this.pages = paginate(this.measured, this.contentHeight, { columns: this.columns });
      this.resolveComplete();
    }
  }

  private measure(b: LaidOutBlock): MeasuredBlock {
    const em = this.theme.fontSize;
    if (b.cell && b.block.kind === 'text') {
      return {
        kind: 'cell',
        height: b.height,
        marginTop: b.cell.rowStart ? b.block.marginTop * em : 0,
        marginBottom: b.block.marginBottom * em,
        insetTop: b.cell.rowStart && b.block.insetTop ? b.block.insetTop * em : undefined,
        insetBottom: b.block.insetBottom ? b.block.insetBottom * em : undefined,
        pageBreakBefore: b.block.pageBreakBefore,
        row: { table: b.cell.table, start: b.cell.rowStart, repeat: b.cell.repeat },
        chars: b.block.runs.reduce((n, r) => n + r.text.length, 0),
      };
    }
    return {
      kind: b.block.kind,
      height: b.height,
      marginTop: b.block.marginTop * em,
      marginBottom: b.block.marginBottom * em,
      lines: b.block.kind === 'text' ? b.lines : undefined,
      keepWithNext: b.block.kind === 'text' ? b.block.keepWithNext : false,
      pageBreakBefore: b.block.pageBreakBefore,
      fullPage: b.block.kind === 'image' ? b.block.fullPage : false,
      float: b.float ? true : undefined,
      floatHeight: b.floatHeight,
      floatTop: b.floatPart?.top,
      clear: b.clear,
      insetTop: b.block.insetTop ? b.block.insetTop * em : undefined,
      insetBottom: b.block.insetBottom ? b.block.insetBottom * em : undefined,
    };
  }

  /** Progressive layout: add the next typeset blocks (in content order). */
  appendBlocks(laidOut: LaidOutBlock[]): void {
    if (!this.paginator || this.complete) throw new Error('not a progressive layout in progress');
    const measured = laidOut.map((b) => this.measure(b));
    for (let i = 0; i < laidOut.length; i++) {
      this.blocks.push(laidOut[i]);
      this.measured.push(measured[i]);
    }
    this.paginator.push(measured);
    this.notify();
  }

  /** Progressive layout: all blocks were appended. */
  finishLayout(): void {
    if (this.complete) return;
    this.paginator?.finish();
    this.complete = true;
    this.resolveComplete();
    this.notify();
  }

  /** Called when pages are added or the layout completes. Returns an unsubscribe. */
  onProgress(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify(): void {
    for (const fn of [...this.listeners]) fn();
  }

  get pageCount(): number {
    return this.pages.length;
  }

  /** Total pages, estimated from the share of blocks laid out while incomplete. */
  get estimatedPageCount(): number {
    if (this.complete) return this.pages.length;
    const done = Math.max(1, this.blocks.length);
    const est = Math.round((this.pages.length + 1) * (this.content.blocks.length / done));
    return Math.max(this.pages.length + 1, est);
  }

  /** The final pages cover `pos` (it is not on the page still being filled). */
  covers(pos: PagePosition): boolean {
    if (this.complete) return true;
    const last = this.pages[this.pages.length - 1];
    if (!last) return false;
    return last.end.block > pos.block || (last.end.block === pos.block && last.end.index > pos.index);
  }

  /** The page's width (the drawing size; for a vertical chapter not the layout's own `width`). */
  get pageWidth(): number {
    return this.turned?.width ?? this.width;
  }

  get pageHeight(): number {
    return this.turned?.height ?? this.height;
  }

  /** CFI of the first visible character of a page. */
  cfiForPage(pageIndex: number): string {
    const page = this.pages[pageIndex];
    if (!page || !page.slices.length) return this.section.cfiStart();
    const block = this.content.blocks[page.start.block];
    return (block && cfiAt(block, page.start.index, this.section.cfiBase)) ?? this.section.cfiStart();
  }

  pageForPosition(pos: PagePosition): number {
    return pageForPosition(this.pages, pos);
  }

  /** Page containing an element id (for #fragment links). */
  pageForAnchor(id: string): number | undefined {
    const a = this.content.anchors.get(id);
    return a ? this.pageForPosition(a) : undefined;
  }

  /** Paint a page; (0,0) is the page's top-left corner including margins. */
  paintPage(canvas: SkCanvas, pageIndex: number): void {
    const page = this.pages[pageIndex];
    if (!page) return;
    if (!this.turned) {
      this.paintSlices(canvas, page);
      return;
    }
    // a vertical chapter: each column of the page is a page of the turned frame
    for (let c = 0; c < this.columns; c++) {
      const slices = page.slices.filter((s) => (s.column ?? 0) === c);
      if (!slices.length) continue;
      canvas.save();
      canvas.translate(this.turnedRight(c), 0);
      canvas.rotate(90, 0, 0);
      this.paintSlices(canvas, { ...page, slices });
      canvas.restore();
    }
  }

  private paintSlices(canvas: SkCanvas, page: Page): void {
    const { margins } = this.theme;
    this.paintPageBoxes(canvas, page);
    for (const slice of page.slices) {
      this.paintBlock(canvas, slice.block, margins.top + slice.y, slice.offsetY, slice.height, this.columnX(slice));
    }
  }

  // ---- vertical chapters: the page and the turned frame --------------------------------

  /** Right edge on the page of column `c` of a vertical chapter (its first column is the right one). */
  private turnedRight(c: number): number {
    const w = this.turned!.width / this.columns;
    return (this.columns - c) * w;
  }

  /** A page point → the column under it and the point in the turned frame. */
  private toTurned(x: number, y: number): { column: number; x: number; y: number } {
    const w = this.turned!.width / this.columns;
    const column = Math.min(this.columns - 1, Math.max(0, this.columns - 1 - Math.floor(x / w)));
    return { column, x: y, y: this.turnedRight(column) - x };
  }

  /** A rect in the turned frame (column `c`) → page coordinates. */
  private fromTurned(c: number, r: SkRect): SkRect {
    return Skia.XYWHRect(this.turnedRight(c) - (r.y + r.height), r.x, r.height, r.width);
  }

  /** A slice's rect on the page (turned back for a vertical chapter). */
  private toPage(slice: PageSlice, r: SkRect): SkRect {
    return this.turned ? this.fromTurned(slice.column ?? 0, r) : r;
  }

  /** A drawing the book wants inverted, on a dark page. */
  private inverts(block: ImageBlock): boolean {
    return block.dark === 'invert' && isDarkPage(this.theme);
  }

  /** On a dark page: a sheet of the text's colour behind a picture the book doesn't want inverted. */
  private paintSheet(canvas: SkCanvas, block: ImageBlock, x: number, y: number, width: number, height: number): void {
    if (block.dark !== 'sheet' || !isDarkPage(this.theme)) return;
    const paint = Skia.Paint();
    paint.setColor(Skia.Color(this.theme.textColor));
    canvas.drawRect(Skia.XYWHRect(x, y, width, height), paint);
  }

  /**
   * Draw a vertical chapter's upright characters in a slice of a text block (they're in the
   * paragraph, invisible): each turned back at its place, centred across the column.
   */
  private paintUpright(canvas: SkCanvas, lb: LaidOutBlock, left: number, top: number, offsetY: number, height: number): void {
    const block = lb.block;
    if (block.kind !== 'text' || !lb.paragraph) return;
    const lines = lb.lines.filter((l) => l.bottom > offsetY + 0.5 && l.top < offsetY + height - 0.5);
    if (!lines.length) return;
    const text = blockText(block);
    const from = lines[0].start;
    const to = lines[lines.length - 1].end;
    let run = runAt(block, from);
    let runEnd = block.runs.slice(0, run + 1).reduce((n, r) => n + r.text.length, 0);
    for (let i = from; i < to; i++) {
      while (i >= runEnd && run < block.runs.length - 1) runEnd += block.runs[++run].text.length;
      if (!uprightAt(text, i)) continue;
      const cp = text.codePointAt(i)!;
      const len = cp > 0xffff ? 2 : 1;
      const style = lb.runStyles?.[run];
      const r = style && lb.paragraph.getRectsForRange(toPara(lb, i), toPara(lb, i + len))[0];
      if (r && /\S/.test(text.slice(i, i + len))) {
        const g = this.glyph(style, text.slice(i, i + len));
        canvas.save();
        canvas.translate(left + r.x + g.width / 2, top - offsetY + r.y + r.height / 2);
        canvas.rotate(-90, 0, 0);
        g.paragraph.paint(canvas, -g.width / 2, -g.height / 2);
        canvas.restore();
      }
      i += len - 1;
    }
  }

  /**
   * Draw a block's ruby in a slice: each reading centred over its base, in the leading above
   * the line (squeezed when wider than the base and half a character on each side). In a
   * vertical chapter that is beside the column, and its characters are drawn upright.
   */
  private paintRuby(canvas: SkCanvas, lb: LaidOutBlock, left: number, top: number, offsetY: number, height: number): void {
    const block = lb.block;
    if (block.kind !== 'text' || !block.ruby || !lb.paragraph) return;
    let metrics: ReturnType<SkParagraph['getLineMetrics']> | undefined;
    for (const r of block.ruby) {
      const rects = lb.paragraph.getRectsForRange(toPara(lb, r.start), toPara(lb, r.end));
      if (!rects.length) continue;
      const mid = rects[0].y + rects[0].height / 2;
      if (mid < offsetY || mid > offsetY + height) continue; // its line is in another slice
      const x0 = Math.min(...rects.map((q) => q.x));
      const x1 = Math.max(...rects.map((q) => q.x + q.width));
      metrics ??= lb.paragraph.getLineMetrics();
      const line = metrics.find((m) => mid >= m.baseline - m.ascent - 0.5 && mid <= m.baseline + m.descent + 0.5);
      const style = lb.runStyles?.[runAt(block, r.start)];
      if (!line || !style) continue;
      const size = style.fontSize ?? this.theme.fontSize;
      const ruby = this.rubyText(style, r.text);
      const squeeze = Math.min(1, (x1 - x0 + size) / Math.max(1, ruby.width));
      const cx = left + (x0 + x1) / 2;
      const cy = top - offsetY + line.baseline - size * EM_TOP - ruby.height / 2;
      if (!this.turned) {
        canvas.save();
        canvas.translate(cx, cy);
        if (squeeze < 1) canvas.scale(squeeze, 1);
        ruby.paragraph.paint(canvas, -ruby.width / 2, -ruby.height / 2);
        canvas.restore();
        continue;
      }
      // vertical: each character of the reading upright, down the column beside the base
      for (let i = 0; i < r.text.length; i++) {
        const cp = r.text.codePointAt(i)!;
        const len = cp > 0xffff ? 2 : 1;
        const q = ruby.paragraph.getRectsForRange(i, i + len)[0];
        if (q) {
          const ch = r.text.slice(i, i + len);
          const at = cx + (q.x + q.width / 2 - ruby.width / 2) * squeeze;
          canvas.save();
          canvas.translate(at, cy);
          if (uprightAt(ch, 0)) {
            const g = this.glyph(ruby.style, ch);
            canvas.rotate(-90, 0, 0);
            g.paragraph.paint(canvas, -g.width / 2, -g.height / 2);
          } else {
            const g = this.rubyText(style, ch);
            g.paragraph.paint(canvas, -g.width / 2, -g.height / 2);
          }
          canvas.restore();
        }
        i += len - 1;
      }
    }
  }

  /** A ruby reading laid out in its base's style at RUBY_SCALE. */
  private rubyText(base: SkTextStyle, text: string): { paragraph: SkParagraph; width: number; height: number; style: SkTextStyle } {
    let style = this.rubyStyles.get(base);
    if (!style) {
      style = { ...base, fontSize: (base.fontSize ?? this.theme.fontSize) * RUBY_SCALE, heightMultiplier: undefined, halfLeading: true, letterSpacing: 0, decoration: undefined };
      this.rubyStyles.set(base, style);
    }
    let byText = this.rubies.get(style);
    if (!byText) this.rubies.set(style, (byText = new Map()));
    let g = byText.get(text);
    if (!g) {
      const b = this.fontProvider ? Skia.ParagraphBuilder.Make({}, this.fontProvider) : Skia.ParagraphBuilder.Make({});
      b.pushStyle(style).addText(text).pop();
      const paragraph = b.build();
      paragraph.layout(UNBOUNDED);
      g = { paragraph, width: paragraph.getMaxIntrinsicWidth(), height: paragraph.getHeight(), style };
      byText.set(text, g);
    }
    return g;
  }

  /** One upright character in a run's style, with the font's vertical forms (`vert`). */
  private glyph(style: SkTextStyle, ch: string): { paragraph: SkParagraph; width: number; height: number } {
    let byChar = this.glyphs.get(style);
    if (!byChar) this.glyphs.set(style, (byChar = new Map()));
    let g = byChar.get(ch);
    if (!g) {
      const b = this.fontProvider ? Skia.ParagraphBuilder.Make({}, this.fontProvider) : Skia.ParagraphBuilder.Make({});
      const upright: SkTextStyle = {
        ...style,
        heightMultiplier: undefined,
        halfLeading: true,
        fontFeatures: [...(style.fontFeatures ?? []), { name: 'vert', value: 1 }],
      };
      b.pushStyle(upright).addText(verticalForm(ch)).pop();
      const paragraph = b.build();
      paragraph.layout(UNBOUNDED);
      g = { paragraph, width: paragraph.getMaxIntrinsicWidth(), height: paragraph.getHeight() };
      byChar.set(ch, g);
    }
    return g;
  }

  /**
   * The boxes (borders and backgrounds) behind a page's blocks, outermost first: the part
   * of each box in each column. A box that started on an earlier page (or column) reaches
   * from the top without its top border; one that goes on reaches to the bottom without
   * its bottom border.
   */
  private paintPageBoxes(canvas: SkCanvas, page: Page): void {
    const boxes = this.content.boxes;
    if (!boxes?.length) return;
    const em = this.theme.fontSize;
    const parts = new Map<string, { id: number; column: number; top: number; bottom: number; open: boolean; close: boolean }>();
    for (const slice of page.slices) {
      const lb = this.blocks[slice.block];
      const ids = lb?.block.boxes;
      if (!ids) continue;
      const column = slice.column ?? 0;
      const lines = lb.lines;
      const starts = !slice.repeated && (!lines.length || slice.startChar <= lines[0].start);
      const ends = !slice.repeated && (!lines.length || slice.endChar >= lines[lines.length - 1].end);
      for (const id of ids) {
        const key = `${id}:${column}`;
        let part = parts.get(key);
        if (!part) parts.set(key, (part = { id, column, top: 0, bottom: this.contentHeight, open: false, close: false }));
        const box = boxes[id];
        if (starts && slice.block === box.first) {
          part.top = slice.y - box.insetTop * em;
          part.open = true;
        }
        if (ends && slice.block === box.last) {
          part.bottom = slice.y + slice.height + box.insetBottom * em;
          part.close = true;
        }
      }
    }
    const { margins } = this.theme;
    for (const part of [...parts.values()].sort((a, b) => a.id - b.id)) {
      const box = boxes[part.id];
      const x = margins.left + this.columnX({ column: part.column } as PageSlice);
      drawBox(canvas, box, this.theme, x + box.left * em, x + this.contentWidth - box.right * em, margins.top + part.top, margins.top + part.bottom, part.open, part.close);
    }
  }

  /** Horizontal offset of a slice's column on the page (0 for the first column). */
  private columnX(slice: PageSlice): number {
    // (a vertical chapter's columns are each turned on their own: see paintPage)
    if (this.turned) return 0;
    const column = slice.column ?? 0;
    const place = this.rtl ? this.columns - 1 - column : column;
    return place ? place * (this.contentWidth + this.theme.margins.left + this.theme.margins.right) : 0;
  }

  /** The slice's column spans x (page coordinates, margins included). */
  private columnDistanceX(slice: PageSlice, x: number): number {
    const left = this.columnX(slice);
    const right = left + this.contentWidth + this.theme.margins.left + this.theme.margins.right;
    return this.columns === 1 || this.turned ? 0 : x < left ? left - x : x >= right ? x - right + 1 : 0;
  }

  /**
   * Draw (part of) one block: its visible slice starts `offsetY` px into the block, is
   * `height` px tall and is placed at `top` on the canvas. Shared by paged and scrolled
   * rendering so both draw identically.
   */
  private paintBlock(canvas: SkCanvas, index: number, top: number, offsetY: number, height: number, dx = 0): void {
    const { margins } = this.theme;
    const lb = this.blocks[index];
    const left = margins.left + dx + lb.x;
    if (lb.cell) {
      this.paintCell(canvas, lb, lb.cell, top, offsetY, height, dx);
      return;
    }
    if (lb.paragraph) {
      canvas.save();
      // clip vertically to the slice; generous horizontally for italic overhangs (and above
      // the block's first slice for a drop cap reaching over its first line)
      // (and a little more for ruby, set in the line's leading)
      const cap = offsetY === 0 && lb.dropCap ? Math.max(0, -lb.dropCap.y) : 0;
      const above = Math.max(cap, lb.block.kind === 'text' && lb.block.ruby?.length ? this.theme.fontSize * 0.3 : 0);
      canvas.clipRect(Skia.XYWHRect(0, top - 0.5 - above, this.width, height + 1 + above), 1, true);
      lb.paragraph.paint(canvas, left, top - offsetY);
      for (const m of lb.hyphenMarks ?? []) m.paragraph.paint(canvas, left + m.x, top - offsetY + m.y);
      if (lb.dropCap) lb.dropCap.paragraph.paint(canvas, left, top - offsetY + lb.dropCap.y);
      if (this.turned) this.paintUpright(canvas, lb, left, top, offsetY, height);
      if (lb.block.kind === 'text' && lb.block.ruby?.length) this.paintRuby(canvas, lb, left, top, offsetY, height);
      canvas.restore();
    } else if (lb.block.kind === 'image') {
      const paint = Skia.Paint();
      if (lb.image && lb.turned) {
        // upright on the page: turned back about its centre
        const w = lb.imageHeight!;
        const h = lb.imageWidth!;
        canvas.save();
        canvas.translate(left + h / 2, top + w / 2);
        canvas.rotate(-90, 0, 0);
        this.paintSheet(canvas, lb.block, -w / 2, -h / 2, w, h);
        drawPageImage(canvas, lb.image, -w / 2, -h / 2, w, h, h, this.inverts(lb.block));
        canvas.restore();
      } else if (lb.image) {
        this.paintSheet(canvas, lb.block, left, top, lb.imageWidth!, Math.min(height, lb.imageHeight!));
        drawPageImage(canvas, lb.image, left, top, lb.imageWidth!, lb.imageHeight!, height, this.inverts(lb.block));
      } else {
        paint.setColor(Skia.Color(this.theme.mutedColor));
        paint.setStyle(1); // stroke
        canvas.drawRect(Skia.XYWHRect(left, top, lb.imageWidth!, height), paint);
      }
    } else if (lb.block.kind === 'rule') {
      const paint = Skia.Paint();
      paint.setColor(Skia.Color(this.theme.mutedColor));
      paint.setStrokeWidth(1);
      const cx = left + lb.width / 2;
      const half = lb.width * 0.2;
      canvas.drawLine(cx - half, top + height / 2, cx + half, top + height / 2, paint);
    }
  }

  /** A table cell: its text clipped to the cell box, and the cell's rules. */
  private paintCell(canvas: SkCanvas, lb: LaidOutBlock, cell: CellBox, top: number, offsetY: number, height: number, dx: number): void {
    const { margins } = this.theme;
    const boxLeft = margins.left + dx + cell.x;
    if (lb.paragraph) {
      canvas.save();
      canvas.clipRect(Skia.XYWHRect(boxLeft, top - 0.5, cell.width, height + 1), 1, true);
      const ty = top - offsetY + cell.padTop;
      const left = margins.left + dx + lb.x;
      lb.paragraph.paint(canvas, left, ty);
      for (const m of lb.hyphenMarks ?? []) m.paragraph.paint(canvas, left + m.x, ty + m.y);
      // (the text sits padTop below the row's top; cells have no ruby)
      if (this.turned) this.paintUpright(canvas, lb, left, top, offsetY - cell.padTop, height);
      canvas.restore();
    }
    const paint = Skia.Paint();
    paint.setColor(Skia.Color(this.theme.mutedColor));
    paint.setStyle(1); // stroke
    paint.setStrokeWidth(1);
    paint.setAntiAlias(true);
    const rowTop = top - offsetY;
    if (cell.border) {
      // on the cell's edges, so neighbouring cells share one line
      canvas.drawRect(Skia.XYWHRect(boxLeft, rowTop, cell.width, lb.height), paint);
    } else if (cell.headerEnd) {
      const y = rowTop + lb.height - 0.5;
      canvas.drawLine(boxLeft, y, boxLeft + cell.width, y, paint);
    }
  }

  /**
   * The cell box (or a float's box) contains x (page/strip coordinates); true for other
   * blocks. A float overlaps the text beside it: a tap beside the picture is on the text.
   */
  private inCellX(index: number, x: number): boolean {
    const lb = this.blocks[index];
    if (lb?.float || lb?.floatPart) return x >= this.theme.margins.left + lb.x && x < this.theme.margins.left + lb.x + lb.width;
    const cell = lb?.cell;
    if (!cell) return true;
    const left = this.theme.margins.left + cell.x;
    return x >= left && x < left + cell.width;
  }

  /** Horizontal distance from x to a cell box (0 inside it, and for blocks that aren't cells). */
  private cellDistanceX(index: number, x: number): number {
    const lb = this.blocks[index];
    if (lb?.floatPart) {
      const left = this.theme.margins.left + lb.x;
      return x < left ? left - x : x > left + lb.width ? x - (left + lb.width) : 0;
    }
    const cell = lb?.cell;
    if (!cell) return 0;
    const left = this.theme.margins.left + cell.x;
    return x < left ? left - x : x > left + cell.width ? x - (left + cell.width) : 0;
  }

  /** Map a tap at page coordinates to a block/char (and link href, if any). */
  hitTest(pageIndex: number, x: number, y: number): HitResult | undefined {
    const page = this.pages[pageIndex];
    if (!page) return undefined;
    const { margins } = this.theme;
    let column = -1;
    if (this.turned) ({ column, x, y } = this.toTurned(x, y));
    for (const slice of page.slices) {
      if (column >= 0 && (slice.column ?? 0) !== column) continue; // the other half of a spread
      const top = margins.top + slice.y;
      if (y < top || y > top + slice.height) continue;
      if (this.columnDistanceX(slice, x) > 0) continue; // the other column
      const cx = x - this.columnX(slice);
      if (!this.inCellX(slice.block, cx)) continue; // another cell of the row
      return this.hitBlock(slice.block, cx, y - top + slice.offsetY);
    }
    return undefined;
  }

  /** Hit-test inside one block; `py` is relative to the block's top. */
  private hitBlock(index: number, x: number, py: number, links = true): HitResult {
    const lb = this.blocks[index];
    if (!lb.paragraph || lb.block.kind !== 'text') return { block: index, charIndex: 0 };
    const px = x - this.theme.margins.left - lb.x;
    if (lb.cell) py -= lb.cell.padTop;
    // links: check run rects (UTF-16 indices + placeholder offset)
    let pos = 0;
    for (const run of links ? lb.block.runs : []) {
      const end = pos + run.text.length;
      if (run.href) {
        const rects = lb.paragraph.getRectsForRange(toPara(lb, pos), toPara(lb, end));
        const slop = run.noteref ? 16 : 6; // note markers are tiny: be generous
        if (rects.some((r) => px >= r.x - slop && px <= r.x + r.width + slop && py >= r.y - slop && py <= r.y + r.height + slop)) {
          return { block: index, charIndex: pos, href: run.href, noteref: run.noteref, label: run.noteref ? run.text.trim() : undefined };
        }
      }
      pos = end;
    }
    const glyph = lb.paragraph.getGlyphPositionAtCoordinate(px, py);
    return { block: index, charIndex: lb.fromPara ? lb.fromPara(glyph) : Math.max(0, glyph - lb.textOffset) };
  }

  /**
   * Rectangles covering the text range [start, end) on a page, in page coordinates
   * (0,0 = the page's top-left corner, as in `paintPage`). Only text is covered; an empty
   * array when the range isn't on this page. (`turned`: for a vertical chapter, in the
   * turned frame of their column.)
   */
  rangeRectsOnPage(pageIndex: number, start: PagePosition, end: PagePosition, turned = false): SkRect[] {
    const page = this.pages[pageIndex];
    if (!page) return [];
    const out: SkRect[] = [];
    for (const slice of page.slices) {
      if (slice.block < start.block || slice.block > end.block) continue;
      const top = this.theme.margins.top + slice.y;
      const dx = this.columnX(slice);
      for (const r of this.blockRangeRects(slice.block, start, end)) {
        // keep the part inside this slice (a paragraph can continue on the next page)
        const y0 = Math.max(r.y, slice.offsetY);
        const y1 = Math.min(r.y + r.height, slice.offsetY + slice.height);
        if (y1 - y0 < 1) continue;
        const rect = Skia.XYWHRect(r.x + dx, top + y0 - slice.offsetY, r.width, y1 - y0);
        out.push(turned ? rect : this.toPage(slice, rect));
      }
    }
    return out;
  }

  /**
   * Caret position nearest to a point on a page (for selection handles): the point is
   * clamped to the page's text, so dragging past the top or bottom selects to the page
   * edge. Undefined for a page without text.
   */
  caretAt(pageIndex: number, x: number, y: number): PagePosition | undefined {
    const page = this.pages[pageIndex];
    if (!page) return undefined;
    const top = this.theme.margins.top;
    let texts = page.slices.filter((s) => this.blocks[s.block]?.paragraph && this.blocks[s.block].block.kind === 'text');
    if (!texts.length) return undefined;
    if (this.turned) {
      // the column under the point (in its turned frame), or the other one if it has no text
      const t = this.toTurned(x, y);
      ({ x, y } = t);
      const own = texts.filter((s) => (s.column ?? 0) === t.column);
      if (own.length) texts = own;
    }
    // the text slice under the point, or the nearest one
    let best = texts[0];
    let bestDist = Infinity;
    for (const s of texts) {
      const y0 = top + s.y;
      const d =
        (y < y0 ? y0 - y : y > y0 + s.height ? y - (y0 + s.height) : 0) +
        this.columnDistanceX(s, x) * 4 + // the column under the point first
        this.cellDistanceX(s.block, x - this.columnX(s));
      if (d < bestDist) {
        bestDist = d;
        best = s;
      }
    }
    const y0 = top + best.y;
    const py = Math.min(Math.max(y, y0 + 1), y0 + best.height - 1) - y0 + best.offsetY;
    const hit = this.hitBlock(best.block, x - this.columnX(best), py, false);
    return { block: hit.block, index: hit.charIndex };
  }

  /** Screen-reader items for a page (page coordinates). */
  accessibilityOnPage(pageIndex: number): AccessibilityItem[] {
    const page = this.pages[pageIndex];
    if (!page) return [];
    const out: AccessibilityItem[] = [];
    for (const slice of page.slices) {
      const rect = { x: this.theme.margins.left + this.columnX(slice) + this.blocks[slice.block].x, y: this.theme.margins.top + slice.y, height: slice.height };
      // (a vertical chapter: items in the turned frame, then turned back)
      const items = this.accessibilityItems(slice.block, slice.startChar, slice.endChar, rect, (a, b) =>
        this.rangeRectsOnPage(pageIndex, a, b, !!this.turned),
      );
      for (const i of items) {
        if (!this.turned) {
          out.push(i);
          continue;
        }
        const r = this.toPage(slice, Skia.XYWHRect(i.x, i.y, i.width, i.height));
        out.push({ ...i, x: r.x, y: r.y, width: r.width, height: r.height });
      }
    }
    return out;
  }

  /** Screen-reader items for strip range [y0, y1) (one scroll tile; y relative to y0). */
  accessibilityInStrip(y0: number, y1: number): AccessibilityItem[] {
    const mt = this.theme.margins.top;
    const flow = this.flow;
    const out: AccessibilityItem[] = [];
    for (const b of blocksInRange(flow, this.measured, y0 - mt, y1 - mt)) {
      const lb = this.blocks[b];
      const top = mt + flow.tops[b] - y0;
      const visibleTop = Math.max(0, top);
      const visibleBottom = Math.min(y1 - y0, top + lb.height);
      let from = 0;
      let to = Number.MAX_SAFE_INTEGER;
      if (lb.cell) {
        if (top < 0) continue; // a cell belongs to the tile its row starts in
      } else if (lb.block.kind === 'text') {
        // the lines whose top is in this tile (a line cut by the tile edge belongs to the tile it starts in)
        const lines = lb.lines.filter((l) => top + l.top >= 0 && top + l.top < y1 - y0);
        if (!lines.length) continue;
        from = lines[0].start;
        to = lines[lines.length - 1].end;
      } else if (top < 0) continue; // images and rules belong to the tile they start in
      const rect = { x: this.theme.margins.left + lb.x, y: visibleTop, height: Math.max(1, visibleBottom - visibleTop) };
      this.accessibilityItems(b, from, to, rect, (a, c) => this.rangeRectsInStrip(a, c, y0, y1)).forEach((i) => out.push(i));
    }
    return out;
  }

  private accessibilityItems(
    index: number,
    from: number,
    to: number,
    rect: { x: number; y: number; height: number },
    rangeRects: (a: PagePosition, b: PagePosition) => SkRect[],
  ): AccessibilityItem[] {
    const lb = this.blocks[index];
    const block = lb.block;
    if (block.kind === 'image') {
      return [{ kind: 'image', text: block.alt.trim() || 'Image', x: rect.x, y: rect.y, width: lb.width, height: rect.height }];
    }
    if (block.kind !== 'text') return [];
    const text = blockText(block).slice(from, to).replace(/\s+/g, ' ').trim();
    if (!text) return [];
    const items: AccessibilityItem[] = [
      {
        kind: block.headingLevel ? 'heading' : 'text',
        text,
        x: rect.x,
        y: rect.y,
        width: lb.width,
        height: rect.height,
        headingLevel: block.headingLevel,
      },
    ];
    // links get their own items, so they can be activated
    let pos = 0;
    for (const run of block.runs) {
      const end = pos + run.text.length;
      if (run.href && end > from && pos < to) {
        const r = rangeRects({ block: index, index: Math.max(pos, from) }, { block: index, index: Math.min(end, to) })[0];
        const label = run.text.replace(/\s+/g, ' ').trim();
        if (r && label) {
          items.push({ kind: 'link', text: label, x: r.x, y: r.y, width: r.width, height: r.height, href: run.href, noteref: run.noteref });
        }
      }
      pos = end;
    }
    return items;
  }

  /** Text-range rectangles for (part of) one block: x on the page, y from the block's top. */
  private blockRangeRects(index: number, start: PagePosition, end: PagePosition): SkRect[] {
    const lb = this.blocks[index];
    if (!lb?.paragraph || lb.block.kind !== 'text') return [];
    const length = lb.block.runs.reduce((n, r) => n + r.text.length, 0);
    const from = index === start.block ? start.index : 0;
    const to = index === end.block ? end.index : length;
    if (to <= from) return [];
    const left = this.theme.margins.left + lb.x;
    const out: SkRect[] = [];
    for (const r of lb.paragraph.getRectsForRange(toPara(lb, from), toPara(lb, to))) {
      if (r.width <= 0 || r.height <= 0) continue;
      // some builds return "max" width rects (a paragraph's last line padded to the
      // widest line): keep each rect within its line's text
      let x0 = r.x;
      let x1 = r.x + r.width;
      const mid = r.y + r.height / 2;
      const line = lb.lineSpans?.find((l) => mid >= l.top && mid <= l.bottom);
      if (line) {
        x0 = Math.max(x0, line.left);
        x1 = Math.min(x1, line.right);
      }
      if (x1 - x0 < 0.5) continue;
      out.push(Skia.XYWHRect(left + x0, r.y + (lb.cell?.padTop ?? 0), x1 - x0, r.height));
    }
    return out;
  }

  // ---------------------------------------------------------------- scrolled flow --
  // In scroll mode a chapter is one strip: margins.top + flow + margins.bottom.

  private flowCache?: Flow;

  /** Continuous arrangement of the blocks (computed on first use; cached once complete). */
  get flow(): Flow {
    if (this.flowCache) return this.flowCache;
    const flow = flowLayout(this.measured);
    if (this.complete) this.flowCache = flow;
    return flow;
  }

  /** Height of the chapter as one scrolling strip, including top/bottom margins. */
  get scrollHeight(): number {
    return Math.ceil(this.theme.margins.top + this.flow.height + this.theme.margins.bottom);
  }

  /** First line starting at or below strip offset `y`. */
  positionAtOffset(y: number): PagePosition {
    return positionAtY(this.flow, this.measured, y - this.theme.margins.top);
  }

  /** Strip offset of the top of the line containing `pos`. */
  offsetForPosition(pos: PagePosition): number {
    return this.theme.margins.top + yForPosition(this.flow, this.measured, pos);
  }

  /** CFI just after the last character laid out so far (exclusive, like the end of a range CFI). */
  cfiForEnd(): string {
    const block = this.content.blocks[this.measured.length - 1];
    if (!block) return this.section.cfiStart();
    const last = block.kind === 'text' ? stepPositionAt(block, Math.max(0, blockText(block).length - 1)) : undefined;
    return last?.offset != null ? EpubCFI.fromSteps(last.steps, this.section.cfiBase, last.offset + 1).toString() : this.cfiForPosition({ block: block.index, index: 0 });
  }

  cfiForPosition(pos: PagePosition): string {
    const block = this.content.blocks[pos.block];
    return (block && cfiAt(block, pos.index, this.section.cfiBase)) ?? this.section.cfiStart();
  }

  /** CFI of the first line starting at or below strip offset `y`. */
  cfiAtOffset(y: number): string {
    return this.cfiForPosition(this.positionAtOffset(y));
  }

  /** Paint strip range [y0, y1) at canvas (0,0) — one scroll tile. */
  paintRange(canvas: SkCanvas, y0: number, y1: number): void {
    const mt = this.theme.margins.top;
    const flow = this.flow;
    const em = this.theme.fontSize;
    for (const box of this.content.boxes ?? []) {
      if (box.last >= this.measured.length) continue; // not laid out yet
      const top = flow.tops[box.first] - box.insetTop * em;
      const bottom = flow.tops[box.last] + this.measured[box.last].height + box.insetBottom * em;
      if (bottom < y0 - mt || top > y1 - mt) continue;
      const x = this.theme.margins.left;
      drawBox(canvas, box, this.theme, x + box.left * em, x + this.contentWidth - box.right * em, mt + top - y0, mt + bottom - y0, true, true);
    }
    for (const b of blocksInRange(flow, this.measured, y0 - mt, y1 - mt)) {
      this.paintBlock(canvas, b, mt + flow.tops[b] - y0, 0, this.measured[b].height);
    }
  }

  /** Like `rangeRectsOnPage`, for strip range [y0, y1) (one scroll tile; y relative to y0). */
  rangeRectsInStrip(start: PagePosition, end: PagePosition, y0: number, y1: number): SkRect[] {
    const mt = this.theme.margins.top;
    const flow = this.flow;
    const out: SkRect[] = [];
    for (const b of blocksInRange(flow, this.measured, y0 - mt, y1 - mt)) {
      if (b < start.block || b > end.block) continue;
      const top = mt + flow.tops[b] - y0;
      for (const r of this.blockRangeRects(b, start, end)) {
        const ry0 = Math.max(top + r.y, 0);
        const ry1 = Math.min(top + r.y + r.height, y1 - y0);
        if (ry1 - ry0 < 1) continue;
        out.push(Skia.XYWHRect(r.x, ry0, r.width, ry1 - ry0));
      }
    }
    return out;
  }

  /** Like `caretAt`, for a point in the scrolled strip (clamped to the chapter's text). */
  caretAtStrip(x: number, y: number): PagePosition | undefined {
    const mt = this.theme.margins.top;
    const flow = this.flow;
    const ys = Math.max(0, y - mt);
    // the text block under the point, or the nearest text block before/after it
    let found: number | undefined;
    let bestDist = Infinity;
    const near = blocksInRange(flow, this.measured, ys - this.height, ys + this.height);
    for (const b of near) {
      if (!this.blocks[b]?.paragraph || this.blocks[b].block.kind !== 'text') continue;
      const t = flow.tops[b];
      const h = this.measured[b].height;
      const d = (ys < t ? t - ys : ys > t + h ? ys - (t + h) : 0) + this.cellDistanceX(b, x);
      if (d < bestDist) {
        bestDist = d;
        found = b;
      }
    }
    if (found === undefined) return undefined;
    const t = flow.tops[found];
    const py = Math.min(Math.max(ys - t, 1), this.measured[found].height - 1);
    const hit = this.hitBlock(found, x, py, false);
    return { block: hit.block, index: hit.charIndex };
  }

  /** Map a tap at strip coordinates to a block/char (and link href, if any). */
  hitTestAt(x: number, y: number): HitResult | undefined {
    const mt = this.theme.margins.top;
    const flow = this.flow;
    for (const b of blocksInRange(flow, this.measured, y - mt, y - mt + 1)) {
      if (!this.inCellX(b, x)) continue; // another cell of the row
      return this.hitBlock(b, x, y - mt - flow.tops[b]);
    }
    return undefined;
  }

  dispose(): void {
    this.images?.release();
    // Paragraphs are only used synchronously on the JS thread (painting into pictures,
    // hit-testing); the render thread draws the recorded SkPictures, which own their
    // own copies of the text. So they can be released right away.
    for (const byChar of this.glyphs.values()) {
      for (const g of byChar.values()) {
        try {
          g.paragraph.dispose?.();
        } catch {
          // already released
        }
      }
    }
    this.glyphs.clear();
    for (const byText of this.rubies.values()) {
      for (const g of byText.values()) {
        try {
          g.paragraph.dispose?.();
        } catch {
          // already released
        }
      }
    }
    this.rubies.clear();
    for (const b of this.blocks) {
      disposeLaidOut(b);
      b.paragraph = undefined;
      b.hyphenMarks = undefined;
      b.dropCap = undefined;
    }
  }
}

/** Hooks for progressive (time-sliced) layout. */
export interface LayoutHooks {
  /** The layout object exists and will receive pages progressively. */
  onStart?: (layout: ChapterLayout) => void;
  /** Abort between slices (e.g. the theme changed); the partial layout is disposed. */
  isStale?: () => boolean;
  /**
   * Whether to yield at a slice boundary. Return false while someone is waiting for a
   * page of this chapter (yielding in React Native costs up to a frame per slice).
   */
  shouldYield?: () => boolean;
}

export class StaleLayoutError extends Error {
  constructor() {
    super('stale layout');
  }
}

/**
 * Yield to the native side. React Native runs all due timers in one batch, so chained
 * `setTimeout(0)` slices can run back to back without returning to native (no frame,
 * no touch handling in between); `requestAnimationFrame` always waits for the next frame.
 */
const yieldToEventLoop = () =>
  new Promise<void>((r) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => r()) : setTimeout(r, 0)));

/**
 * Load images, build paragraphs and paginate one chapter. With
 * `experiments.layoutMode === 'sliced'` paragraphs are built in slices of
 * `experiments.sliceMs`, yielding to the event loop between slices, and the layout is
 * handed out through `hooks.onStart` before it is complete.
 */
export async function layoutChapter(section: Section, content: ChapterContent, opts: TypesetOptions, hooks: LayoutHooks = {}): Promise<ChapterLayout> {
  const { fontProvider } = opts;
  const images = opts.images.hold(); // released with the layout
  const flags = opts.experiments ?? DEFAULT_EXPERIMENTS;
  const columns = opts.columns ?? 1;
  // a vertical chapter is laid out in a frame turned 90°: a column of the page (of one half
  // of a spread) is a line; see vertical.ts
  const vertical = !!opts.vertical && !!content.vertical;
  const theme = vertical ? turnedTheme(opts.theme) : opts.theme;
  const width = vertical ? opts.height : opts.width;
  const height = vertical ? opts.width / Math.max(1, Math.floor(columns)) : opts.height;
  const ctx: TypesetContext = {
    flags,
    reuseBuilders: flags.builderReuse,
    fontProvider,
    hyphenate: opts.hyphenate,
    builders: new Map(),
    styles: new WeakMap(),
    vertical,
    // ruby goes in the leading: a chapter with ruby gets the room on every line (even spacing)
    rubyRoom: content.blocks.some((b) => b.kind === 'text' && b.ruby?.length) ? RUBY_SCALE : 0,
  };
  const contentWidth = columnWidth(width, theme, vertical ? 1 : columns);
  const contentHeight = height - theme.margins.top - theme.margins.bottom;
  const frame: LayoutFrame = { rtl: !!opts.rtl, fontProvider, ...(vertical ? { turned: { width: opts.width, height: opts.height } } : {}) };

  const t0 = now();
  const imageBlocks = content.blocks.filter((b): b is ImageBlock => b.kind === 'image');
  const loaded = new Map<ImageBlock, PageImage | null>();
  await Promise.all(
    imageBlocks.map(async (b) => loaded.set(b, await (b.svg ? images.loadInlineSvg(b.svg, b.src) : images.load(b.src)))),
  );
  const t1 = now();

  let chars = 0;
  const tables = new Map<number, Map<TextBlock, LaidOutBlock>>();
  const em = theme.fontSize;
  // the floats the next blocks may sit beside (at most one on each side), in the group's own
  // coordinates: `cursor` is where the last block beside them ended and `prevMarginBottom` its
  // bottom margin (none yet: the next block is level with the group's first float)
  type Group = { cursor: number; prevMarginBottom?: number; floats: { side: 'left' | 'right'; width: number; bottom: number }[] };
  let group: Group | null = null;
  /** Top of a block in the group's coordinates (as the paginator places it). */
  const topIn = (g: Group, b: ChapterContent['blocks'][number] | undefined) =>
    (g.prevMarginBottom === undefined ? g.cursor : g.cursor + Math.max(g.prevMarginBottom, (b?.marginTop ?? 0) * em)) + (b?.insetTop ?? 0) * em;
  /** Width of the column for a block inside boxes (their borders and padding on the right). */
  const widthFor = (b: ChapterContent['blocks'][number]) => contentWidth - (b.marginRight ?? 0) * em;
  /** The next block after `index` that is laid out in the flow (not a float or a caption). */
  const nextFlowBlock = (index: number) => {
    for (let i = index + 1; i < content.blocks.length; i++) {
      const b = content.blocks[i];
      if (b.kind === 'text' && b.floatCaption) continue;
      if (b.kind === 'image' && b.float) continue;
      return b;
    }
    return undefined;
  };
  // captions of floated pictures, set with their picture (before their turn comes)
  const captions = new Map<ChapterContent['blocks'][number], LaidOutBlock>();
  const build = (block: ChapterContent['blocks'][number]): LaidOutBlock => {
    const caption = captions.get(block);
    if (caption) {
      captions.delete(block);
      return caption;
    }
    const lb = buildOne(block);
    if (lb.float) {
      // its caption (the text after it from the same box): at its width, under it
      let height = lb.height;
      for (let i = block.index + 1; i < content.blocks.length; i++) {
        const b = content.blocks[i];
        if (b.kind !== 'text' || !b.floatCaption || b.cell) break;
        for (const r of b.runs) chars += r.text.length;
        const cap = buildTextBlock(b, theme, lb.width, ctx);
        const top = height + CAPTION_GAP * em;
        cap.x += lb.x;
        cap.floatPart = { top };
        height = top + cap.height;
        captions.set(b, cap);
      }
      if (height > lb.height) lb.floatHeight = height;
      // (from the column's edge; a box's right inset is taken off for the text beside it)
      const width = lb.float === 'left' ? lb.x + lb.width + FLOAT_GAP * em : contentWidth - lb.x + FLOAT_GAP * em;
      // level with the next block in the flow; beside a float on the other side if there's
      // room for text between them, else below the floats there are
      const top = group ? topIn(group, nextFlowBlock(block.index)) : 0;
      const active = group ? group.floats.filter((f) => f.bottom > top) : [];
      // (CSS `clear` on a float puts it below the floats on that side too)
      const clears = (f: { side: 'left' | 'right' }) => f.side === lb.float || (block.clearFloats && (block.clearFloats === 'both' || block.clearFloats === f.side));
      const fits = !active.some(clears) && contentWidth - width - active.reduce((n, f) => n + f.width, 0) >= MIN_WRAP_EMS * em;
      if (group && active.length && fits) {
        group.floats = [...active, { side: lb.float, width, bottom: top + height }];
      } else {
        if (active.length) lb.clear = true;
        group = { cursor: 0, floats: [{ side: lb.float, width, bottom: height }] };
      }
    }
    return lb;
  };
  const buildOne = (block: ChapterContent['blocks'][number]): LaidOutBlock => {
    // text beside the current floats wraps around them; anything else starts below them
    if (group && !(block.kind === 'image' && block.float)) {
      const top = topIn(group, block);
      const active = group.floats.filter((f) => f.bottom > top);
      if (!active.length) {
        group = null;
        return buildText(block);
      }
      const cleared = block.clearFloats && active.some((f) => block.clearFloats === 'both' || f.side === block.clearFloats);
      if (block.kind !== 'text' || block.cell || block.pageBreakBefore || cleared) {
        group = null;
        const lb = buildOne(block);
        lb.clear = true;
        return lb;
      }
      const wrap: Wrap = {};
      const right = (block.marginRight ?? 0) * em;
      for (const f of active) wrap[f.side] = { width: f.side === 'right' ? Math.max(0, f.width - right) : f.width, until: f.bottom - top };
      const lb = buildText(block, wrap);
      group.floats = active;
      group.cursor = top + lb.height + (block.insetBottom ?? 0) * em;
      group.prevMarginBottom = block.marginBottom * em;
      return lb;
    }
    return buildText(block);
  };
  const buildText = (block: ChapterContent['blocks'][number], wrap?: Wrap): LaidOutBlock => {
    if (block.kind === 'text') {
      for (const r of block.runs) chars += r.text.length;
      if (block.cell) {
        // the first cell lays out its whole table (column widths depend on every cell)
        const id = block.cell.table;
        let table = tables.get(id);
        if (!table) {
          const cells = content.blocks.filter((b): b is TextBlock => b.kind === 'text' && b.cell?.table === id);
          tables.set(id, (table = layoutTable(cells, theme, widthFor(cells[0] ?? block), ctx)));
        }
        return table.get(block)!;
      }
      return buildTextBlock(block, theme, widthFor(block), ctx, wrap);
    }
    if (block.kind === 'image') return buildImageBlock(block, loaded.get(block) ?? null, widthFor(block), contentHeight, theme, vertical);
    const x = block.marginLeft * em;
    return { block, x, width: Math.max(0, widthFor(block) - x), height: theme.fontSize, textOffset: 0, lines: [] };
  };

  if (flags.layoutMode !== 'sliced') {
    const blocks: LaidOutBlock[] = content.blocks.map(build);
    const t2 = now();
    const layout = new ChapterLayout(section, content, blocks, theme, width, height, false, columns, frame);
    layout.images = images;
    const t3 = now();
    layout.stats = {
      imagesMs: t1 - t0,
      typesetMs: t2 - t1,
      paginateMs: t3 - t2,
      images: imageBlocks.length,
      paragraphs: blocks.filter((b) => b.paragraph).length,
      chars,
      pages: layout.pageCount,
    };
    return layout;
  }

  // ---- time-sliced ----------------------------------------------------------------
  const layout = new ChapterLayout(section, content, [], theme, width, height, true, columns, frame);
  layout.images = images;
  hooks.onStart?.(layout);
  const budget = Math.max(1, flags.sliceMs);
  let typesetMs = 0;
  let paginateMs = 0;
  let batch: LaidOutBlock[] = [];
  let sliceStart = now();
  for (const block of content.blocks) {
    const tb = now();
    batch.push(build(block));
    typesetMs += now() - tb;
    if (now() - sliceStart >= budget) {
      const tp = now();
      layout.appendBlocks(batch);
      paginateMs += now() - tp;
      batch = [];
      if (hooks.shouldYield && !hooks.shouldYield()) {
        sliceStart = now();
        continue; // a waiter wants pages: keep going (pages are already published)
      }
      await yieldToEventLoop();
      if (hooks.isStale?.()) {
        layout.dispose();
        throw new StaleLayoutError();
      }
      sliceStart = now();
    }
  }
  const tp = now();
  if (batch.length) layout.appendBlocks(batch);
  layout.finishLayout();
  paginateMs += now() - tp;
  layout.stats = {
    imagesMs: t1 - t0,
    typesetMs,
    paginateMs,
    images: imageBlocks.length,
    paragraphs: layout.blocks.filter((b) => b.paragraph).length,
    chars,
    pages: layout.pageCount,
  };
  return layout;
}
