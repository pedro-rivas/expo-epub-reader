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
  type SkImage,
  type SkParagraph,
  type SkParagraphBuilder,
  type SkTextStyle,
  type SkTypefaceFontProvider,
} from 'react-native-skia';

import { DEFAULT_EXPERIMENTS, type ExperimentFlags } from '../experiments';
import { now } from '../perf';
import { blocksInRange, flowLayout, positionAtY, yForPosition, type Flow } from './flow';
import type { ImageCache } from './images';
import { paginate, pageForPosition, type MeasuredBlock, type MeasuredLine, type Page, type PagePosition } from './paginator';
import type { ReaderTheme } from './theme';
import {
  blockText,
  cfiAt,
  type Block,
  type ChapterContent,
  type ImageBlock,
  type Run,
  type TextBlock,
} from '../content/htmlToBlocks';
import type { RunStyle } from '../content/styles';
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
  image?: SkImage | null;
  imageWidth?: number;
  imageHeight?: number;
  lines: MeasuredLine[];
}

export interface HitResult {
  block: number;
  charIndex: number;
  href?: string;
}

export interface TypesetOptions {
  width: number;
  height: number;
  theme: ReaderTheme;
  fontProvider?: SkTypefaceFontProvider | null;
  images: ImageCache;
  experiments?: ExperimentFlags;
}

/** Per-chapter typesetting state used by the experiment variants. */
interface TypesetContext {
  flags: ExperimentFlags;
  reuseBuilders: boolean;
  fontProvider?: SkTypefaceFontProvider | null;
  builders: Map<TextAlign, SkParagraphBuilder>;
  styles: WeakMap<RunStyle, Map<string, SkTextStyle>>;
  paragraphs: number;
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
  if (s.smallCaps) style.fontFeatures = [{ name: 'smcp', value: 1 }];
  return style;
}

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

function buildTextBlock(block: TextBlock, theme: ReaderTheme, width: number, ctx: TypesetContext): LaidOutBlock {
  const em = theme.fontSize;
  const x = block.marginLeft * em;
  const w = Math.max(40, width - x);
  const heading = block.headingLevel !== undefined;
  const lineHeight = block.lineHeight ?? (heading ? Math.max(1.2, theme.lineHeight - 0.2) : theme.lineHeight);
  const builder = builderFor(ctx, alignFor(block, theme));

  let textOffset = 0;
  const indentPx = block.indent * em;
  if (indentPx > 0.5) {
    builder.addPlaceholder(indentPx, 1, PlaceholderAlignment.Baseline, TextBaseline.Alphabetic, 0);
    textOffset = 1;
  }
  for (const run of block.runs) {
    builder.pushStyle(textStyleFor(run, theme, heading, lineHeight, ctx));
    builder.addText(run.text);
    builder.pop();
  }
  const paragraph = builder.build();
  if (ctx.reuseBuilders) builder.reset();
  ctx.paragraphs++;
  paragraph.layout(w);

  const fullText = (textOffset ? '￼' : '') + blockText(block);
  const fromSkia = detectIndexUnits() === 'utf8' ? utf8ToUtf16Mapper(fullText) : (i: number) => i;
  const toBlockIndex = (i: number) => Math.max(0, fromSkia(i) - textOffset);

  const metrics = paragraph.getLineMetrics();
  const lines: MeasuredLine[] = [];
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
  const height = Math.max(paragraph.getHeight(), prevBottom);
  if (lines.length) lines[lines.length - 1].bottom = height;
  return { block, x, width: w, height, paragraph, textOffset, toBlockIndex, lines };
}

function buildImageBlock(block: ImageBlock, image: SkImage | null, width: number, pageHeight: number, theme: ReaderTheme): LaidOutBlock {
  const x = block.marginLeft * theme.fontSize;
  const avail = Math.max(40, width - x);
  if (!image) {
    // alt-text placeholder box
    const h = theme.fontSize * 3;
    return { block, x, width: avail, height: h, image: null, imageWidth: avail, imageHeight: h, textOffset: 0, lines: [] };
  }
  let w = block.width ?? image.width();
  let h = block.height ?? (block.width ? (image.height() * block.width) / image.width() : image.height());
  const maxH = block.fullPage ? pageHeight : pageHeight * 0.92;
  const scale = Math.min(1, avail / w, maxH / h);
  // small inline-ish images (e.g. ornaments) keep their size; big ones fit the column
  w *= scale;
  h *= scale;
  if (block.fullPage) {
    const fit = Math.min(avail / image.width(), pageHeight / image.height());
    w = image.width() * fit;
    h = image.height() * fit;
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

export class ChapterLayout {
  pages: Page[] = [];
  /** Timings/counters of the last layout pass. */
  stats?: LayoutStats;
  readonly contentWidth: number;
  readonly contentHeight: number;
  /** Blocks measured in px (shared by the paginator and the scrolled flow). */
  private readonly measured: MeasuredBlock[];

  constructor(
    readonly section: Section,
    readonly content: ChapterContent,
    readonly blocks: LaidOutBlock[],
    readonly theme: ReaderTheme,
    readonly width: number,
    readonly height: number,
  ) {
    this.contentWidth = width - theme.margins.left - theme.margins.right;
    this.contentHeight = height - theme.margins.top - theme.margins.bottom;
    const em = theme.fontSize;
    const measured: MeasuredBlock[] = blocks.map((b) => ({
      kind: b.block.kind,
      height: b.height,
      marginTop: b.block.marginTop * em,
      marginBottom: b.block.marginBottom * em,
      lines: b.block.kind === 'text' ? b.lines : undefined,
      keepWithNext: b.block.kind === 'text' ? b.block.keepWithNext : false,
      pageBreakBefore: b.block.pageBreakBefore,
      fullPage: b.block.kind === 'image' ? b.block.fullPage : false,
    }));
    this.measured = measured;
    this.pages = paginate(measured, this.contentHeight);
  }

  get pageCount(): number {
    return this.pages.length;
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
    const { margins } = this.theme;
    for (const slice of page.slices) {
      this.paintBlock(canvas, slice.block, margins.top + slice.y, slice.offsetY, slice.height);
    }
  }

  /**
   * Draw (part of) one block: its visible slice starts `offsetY` px into the block, is
   * `height` px tall and is placed at `top` on the canvas. Shared by paged and scrolled
   * rendering so both draw identically.
   */
  private paintBlock(canvas: SkCanvas, index: number, top: number, offsetY: number, height: number): void {
    const { margins } = this.theme;
    const lb = this.blocks[index];
    const left = margins.left + lb.x;
    if (lb.paragraph) {
      canvas.save();
      // clip vertically to the slice; generous horizontally for italic overhangs
      canvas.clipRect(Skia.XYWHRect(0, top - 0.5, this.width, height + 1), 1, true);
      lb.paragraph.paint(canvas, left, top - offsetY);
      canvas.restore();
    } else if (lb.block.kind === 'image') {
      const paint = Skia.Paint();
      if (lb.image) {
        canvas.drawImageRect(
          lb.image,
          Skia.XYWHRect(0, 0, lb.image.width(), lb.image.height()),
          Skia.XYWHRect(left, top, lb.imageWidth!, Math.min(lb.imageHeight!, height)),
          paint,
        );
      } else {
        paint.setColor(Skia.Color(this.theme.mutedColor));
        paint.setStyle(1); // stroke
        canvas.drawRect(Skia.XYWHRect(left, top, lb.imageWidth!, height), paint);
      }
    } else if (lb.block.kind === 'rule') {
      const paint = Skia.Paint();
      paint.setColor(Skia.Color(this.theme.mutedColor));
      paint.setStrokeWidth(1);
      const cx = margins.left + this.contentWidth / 2;
      const half = this.contentWidth * 0.2;
      canvas.drawLine(cx - half, top + height / 2, cx + half, top + height / 2, paint);
    }
  }

  /** Map a tap at page coordinates to a block/char (and link href, if any). */
  hitTest(pageIndex: number, x: number, y: number): HitResult | undefined {
    const page = this.pages[pageIndex];
    if (!page) return undefined;
    const { margins } = this.theme;
    for (const slice of page.slices) {
      const top = margins.top + slice.y;
      if (y < top || y > top + slice.height) continue;
      return this.hitBlock(slice.block, x, y - top + slice.offsetY);
    }
    return undefined;
  }

  /** Hit-test inside one block; `py` is relative to the block's top. */
  private hitBlock(index: number, x: number, py: number): HitResult {
    const lb = this.blocks[index];
    if (!lb.paragraph || lb.block.kind !== 'text') return { block: index, charIndex: 0 };
    const px = x - this.theme.margins.left - lb.x;
    // links: check run rects (UTF-16 indices + placeholder offset)
    let pos = 0;
    for (const run of lb.block.runs) {
      const end = pos + run.text.length;
      if (run.href) {
        const rects = lb.paragraph.getRectsForRange(pos + lb.textOffset, end + lb.textOffset);
        const slop = 6;
        if (rects.some((r) => px >= r.x - slop && px <= r.x + r.width + slop && py >= r.y - slop && py <= r.y + r.height + slop)) {
          return { block: index, charIndex: pos, href: run.href };
        }
      }
      pos = end;
    }
    const glyph = lb.paragraph.getGlyphPositionAtCoordinate(px, py);
    return { block: index, charIndex: Math.max(0, glyph - lb.textOffset) };
  }

  // ---------------------------------------------------------------- scrolled flow --
  // In scroll mode a chapter is one strip: margins.top + flow + margins.bottom.

  private flowCache?: Flow;

  /** Continuous arrangement of the blocks (computed on first use). */
  get flow(): Flow {
    if (!this.flowCache) this.flowCache = flowLayout(this.measured);
    return this.flowCache;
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
    for (const b of blocksInRange(flow, this.measured, y0 - mt, y1 - mt)) {
      this.paintBlock(canvas, b, mt + flow.tops[b] - y0, 0, this.measured[b].height);
    }
  }

  /** Map a tap at strip coordinates to a block/char (and link href, if any). */
  hitTestAt(x: number, y: number): HitResult | undefined {
    const mt = this.theme.margins.top;
    const flow = this.flow;
    for (const b of blocksInRange(flow, this.measured, y - mt, y - mt + 1)) {
      return this.hitBlock(b, x, y - mt - flow.tops[b]);
    }
    return undefined;
  }

  dispose(): void {
    // Paragraphs are only used synchronously on the JS thread (painting into pictures,
    // hit-testing); the render thread draws the recorded SkPictures, which own their
    // own copies of the text. So they can be released right away.
    for (const b of this.blocks) {
      try {
        b.paragraph?.dispose?.();
      } catch {
        // already released
      }
      b.paragraph = undefined;
    }
  }
}

/** Load images, build paragraphs and paginate one chapter. */
export async function layoutChapter(section: Section, content: ChapterContent, opts: TypesetOptions): Promise<ChapterLayout> {
  const { theme, width, height, images, fontProvider } = opts;
  const ctx: TypesetContext = {
    flags: opts.experiments ?? DEFAULT_EXPERIMENTS,
    reuseBuilders: (opts.experiments ?? DEFAULT_EXPERIMENTS).builderReuse,
    fontProvider,
    builders: new Map(),
    styles: new WeakMap(),
    paragraphs: 0,
  };
  const contentWidth = width - theme.margins.left - theme.margins.right;
  const contentHeight = height - theme.margins.top - theme.margins.bottom;

  const t0 = now();
  const imagePaths = content.blocks.filter((b): b is ImageBlock => b.kind === 'image').map((b) => b.src);
  const loaded = new Map<string, SkImage | null>();
  await Promise.all(imagePaths.map(async (p) => loaded.set(p, await images.load(p))));
  const t1 = now();

  let chars = 0;
  const blocks: LaidOutBlock[] = content.blocks.map((block) => {
    if (block.kind === 'text') {
      for (const r of block.runs) chars += r.text.length;
      return buildTextBlock(block, theme, contentWidth, ctx);
    }
    if (block.kind === 'image') return buildImageBlock(block, loaded.get(block.src) ?? null, contentWidth, contentHeight, theme);
    return { block, x: 0, width: contentWidth, height: theme.fontSize, textOffset: 0, lines: [] };
  });
  const t2 = now();
  const layout = new ChapterLayout(section, content, blocks, theme, width, height);
  const t3 = now();
  layout.stats = {
    imagesMs: t1 - t0,
    typesetMs: t2 - t1,
    paginateMs: t3 - t2,
    images: imagePaths.length,
    paragraphs: blocks.filter((b) => b.paragraph).length,
    chars,
    pages: layout.pageCount,
  };
  return layout;
}
