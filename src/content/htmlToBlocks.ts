/**
 * Converts a chapter's XHTML DOM into a flat list of layout blocks for the Skia
 * typesetter. Each text run remembers which DOM text node (and offsets) it came from
 * so page positions can be turned into CFIs and back.
 */
import { XMLSerializer } from '@xmldom/xmldom';

import { PathMemo, sameSteps } from './cfiPath';
import { readerDeclarations, type DarkPicture, type StyleResolver } from './css';
import {
  DEFAULT_RUN_STYLE,
  blockDefaults,
  headingLevel,
  inlineDefaults,
  mergeRun,
  parseInlineStyle,
  sameRunStyle,
  type InlineCss,
  type BlockStyle,
  type RunStyle,
} from './styles';
import { EpubCFI, type CfiStep } from '../core/epubcfi';
import { isAbsoluteUrl, resolveFrom } from '../core/utils/path';
import {
  ELEMENT_NODE,
  bodyOf,
  elementChildren,
  epubType,
  isText,
  localName,
  type Document,
  type Element,
  type Node,
} from '../core/utils/xml';

export interface Run {
  text: string;
  style: RunStyle;
  /** Resolved href for links (archive path with #fragment, or absolute URL). */
  href?: string;
  /** The link is a note reference (footnote/endnote marker). */
  noteref?: boolean;
  /** Source DOM text node; undefined for generated text (list markers, `\n`). */
  node?: Node;
  /** CFI steps of the source text node (DOM-free positions; see cfiPath.ts). */
  steps?: CfiStep[];
  /** For each UTF-16 char of `text`, its offset inside `node` (same length as text). */
  offsets?: number[];
}

export interface Anchor {
  id: string;
  /** Character index inside the block's concatenated text. */
  index: number;
}

interface BlockBase {
  /** Position in the chapter's block list. */
  index: number;
  marginTop: number;
  marginBottom: number;
  marginLeft: number;
  /** ids of elements that start inside this block (for #fragment navigation). */
  anchors: Anchor[];
  pageBreakBefore?: boolean;
  /** CSS `clear`: start below the floated pictures before it on that side (or both). */
  clearFloats?: 'left' | 'right' | 'both';
  /** Right inset in em from the column's right edge (inside a box; the margins around a picture). */
  marginRight?: number;
  /** The boxes (borders/backgrounds) the block is in, outermost first (`ChapterContent.boxes`). */
  boxes?: number[];
  /**
   * Space in em above the block that doesn't collapse with margins: from the top edge of the
   * boxes that start at this block (their border and padding) to the block's top.
   */
  insetTop?: number;
  /** Space in em below the block to the bottom edge of the boxes that end at it. */
  insetBottom?: number;
}

export type BoxBorderStyle = 'solid' | 'dashed' | 'dotted' | 'double';

export interface BoxBorder {
  /** Width in em. */
  width: number;
  style: BoxBorderStyle;
  /** The book's colour (drawn when it reads well on the theme's background). */
  color?: string;
}

/**
 * A block element with a border or a background (CSS box): drawn behind the blocks it
 * holds, which are inset by its border and padding. Boxes nest; a box crossing a page
 * break is open at the break.
 */
export interface Box {
  /** Left edge in em from the column's left; right edge in em from the column's right. */
  left: number;
  right: number;
  border: Partial<Record<'top' | 'right' | 'bottom' | 'left', BoxBorder>>;
  /** Background colour (CSS), drawn in a way that reads on the theme. */
  background?: string;
  /** Corner radius in em. */
  radius?: number;
  /** First and last block in the box. */
  first: number;
  last: number;
  /** From the box's top edge to its first block's top, and from its last block's bottom to its bottom edge (em). */
  insetTop: number;
  insetBottom: number;
}

export interface TextBlock extends BlockBase {
  kind: 'text';
  tag: string;
  runs: Run[];
  align: BlockStyle['align'];
  indent: number;
  lineHeight?: number;
  headingLevel?: number;
  /** Avoid ending a page right after this block (headings). */
  keepWithNext: boolean;
  /** The block is a table cell (laid out in a grid with the other cells of its table). */
  cell?: TableCell;
  /** A floated picture's caption: set under the picture, at its width (after its block). */
  floatCaption?: boolean;
  /** CSS `word-break: keep-all`: CJK and Hangul words aren't broken across lines. */
  keepAll?: boolean;
  /**
   * A drop cap: the block's first `dropCap` characters (a floated first letter, from
   * `::first-letter { float: left }` or a floated `<span>`) are set large beside the lines.
   */
  dropCap?: number;
  /**
   * Ruby (furigana): readings set small above their base, or beside it in vertical text.
   * `start`/`end` are the base's characters in the block's text; the reading (`<rt>`) is
   * not part of the text.
   */
  ruby?: RubyAnnotation[];
}

export interface RubyAnnotation {
  start: number;
  end: number;
  text: string;
}

/** Where a table cell sits. Each cell is one text block; its table's cells are consecutive. */
export interface TableCell {
  /** Table number in the chapter. */
  table: number;
  row: number;
  /** First column (cells spanning rows above are skipped). */
  col: number;
  colspan: number;
  /** Columns in the table. */
  cols: number;
  /** A header cell (<th>, or a row of <thead>). */
  header: boolean;
  /** The row repeats at the top of each page the table continues on (<thead> rows). */
  repeat: boolean;
  /** The table draws cell borders (`border` attribute). */
  border: boolean;
  /** The table's own width (CSS or `width` attribute); without one it is as wide as its content. */
  width?: { pct: number } | { em: number };
  /** The table is centred (`margin: auto` or `align="center"`). */
  center?: boolean;
  /** The table's caption: a borderless first row across all columns (row -1). */
  caption?: boolean;
}

export interface ImageBlock extends BlockBase {
  kind: 'image';
  /** Archive path of the image. */
  src: string;
  alt: string;
  /** Intrinsic size hints from attributes, if present. */
  width?: number;
  height?: number;
  /** Source element (absent when restored from a serialized cache). */
  node?: Node;
  /** CFI steps of the source element. */
  steps?: CfiStep[];
  /** Full-page images (cover pages, plates) get their own page. */
  fullPage: boolean;
  /**
   * Markup of an inline `<svg>` drawing (then `src` is the chapter's href, which its
   * relative links resolve against).
   */
  svg?: string;
  /**
   * A floated picture (CSS `float`): it sits at the left or right edge and the text that
   * follows wraps beside it. `width` is the floated box's CSS width, if it has one.
   */
  float?: { side: 'left' | 'right'; width?: { pct: number } | { em: number } };
  /** What the book's stylesheet asks for this picture on a dark page. */
  dark?: DarkPicture;
}

export interface RuleBlock extends BlockBase {
  kind: 'rule';
}

export type Block = TextBlock | ImageBlock | RuleBlock;

export interface ChapterContent {
  href: string;
  blocks: Block[];
  /** Boxes (borders and backgrounds) around blocks; see `Block.boxes`. */
  boxes?: Box[];
  /**
   * The chapter is written vertically (CSS `writing-mode: vertical-rl` on `html` or `body`):
   * columns run top to bottom, right to left.
   */
  vertical?: boolean;
  /** id → block index (first block containing the anchor). */
  anchors: Map<string, { block: number; index: number }>;
}

const HIDDEN = new Set(['head', 'script', 'style', 'title', 'noscript', 'template', 'meta', 'link', 'object', 'audio', 'video', 'math', 'iframe', 'button', 'input', 'select', 'textarea']);
const BLOCK_TAGS = new Set([
  'html', 'body', 'p', 'div', 'section', 'article', 'aside', 'header', 'footer', 'nav', 'main', 'blockquote',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'pre', 'figure', 'figcaption',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'caption', 'hr', 'address', 'center', 'hgroup', 'details', 'summary',
]);
const WS = /[ \t\n\r\f]/;
/** A table cell with more text than this is prose set in a table for layout. */
const LAYOUT_CELL_CHARS = 500;

interface Ctx {
  run: RunStyle;
  block: BlockStyle;
  tag: string; // nearest block tag
  href?: string;
  noteref?: boolean;
  /** Inside <sup> (note references are usually superscript). */
  sup?: boolean;
  list?: { ordered: boolean; counter: number };
  /** Inside a table cell: block elements are laid out inline. */
  inCell?: boolean;
  /** Inside a layout table read in order: its cells are plain blocks. */
  linear?: boolean;
  /** Inside a floated box that holds just a picture (and maybe a caption): the picture floats. */
  float?: ImageBlock['float'];
  /** Inside a floated picture box with a caption: its text goes with the picture. */
  floatCaption?: boolean;
  /** The block's `::first-letter` floats (a drop cap) until its first letter is added. */
  firstLetter?: { style: Partial<RunStyle>; pending: boolean };
  /** Inside `<ruby>`: its block, and where the base text of the next reading starts. */
  ruby?: { block: TextBlock; start: number };
}

/** Tags that draw a picture. */
const PICTURE_TAGS = new Set(['img', 'svg', 'image']);

/** Longest caption (characters) a floated picture box may hold and still float. */
const MAX_FLOAT_CAPTION = 300;

/**
 * A box that can float as a picture: an `<img>`, an element whose only content is one
 * picture, or one picture followed by a short caption (`'captioned'`). Anything else
 * (more pictures, text before the picture, long text, tables or lists) is not.
 */
function pictureBox(el: Element, tag: string): 'picture' | 'captioned' | false {
  if (tag === 'img' || tag === 'image') return 'picture';
  const text = el.textContent?.trim() ?? '';
  if (tag === 'svg') return text ? false : 'picture';
  if (text.length > MAX_FLOAT_CAPTION) return false;
  let pictures = 0;
  let textBefore = false;
  let blocked = false;
  const visit = (node: Node): void => {
    const kids = node.childNodes;
    for (let i = 0; i < kids.length && pictures < 2 && !blocked; i++) {
      const k = kids[i];
      if (isText(k)) {
        if (!pictures && k.nodeValue?.trim()) textBefore = true;
        continue;
      }
      if (k.nodeType !== ELEMENT_NODE) continue;
      const name = localName(k as Element);
      if (PICTURE_TAGS.has(name)) pictures++;
      else if (name === 'table' || name === 'ul' || name === 'ol') blocked = true;
      else visit(k);
    }
  };
  visit(el);
  if (pictures !== 1 || blocked) return false;
  if (!text) return 'picture';
  return textBefore ? false : 'captioned';
}

export interface HtmlToBlocksOptions {
  /** Archive path of the chapter (to resolve image/link hrefs). */
  href: string;
  /** Default paragraph spacing in em (margin above and below plain <p>, collapsed). */
  paragraphSpacing?: number;
  /**
   * The book's stylesheets for this chapter. Matched declarations are applied before
   * the element's own `style=""` (reader defaults < book CSS < inline style), after
   * `readerDeclarations` removes what the reader controls (colours, fonts, page margins).
   */
  styles?: StyleResolver | null;
  /**
   * Leave out footnotes placed in the text as `<aside epub:type="footnote">` (or
   * endnote/rearnote/`role="doc-footnote"`), for readers that show notes in popups.
   */
  hideFootnotes?: boolean;
  /**
   * Font families embedded in the book (lower-case) whose `font-family` declarations are
   * kept (publisher fonts). Other families follow the reader's theme.
   */
  embeddedFonts?: ReadonlySet<string>;
}

export function htmlToBlocks(doc: Document, options: HtmlToBlocksOptions): ChapterContent {
  const { href } = options;
  const paragraphSpacing = options.paragraphSpacing ?? 0.5;
  const paths = new PathMemo();
  const styles = options.styles ?? null;
  /** Book CSS + inline style of an element, parsed together in cascade order. */
  const styleOf = (el: Element, tag: string, parentScale: number): InlineCss | null => {
    const inline = el.getAttribute('style') ?? '';
    let book = '';
    if (styles) {
      const matched = styles.declarationsFor(el);
      if (matched) {
        // memoized per resolver: chapters sharing a stylesheet share the work
        const key = `r|${tag === 'body' || tag === 'html' ? 'root' : ''}|${options.embeddedFonts?.size ? 'pf' : ''}|${matched}`;
        book = styles.memo.get(key) as string | undefined ?? '';
        if (!styles.memo.has(key)) {
          book = readerDeclarations(matched, tag, options.embeddedFonts);
          styles.memo.set(key, book);
        }
      }
    }
    if (!book && !inline) return null;
    const decls = book && inline ? `${book};${inline}` : book || inline;
    if (!styles || inline) return parseInlineStyle(decls, parentScale);
    const key = `p|${parentScale}|${decls}`;
    let parsed = styles.memo.get(key) as InlineCss | undefined;
    if (!parsed) {
      parsed = parseInlineStyle(decls, parentScale);
      styles.memo.set(key, parsed);
    }
    return parsed;
  };
  const blocks: Block[] = [];
  const anchors = new Map<string, { block: number; index: number }>();
  let pendingMarginTop = 0;
  let pendingAnchors: string[] = [];
  let pendingBreak = false;
  let pendingClear: 'left' | 'right' | 'both' | null = null;
  const boxes: Box[] = [];
  /** Boxes being filled, outermost first. */
  const openBoxes: OpenBox[] = [];

  // The text block being filled
  let cur: TextBlock | null = null;
  let curLen = 0;
  let lastWasSpace = true; // at block start, leading whitespace is dropped

  const baseBlock: BlockStyle = {
    align: 'start',
    indent: 0,
    marginLeft: 0,
    marginTop: 0,
    marginBottom: 0,
    preformatted: false,
    hidden: false,
    pageBreakBefore: false,
    pageBreakAfter: false,
  };

  const registerAnchor = (id: string, block: number, index: number) => {
    if (!anchors.has(id)) anchors.set(id, { block, index });
  };

  const pushBlock = (b: Block) => {
    b.marginTop = Math.max(b.marginTop, pendingMarginTop);
    pendingMarginTop = 0;
    if (pendingBreak) {
      b.pageBreakBefore = true;
      pendingBreak = false;
    }
    if (pendingClear) {
      b.clearFloats = pendingClear;
      pendingClear = null;
    }
    for (const id of pendingAnchors) {
      b.anchors.push({ id, index: 0 });
      registerAnchor(id, b.index, 0);
    }
    pendingAnchors = [];
    if (openBoxes.length) {
      b.boxes = openBoxes.map((o) => o.id);
      // the boxes that start here (the innermost ones): from the outermost's top edge, each
      // box's border and padding, the margins of the boxes inside it, and the block's own
      // margin are space that doesn't collapse; the outermost box's margin does
      // (a floated picture or its caption sits level with the block after it: that block opens them)
      const beside = (b.kind === 'image' && !!b.float) || (b.kind === 'text' && !!b.floatCaption);
      const opening = beside ? [] : openBoxes.filter((o) => boxes[o.id].first < 0);
      if (opening.length) {
        let inset = b.marginTop;
        for (let k = opening.length - 1; k >= 0; k--) {
          const o = opening[k];
          inset += o.top;
          boxes[o.id].insetTop = inset;
          boxes[o.id].first = b.index;
          if (k > 0) inset += o.marginTop;
        }
        b.insetTop = inset;
        b.marginTop = opening[0].marginTop;
      }
    }
    blocks.push(b);
  };

  /** A picture's right inset: of the boxes it is in, and of the margins around it. */
  const pictureRight = (ctx: Ctx): { marginRight?: number } => {
    const right = (ctx.block.marginRight ?? 0) + (ctx.block.pictureRight ?? 0);
    return right ? { marginRight: right } : {};
  };

  const ensureBlock = (ctx: Ctx): TextBlock => {
    if (cur) return cur;
    const level = headingLevel(ctx.tag);
    cur = {
      kind: 'text',
      index: blocks.length,
      tag: ctx.tag,
      runs: [],
      align: ctx.block.align,
      indent: ctx.block.indent,
      lineHeight: ctx.block.lineHeight,
      marginTop: ctx.block.marginTop,
      marginBottom: ctx.block.marginBottom,
      marginLeft: ctx.block.marginLeft,
      ...(ctx.block.marginRight ? { marginRight: ctx.block.marginRight } : {}),
      anchors: [],
      headingLevel: level,
      keepWithNext: level !== undefined,
    };
    if (ctx.floatCaption) cur.floatCaption = true;
    if (ctx.block.keepAll) cur.keepAll = true;
    curLen = 0;
    lastWasSpace = true;
    pushBlock(cur);
    if (ctx.list && ctx.tag === 'li') {
      const marker = ctx.list.ordered ? `${ctx.list.counter}. ` : '• ';
      appendRun(cur, { text: marker, style: ctx.run });
      lastWasSpace = true;
    }
    return cur;
  };

  const appendRun = (block: TextBlock, run: Run) => {
    const last = block.runs[block.runs.length - 1];
    if (
      last &&
      last.node === run.node &&
      last.href === run.href &&
      last.noteref === run.noteref &&
      sameRunStyle(last.style, run.style) &&
      (!!last.offsets === !!run.offsets)
    ) {
      last.text += run.text;
      if (last.offsets && run.offsets) last.offsets.push(...run.offsets);
    } else {
      block.runs.push(run);
    }
    curLen += run.text.length;
  };

  const flush = () => {
    if (!cur) return;
    // trim trailing collapsible whitespace
    for (let i = cur.runs.length - 1; i >= 0; i--) {
      const r = cur.runs[i];
      const trimmed = r.text.replace(/ +$/, '');
      if (trimmed.length !== r.text.length) {
        if (r.offsets) r.offsets.length = trimmed.length;
        r.text = trimmed;
      }
      if (r.text.length) break;
      cur.runs.pop();
    }
    if (!cur.cell && (!cur.runs.length || cur.runs.every((r) => !r.text.replace(/[\s\u00a0]/g, '')))) {
      // empty block (e.g. <p>&nbsp;</p>): keep its vertical space, drop it
      blocks.pop();
      const reopened = openBoxes.filter((o) => boxes[o.id].first === cur!.index);
      for (const o of reopened) boxes[o.id].first = -1;
      pendingMarginTop = Math.max(pendingMarginTop, (reopened.length ? 0 : cur.marginTop) + 0.8);
      for (const a of cur.anchors) {
        pendingAnchors.push(a.id);
        anchors.delete(a.id);
      }
    }
    cur = null;
    curLen = 0;
  };

  const addText = (node: Node, ctx: Ctx) => {
    const raw = node.nodeValue ?? '';
    if (!raw) return;
    if (!ctx.block.preformatted && !cur && !/[^ \t\n\r\f]/.test(raw)) return; // inter-block whitespace
    const block = ensureBlock(ctx);
    let text = '';
    const offsets: number[] = [];
    const transform = ctx.run.transform;
    for (let i = 0; i < raw.length; i++) {
      let ch = raw[i];
      if (!ctx.block.preformatted && WS.test(ch)) {
        if (lastWasSpace) continue;
        ch = ' ';
        lastWasSpace = true;
      } else {
        lastWasSpace = ch === '\n';
      }
      if (transform === 'uppercase') ch = ch.toUpperCase();
      else if (transform === 'lowercase') ch = ch.toLowerCase();
      text += ch;
      offsets.push(i);
    }
    if (transform === 'capitalize') text = text.replace(/(^|\s)(\p{L})/gu, (_m, s: string, c: string) => s + c.toUpperCase());
    if (!text) return;
    const letter = ctx.firstLetter;
    if (letter?.pending && /\S/.test(text)) {
      letter.pending = false;
      // the first letter, with punctuation before it (an opening quote), is the drop cap
      const m = curLen === 0 ? /^\s*[\p{P}\p{S}]*[\p{L}\p{N}]/u.exec(text) : null;
      if (m) {
        const n = m[0].length;
        appendRun(block, { text: text.slice(0, n), style: mergeRun(ctx.run, letter.style), href: ctx.href, noteref: ctx.noteref, node, steps: paths.path(node), offsets: offsets.slice(0, n) });
        block.dropCap = curLen;
        if (n === text.length) return;
        appendRun(block, { text: text.slice(n), style: ctx.run, href: ctx.href, noteref: ctx.noteref, node, steps: paths.path(node), offsets: offsets.slice(n) });
        return;
      }
    }
    appendRun(block, { text, style: ctx.run, href: ctx.href, noteref: ctx.noteref, node, steps: paths.path(node), offsets });
  };

  const addImage = (el: Element, src: string, ctx: Ctx) => {
    if (ctx.inCell) {
      // a cell is one paragraph: an image in it shows as its alt text
      const alt = el.getAttribute('alt')?.trim();
      if (alt) appendRun(ensureBlock(ctx), { text: alt, style: ctx.run });
      return;
    }
    flush();
    const resolved = isAbsoluteUrl(src) ? src : resolveFrom(href, src).split('#')[0];
    const num = (v: string | null) => {
      const n = v ? parseFloat(v) : NaN;
      return isNaN(n) || (v && v.endsWith('%')) ? undefined : n;
    };
    const img: ImageBlock = {
      kind: 'image',
      index: blocks.length,
      src: resolved,
      alt: el.getAttribute('alt') || '',
      width: num(el.getAttribute('width')),
      height: num(el.getAttribute('height')),
      node: el,
      steps: paths.path(el),
      marginTop: Math.max(ctx.block.marginTop, 0.4),
      marginBottom: 0.4,
      marginLeft: ctx.block.marginLeft,
      ...pictureRight(ctx),
      anchors: [],
      fullPage: false,
    };
    if (ctx.float) img.float = ctx.float;
    const dark = styles?.darkPictureFor(el);
    if (dark) img.dark = dark;
    const id = el.getAttribute('id');
    if (id) pendingAnchors.push(id);
    pushBlock(img);
  };

  /** The box's last block is placed: the space below it, or drop the box if it holds nothing. */
  const closeBox = (open: OpenBox) => {
    openBoxes.pop();
    const box = boxes[open.id];
    if (box.first < 0) {
      // nothing inside but floats, if anything (boxes inside it were empty too, and are
      // gone): just its margins
      boxes.pop();
      for (let i = blocks.length - 1; i >= 0 && blocks[i].boxes?.includes(open.id); i--) {
        const rest = blocks[i].boxes!.filter((id) => id !== open.id);
        if (rest.length) blocks[i].boxes = rest;
        else delete blocks[i].boxes;
      }
      pendingMarginTop = Math.max(pendingMarginTop, open.marginTop, open.marginBottom);
      return;
    }
    const last = blocks[blocks.length - 1];
    // the space below the last block: its margin (or a box inside ending with it, and that
    // box's margin), then this box's padding and border
    const inner = last.insetBottom !== undefined ? last.insetBottom + last.marginBottom : Math.max(last.marginBottom, pendingMarginTop);
    pendingMarginTop = 0;
    box.last = last.index;
    box.insetBottom = inner + open.bottom;
    last.insetBottom = box.insetBottom;
    last.marginBottom = open.marginBottom;
  };

  const walk = (node: Node, ctx: Ctx) => {
    const kids = node.childNodes;
    for (let i = 0; i < kids.length; i++) {
      const child = kids[i];
      if (isText(child)) {
        addText(child, ctx);
        continue;
      }
      if (child.nodeType !== ELEMENT_NODE) continue;
      const el = child as Element;
      const tag = localName(el);
      if (HIDDEN.has(tag)) continue;
      // ruby: a reading is an annotation of the base text before it (`<rp>`: fallback brackets)
      if (tag === 'rp') continue;
      if (tag === 'rt' || tag === 'rtc') {
        const ruby = ctx.ruby;
        const reading = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (ruby && cur === ruby.block) {
          const text = blockText(ruby.block);
          let start = ruby.start;
          let end = curLen;
          while (start < end && /\s/.test(text[start])) start++;
          while (end > start && /\s/.test(text[end - 1])) end--;
          if (reading && end > start) (ruby.block.ruby ??= []).push({ start, end, text: reading });
          ruby.start = curLen;
        }
        continue;
      }
      if (el.hasAttribute('hidden')) continue;
      const type = epubType(el);
      if (/\bpagebreak\b/.test(type) && !el.textContent?.trim()) continue;
      if (options.hideFootnotes && tag === 'aside' && isFootnoteAside(el, type)) continue;

      const css = styleOf(el, tag, ctx.run.fontScale);
      if (css?.display === 'none') continue;

      // ---- images ------------------------------------------------------
      // a floated picture, or a floated box holding just one (Gutenberg's `figleft`
      // illustrations and pictured initials): the text after it wraps beside it
      const box = css?.float && !ctx.inCell ? pictureBox(el, tag) : false;
      const floated = box && css?.float ? { side: css.float, ...(css.width ? { width: css.width } : {}) } : undefined;
      if (tag === 'img') {
        const src = el.getAttribute('src');
        if (src) addImage(el, src, floated ? { ...ctx, float: floated } : ctx);
        continue;
      }
      if (tag === 'image') {
        // SVG <image xlink:href="..."> (common for cover pages)
        const src = svgImageHref(el);
        if (src) addImage(el, src, floated ? { ...ctx, float: floated } : ctx);
        continue;
      }
      if (tag === 'svg') {
        // a drawing (paths, shapes, text) becomes an SVG image; a wrapper around <image>
        // elements (cover pages) shows those images
        const svgCtx = floated ? { ...ctx, float: floated } : ctx;
        if (svgHasDrawing(el)) addInlineSvg(el, svgCtx);
        else walkSvg(el, svgCtx);
        continue;
      }
      if (tag === 'br') {
        const block = ensureBlock(ctx);
        appendRun(block, { text: '\n', style: ctx.run });
        lastWasSpace = true;
        continue;
      }
      if (tag === 'table' && !ctx.inCell && !isLayoutTable(el)) {
        walkTable(el, ctx, css);
        continue;
      }
      if (tag === 'hr' && ctx.inCell) continue;
      if (tag === 'hr') {
        flush();
        // (inside a box, between its sides)
        const inBox = openBoxes.length > 0;
        pushBlock({
          kind: 'rule',
          index: blocks.length,
          marginTop: 0.8,
          marginBottom: 0.8,
          marginLeft: inBox ? ctx.block.marginLeft : 0,
          ...(inBox && ctx.block.marginRight ? { marginRight: ctx.block.marginRight } : {}),
          anchors: [],
        });
        continue;
      }

      // Table cells: each row becomes one line, cells separated by an em space; block
      // elements inside a cell (Gutenberg wraps cell text in <div>) are treated as inline.
      const isCell = (tag === 'td' || tag === 'th') && !ctx.linear;
      if (isCell && cur && curLen > 0) {
        appendRun(cur, { text: ' ', style: ctx.run });
        lastWasSpace = true;
      }
      const blockLike = BLOCK_TAGS.has(tag) || (ctx.linear && (tag === 'td' || tag === 'th')) || (css?.display !== undefined && ['block', 'list-item', 'table', 'flex'].includes(css.display));
      // inside a cell everything is inline; a paragraph or row inside it starts a new line
      if (ctx.inCell && !isCell && blockLike && cur && curLen > 0 && !/\n$/.test(cur.runs[cur.runs.length - 1]?.text ?? '')) {
        appendRun(cur, { text: '\n', style: ctx.run });
        lastWasSpace = true;
      }
      const isBlock = !isCell && !ctx.inCell && blockLike;
      const id = el.getAttribute('id') || el.getAttribute('name');

      // ---- child context -------------------------------------------------
      let run = mergeRun(ctx.run, inlineDefaults(tag));
      if (css) run = mergeRun(run, css.run);
      const next: Ctx = { ...ctx, run };
      if (floated) next.float = floated;
      if (box === 'captioned') next.floatCaption = true;
      if (isCell) next.inCell = true;
      if (tag === 'table' && !ctx.inCell) next.linear = true; // a layout table (data tables go to walkTable)
      if (tag === 'sup') next.sup = true;
      if (tag === 'a') {
        const linkHref = el.getAttribute('href');
        if (linkHref) {
          next.href = isAbsoluteUrl(linkHref) ? linkHref : resolveFrom(href, linkHref);
          next.noteref = isNoteRef(el, type, linkHref, !!ctx.sup) || undefined;
        } else next.run = { ...next.run, link: false };
      }

      if (tag === 'ruby' && !ctx.inCell) {
        // the readings attach to this block (the base can't start a new one)
        const block = ensureBlock(next);
        next.ruby = { block, start: curLen };
      }
      if (!isBlock) {
        if (id) {
          if (cur) {
            cur.anchors.push({ id, index: curLen });
            registerAnchor(id, cur.index, curLen);
          } else pendingAnchors.push(id);
        }
        // a floated letter or two at the start of a paragraph is a drop cap
        const capText = css?.float === 'left' && !ctx.inCell && (!cur || curLen === 0) ? (el.textContent ?? '').trim() : '';
        if (capText && [...capText].length <= 3) {
          if (next.firstLetter) next.firstLetter = undefined;
          walk(el, next);
          if (cur && curLen > 0) cur.dropCap = curLen;
          if (ctx.firstLetter) ctx.firstLetter.pending = false;
          continue;
        }
        walk(el, next);
        continue;
      }

      // ---- block element ------------------------------------------------
      flush();
      const defaults = blockDefaults(tag);
      const blockStyle: BlockStyle = {
        ...ctx.block,
        // margins/indent are not inherited. Paragraphs get spacing above and below
        // (collapsed like CSS), so a <p> after a <div>/heading is still set apart.
        marginTop: tag === 'p' ? paragraphSpacing : 0,
        marginBottom: tag === 'p' ? paragraphSpacing : 0,
        indent: 0,
        pageBreakBefore: false,
        pageBreakAfter: false,
      };
      if (defaults) {
        if (defaults.align) blockStyle.align = defaults.align;
        if (defaults.marginTop !== undefined) blockStyle.marginTop = defaults.marginTop;
        if (defaults.marginBottom !== undefined) blockStyle.marginBottom = defaults.marginBottom;
        if (defaults.marginLeft) blockStyle.marginLeft = ctx.block.marginLeft + defaults.marginLeft;
        if (defaults.preformatted) blockStyle.preformatted = true;
      }
      const alignAttr = el.getAttribute('align')?.toLowerCase();
      if (alignAttr && ['left', 'right', 'center', 'justify'].includes(alignAttr)) blockStyle.align = alignAttr as BlockStyle['align'];
      const preCss = { marginTop: blockStyle.marginTop, marginBottom: blockStyle.marginBottom, marginLeft: blockStyle.marginLeft };
      if (css) {
        const b = css.block;
        if (b.align) blockStyle.align = b.align;
        if (b.indent !== undefined) blockStyle.indent = b.indent;
        if (b.marginTop !== undefined) blockStyle.marginTop = b.marginTop;
        if (b.marginBottom !== undefined) blockStyle.marginBottom = b.marginBottom;
        if (b.marginLeft !== undefined) blockStyle.marginLeft = ctx.block.marginLeft + b.marginLeft;
        // (a floated box is placed at its edge of the column)
        const right = floated ? 0 : (css.margins?.right ?? 0) + (css.padding?.right ?? 0);
        if (right) blockStyle.pictureRight = Math.max(0, (ctx.block.pictureRight ?? 0) + right);
        if (b.lineHeight !== undefined) blockStyle.lineHeight = b.lineHeight;
        if (b.keepAll !== undefined) blockStyle.keepAll = b.keepAll;
        if (b.pageBreakBefore) blockStyle.pageBreakBefore = true;
        if (b.pageBreakAfter) blockStyle.pageBreakAfter = true;
      }
      // a border or background: a box around the blocks inside, which are inset by its
      // border and padding (padding is then inside the box, not margin)
      const decoration = css && !floated ? boxDecoration(css) : null;
      let open: OpenBox | null = null;
      if (decoration) {
        const m = css!.margins ?? {};
        const pad = css!.padding ?? {};
        const width = (side: 'top' | 'right' | 'bottom' | 'left') => decoration.border[side]?.width ?? 0;
        const edge = m.left !== undefined ? ctx.block.marginLeft + m.left : preCss.marginLeft;
        const right = (ctx.block.marginRight ?? 0) + (m.right ?? 0);
        open = {
          id: boxes.length,
          marginTop: m.top ?? preCss.marginTop,
          marginBottom: m.bottom ?? preCss.marginBottom,
          top: width('top') + (pad.top ?? 0),
          bottom: width('bottom') + (pad.bottom ?? 0),
        };
        boxes.push({ left: edge, right, ...decoration, first: -1, last: -1, insetTop: 0, insetBottom: 0 });
        blockStyle.marginLeft = edge + width('left') + (pad.left ?? 0);
        blockStyle.marginRight = right + width('right') + (pad.right ?? 0);
        blockStyle.pictureRight = ctx.block.pictureRight; // (the box's own are in `marginRight`)
        // the box's own margins are outside it (text right inside it has none)
        blockStyle.marginTop = 0;
        blockStyle.marginBottom = 0;
      }
      if (tag === 'figcaption' && blockStyle.pictureRight) {
        blockStyle.marginRight = (blockStyle.marginRight ?? 0) + blockStyle.pictureRight;
        blockStyle.pictureRight = undefined;
      }
      if (blockStyle.pageBreakBefore && blocks.length) pendingBreak = true;
      if (css?.block.clear) pendingClear = css.block.clear;
      if (id) pendingAnchors.push(id);
      // `::first-letter { float: left }`: a drop cap
      const letterDecls = styles && !ctx.inCell ? styles.firstLetterFor(el) : '';
      if (letterDecls) {
        const letter = parseInlineStyle(readerDeclarations(letterDecls, tag, options.embeddedFonts), next.run.fontScale);
        if (letter.float === 'left') next.firstLetter = { style: letter.run, pending: true };
      }

      next.block = blockStyle;
      next.tag = ['div', 'section', 'article', 'aside', 'header', 'footer', 'main', 'body', 'html', 'td', 'th', 'tr', 'table', 'tbody', 'thead', 'tfoot', 'center', 'hgroup'].includes(tag)
        ? ctx.tag === 'li' && tag === 'div'
          ? 'li'
          : tag === 'body' || tag === 'html'
            ? 'p'
            : ctx.tag
        : tag;
      if (tag === 'ul' || tag === 'ol') {
        const start = parseInt(el.getAttribute('start') || '1', 10);
        next.list = { ordered: tag === 'ol', counter: (isNaN(start) ? 1 : start) - 1 };
        next.tag = ctx.tag;
      }
      if (tag === 'li' && next.list) {
        // each li gets its own counter value
        const parentList = ctx.list!;
        parentList.counter += 1;
        next.list = { ...parentList };
      }

      if (open) {
        // the margin above the box collapses with the one before it; inside, margins start anew
        open.marginTop = Math.max(pendingMarginTop, open.marginTop);
        pendingMarginTop = 0;
        openBoxes.push(open);
      } else pendingMarginTop = Math.max(pendingMarginTop, blockStyle.marginTop);
      const before = blocks.length;
      walk(el, next);
      flush();
      if (open) closeBox(open);
      else if (blocks.length > before) {
        const last = blocks[blocks.length - 1];
        last.marginBottom = Math.max(last.marginBottom, blockStyle.marginBottom);
      } else {
        pendingMarginTop = Math.max(pendingMarginTop, blockStyle.marginBottom);
      }
      if (blockStyle.pageBreakAfter) pendingBreak = true;
    }
  };

  const addInlineSvg = (svg: Element, ctx: Ctx) => {
    if (ctx.inCell) {
      const label = svg.getAttribute('aria-label') || svg.getElementsByTagName('title')[0]?.textContent?.trim();
      if (label) appendRun(ensureBlock(ctx), { text: label, style: ctx.run });
      return;
    }
    flush();
    const title = svg.getElementsByTagName('title')[0]?.textContent?.trim() ?? '';
    const img: ImageBlock = {
      kind: 'image',
      index: blocks.length,
      src: href,
      alt: svg.getAttribute('aria-label') || title,
      node: svg,
      steps: paths.path(svg),
      marginTop: Math.max(ctx.block.marginTop, 0.4),
      marginBottom: 0.4,
      marginLeft: ctx.block.marginLeft,
      ...pictureRight(ctx),
      anchors: [],
      fullPage: false,
      svg: new XMLSerializer().serializeToString(svg),
    };
    if (ctx.float) img.float = ctx.float;
    const dark = styles?.darkPictureFor(svg);
    if (dark) img.dark = dark;
    const id = svg.getAttribute('id');
    if (id) pendingAnchors.push(id);
    pushBlock(img);
  };

  let tables = 0;
  /**
   * A table used for page layout rather than data: read in order as ordinary blocks, as
   * reading systems do. It nests tables, holds prose, sets pictures beside text in one or
   * two columns (Gutenberg's plates with their captions), has a single cell, or says so.
   */
  const isLayoutTable = (table: Element): boolean => {
    if (/^(presentation|none)$/i.test(table.getAttribute('role') ?? '')) return true;
    let cells = 0;
    let maxCols = 0;
    let picture = false;
    const stack: Element[] = elementChildren(table);
    while (stack.length) {
      const el = stack.pop()!;
      const t = localName(el);
      if (t === 'table') return true;
      if (t === 'img' || t === 'svg' || t === 'image' || t === 'video') picture = true;
      else if (t === 'tr') maxCols = Math.max(maxCols, elementChildren(el).filter((c) => /^t[dh]$/.test(localName(c))).length);
      else if (t === 'td' || t === 'th') {
        cells++;
        if ((el.textContent ?? '').replace(/\s+/g, ' ').length > LAYOUT_CELL_CHARS) return true;
      }
      if (t !== 'svg') stack.push(...elementChildren(el));
    }
    return cells <= 1 || (picture && maxCols <= 2);
  };
  /**
   * A table: its caption as a centred paragraph, then one text block per cell, in row
   * order, each knowing its row and column (the typesetter lays them out as a grid).
   */
  const walkTable = (table: Element, ctx: Ctx, tableCss: InlineCss | null) => {
    flush();
    const id = tables++;
    const borderAttr = table.getAttribute('border');
    const border = (borderAttr !== null && borderAttr !== '0') || /^(all|rows|cols|groups)$/i.test(table.getAttribute('rules') ?? '');
    const widthAttr = table.getAttribute('width')?.trim();
    const width =
      tableCss?.width ??
      (widthAttr && parseFloat(widthAttr) > 0 ? (widthAttr.endsWith('%') ? { pct: Math.min(100, parseFloat(widthAttr)) } : { em: parseFloat(widthAttr) / 16 }) : undefined);
    const center = !!tableCss?.centered || /^center$/i.test(table.getAttribute('align') ?? '');
    const box = { ...(width ? { width } : {}), ...(center ? { center } : {}) };
    const tableId = table.getAttribute('id');
    if (tableId) pendingAnchors.push(tableId);
    pendingMarginTop = Math.max(pendingMarginTop, tableCss?.block.marginTop ?? 0.8);
    if (tableCss?.block.pageBreakBefore && blocks.length) pendingBreak = true;

    // rows in display order: thead, body rows, tfoot
    const head: Element[] = [];
    const body: Element[] = [];
    const foot: Element[] = [];
    let caption: Element | undefined;
    for (const child of elementChildren(table)) {
      const t = localName(child);
      if (t === 'caption') caption = child;
      else if (t === 'tr') body.push(child);
      else if (t === 'thead' || t === 'tbody' || t === 'tfoot') {
        const rows = elementChildren(child).filter((r) => localName(r) === 'tr');
        (t === 'thead' ? head : t === 'tfoot' ? foot : body).push(...rows);
      }
    }
    const cells: TextBlock[] = [];
    if (caption) {
      // as wide as the table, above it: a borderless row spanning every column
      const captionCtx: Ctx = {
        ...ctx,
        tag: 'p',
        inCell: true,
        linear: false,
        href: undefined,
        block: { ...ctx.block, align: 'center', indent: 0, marginTop: 0, marginBottom: 0, pageBreakBefore: false, pageBreakAfter: false },
      };
      const block = ensureBlock(captionCtx);
      block.cell = { table: id, row: -1, col: 0, colspan: 1, cols: 0, header: false, repeat: false, border: false, caption: true, ...box };
      walk(caption, captionCtx);
      flush();
      cells.push(block);
    }
    const busy: number[] = []; // rows each column stays taken by a rowspan above
    const rows = [...head.map((el) => ({ el, head: true })), ...body.map((el) => ({ el, head: false })), ...foot.map((el) => ({ el, head: false }))];
    rows.forEach(({ el: tr, head: inHead }, row) => {
      const tds = elementChildren(tr).filter((c) => localName(c) === 'td' || localName(c) === 'th');
      const allTh = tds.length > 0 && tds.every((c) => localName(c) === 'th');
      const header = inHead || (row === 0 && !head.length && allTh);
      let col = 0;
      // a column taken by a rowspan above gets an empty cell, so the grid stays whole
      const fillSpanned = (upTo: number) => {
        for (; col < upTo && (busy[col] ?? 0) > 0; col++) {
          const filler = ensureBlock({ ...ctx, tag: 'p', inCell: true, block: { ...ctx.block, indent: 0, marginTop: 0, marginBottom: 0, pageBreakBefore: false, pageBreakAfter: false } });
          filler.cell = { table: id, row, col, colspan: 1, cols: 0, header, repeat: header, border, ...box };
          flush();
          cells.push(filler);
        }
      };
      for (const td of tds) {
        fillSpanned(Infinity);
        const span = (attr: string) => Math.min(50, Math.max(1, parseInt(td.getAttribute(attr) ?? '1', 10) || 1));
        const colspan = span('colspan');
        const rowspan = span('rowspan');
        const tag = localName(td);
        const css = styleOf(td, tag, ctx.run.fontScale);
        if (css?.display === 'none') continue;
        let run = mergeRun(ctx.run, inlineDefaults(header ? 'th' : tag));
        if (css) run = mergeRun(run, css.run);
        const alignAttr = (td.getAttribute('align') ?? tr.getAttribute('align'))?.toLowerCase();
        const align: BlockStyle['align'] =
          css?.block.align ?? (alignAttr && ['left', 'right', 'center', 'justify'].includes(alignAttr) ? (alignAttr as BlockStyle['align']) : header ? 'center' : 'left');
        const cellCtx: Ctx = {
          ...ctx,
          linear: false,
          run,
          tag: 'p',
          inCell: true,
          href: undefined,
          block: { ...ctx.block, align, indent: 0, marginTop: 0, marginBottom: 0, marginLeft: ctx.block.marginLeft, pageBreakBefore: false, pageBreakAfter: false },
        };
        const block = ensureBlock(cellCtx);
        block.cell = { table: id, row, col, colspan, cols: 0, header, repeat: header, border, ...box };
        const cellId = td.getAttribute('id');
        if (cellId) {
          block.anchors.push({ id: cellId, index: 0 });
          registerAnchor(cellId, block.index, 0);
        }
        walk(td, cellCtx);
        flush();
        cells.push(block);
        for (let c = col; c < col + colspan; c++) busy[c] = Math.max(busy[c] ?? 0, rowspan);
        col += colspan;
      }
      fillSpanned(busy.length); // spanned columns after the row's last cell
      for (let c = 0; c < busy.length; c++) if (busy[c] > 0) busy[c]--;
    });
    const cols = cells.reduce((n, c) => Math.max(n, c.cell!.col + c.cell!.colspan), 0);
    const lastRow = cells.length ? cells[cells.length - 1].cell!.row : -1;
    for (const c of cells) {
      c.cell!.cols = cols;
      if (c.cell!.caption) c.cell!.colspan = Math.max(1, cols);
      if (c.cell!.row === lastRow) c.marginBottom = Math.max(c.marginBottom, tableCss?.block.marginBottom ?? 0.8);
    }
    if (tableCss?.block.pageBreakAfter) pendingBreak = true;
  };

  const walkSvg = (svg: Element, ctx: Ctx) => {
    const stack: Element[] = [svg];
    while (stack.length) {
      const el = stack.pop()!;
      for (let i = el.childNodes.length - 1; i >= 0; i--) {
        const c = el.childNodes[i];
        if (c.nodeType !== ELEMENT_NODE) continue;
        const ce = c as Element;
        if (localName(ce) === 'image') {
          const src = svgImageHref(ce);
          if (src) addImage(ce, src, ctx);
        } else stack.push(ce);
      }
    }
  };

  let vertical = false;
  const body = bodyOf(doc);
  if (body) {
    const rootCtx: Ctx = { run: DEFAULT_RUN_STYLE, block: baseBlock, tag: 'p' };
    // html and body styles are inherited by everything (alignment, font size, style…)
    const html = body.parentNode && (body.parentNode as Node).nodeType === ELEMENT_NODE ? (body.parentNode as Element) : null;
    for (const el of [html, body]) {
      if (!el) continue;
      const css = styleOf(el, localName(el), rootCtx.run.fontScale);
      if (!css) continue;
      if (css.writingMode) vertical = css.writingMode === 'vertical-rl';
      rootCtx.run = mergeRun(rootCtx.run, css.run);
      if (css.block.align) rootCtx.block = { ...rootCtx.block, align: css.block.align };
    }
    walk(body, rootCtx);
    flush();
  }

  // Anchors after the last visible content (e.g. `<p><a id="Page_1"/></p>` at the end of
  // a file) point at the end of the chapter.
  if (pendingAnchors.length) {
    const last = blocks[blocks.length - 1];
    const index = last?.kind === 'text' ? blockText(last).length : 0;
    for (const id of pendingAnchors) {
      if (last) last.anchors.push({ id, index });
      registerAnchor(id, last ? last.index : 0, index);
    }
    pendingAnchors = [];
  }

  // A chapter that is only an image (cover / plate pages) renders it full page, without
  // the box it may sit in (Gutenberg covers are in a grey box): the picture is the page.
  if (blocks.length === 1 && blocks[0].kind === 'image') {
    const [only] = blocks;
    only.fullPage = true;
    if (boxes.length) {
      boxes.length = 0;
      delete only.boxes;
      delete only.insetTop;
      delete only.insetBottom;
      delete only.marginRight;
    }
  }

  const content: ChapterContent = { href, blocks, anchors };
  if (boxes.length) content.boxes = boxes;
  if (vertical) content.vertical = true;
  return content;
}

/** A box being filled (margins and insets in em). */
interface OpenBox {
  id: number;
  /** The box's top margin (collapsed with the space before it once it opens). */
  marginTop: number;
  marginBottom: number;
  /** Border and padding above and below the content. */
  top: number;
  bottom: number;
}

const DRAWN_BORDERS: Record<string, BoxBorderStyle | undefined> = {
  solid: 'solid',
  dashed: 'dashed',
  dotted: 'dotted',
  double: 'double',
  groove: 'solid',
  ridge: 'solid',
  inset: 'solid',
  outset: 'solid',
};

/** The visible border sides and background of an element, or null when it has neither. */
function boxDecoration(css: InlineCss): Pick<Box, 'border' | 'background' | 'radius'> | null {
  const border: Box['border'] = {};
  let any = false;
  for (const side of ['top', 'right', 'bottom', 'left'] as const) {
    const d = css.border?.[side];
    const style = d?.style ? DRAWN_BORDERS[d.style] : undefined;
    const width = d?.width ?? 3 / 16; // CSS initial width: medium
    if (!style || width <= 0) continue;
    border[side] = { width, style, ...(d?.color ? { color: d.color } : {}) };
    any = true;
  }
  const background = css.background ?? undefined;
  if (!any && !background) return null;
  return { border, ...(background ? { background } : {}), ...(css.radius ? { radius: css.radius } : {}) };
}

/** An SVG `<image>`'s picture (`xlink:href`, or SVG 2 `href`). */
function svgImageHref(el: Element): string | null {
  return el.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || el.getAttribute('xlink:href') || el.getAttribute('href');
}

/** `<aside>` holding a footnote (EPUB 3 `epub:type` or DPUB-ARIA role). */
function isFootnoteAside(el: Element, type: string): boolean {
  return /\b(footnote|endnote|rearnote|note)\b/.test(type) || /\bdoc-(footnote|endnote)\b/.test(el.getAttribute('role') ?? '');
}

const NOTE_LABEL = /^[[(]?(\d{1,3}|[*†‡§¶#]{1,3}|[a-z])[\])]?$/i;

/**
 * Whether a link is a note reference: marked as one (`epub:type="noteref"`,
 * `role="doc-noteref"`), or — for books without semantics — an internal link whose text
 * is a short marker ("1", "[2]", "*", "†") that is superscript, has a note-ish class, or
 * points at a note-ish id ("#fn3", "#note12").
 */
function isNoteRef(el: Element, type: string, rawHref: string, inSup: boolean): boolean {
  if (/\bnoteref\b/.test(type) || /\bdoc-noteref\b/.test(el.getAttribute('role') ?? '')) return true;
  if (isAbsoluteUrl(rawHref)) return false;
  const hash = rawHref.indexOf('#');
  if (hash === -1) return false;
  const label = (el.textContent ?? '').trim();
  if (!NOTE_LABEL.test(label)) return false;
  const sup = inSup || Array.from(el.childNodes).some((c) => c.nodeType === ELEMENT_NODE && localName(c as Element) === 'sup');
  return sup || /(^|[\s_-])(fn|note|footnote|endnote|noteref)/i.test(el.getAttribute('class') ?? '') || /^(fn|note|footnote|endnote|n)[\W_]?\d/i.test(rawHref.slice(hash + 1));
}

/** Concatenated plain text of a text block. */
export function blockText(block: TextBlock): string {
  return block.runs.map((r) => r.text).join('');
}

/**
 * Map a character index inside a text block to a DOM position (for CFIs).
 * Falls back to the nearest run that has a source node.
 */
export function domPositionAt(block: Block, charIndex: number): { node: Node; offset?: number } | undefined {
  if (block.kind !== 'text') return block.kind === 'image' && block.node ? { node: block.node } : undefined;
  let pos = 0;
  let fallback: { node: Node; offset?: number } | undefined;
  for (const run of block.runs) {
    const end = pos + run.text.length;
    if (run.node && run.offsets) {
      if (charIndex < end) {
        const local = Math.max(0, charIndex - pos);
        return { node: run.node, offset: run.offsets[local] ?? 0 };
      }
      fallback = { node: run.node, offset: run.offsets[run.offsets.length - 1] ?? 0 };
    }
    pos = end;
  }
  return fallback ?? firstNode(block);
}

function firstNode(block: TextBlock): { node: Node; offset?: number } | undefined {
  const r = block.runs.find((x) => x.node);
  return r?.node ? { node: r.node, offset: r.offsets?.[0] ?? 0 } : undefined;
}

/** Like `domPositionAt`, as CFI steps (works without the DOM). */
export function stepPositionAt(block: Block, charIndex: number): { steps: CfiStep[]; offset?: number } | undefined {
  if (block.kind !== 'text') return block.kind === 'image' && block.steps ? { steps: block.steps } : undefined;
  let pos = 0;
  let fallback: { steps: CfiStep[]; offset?: number } | undefined;
  for (const run of block.runs) {
    const end = pos + run.text.length;
    if (run.steps && run.offsets) {
      if (charIndex < end) {
        const local = Math.max(0, charIndex - pos);
        return { steps: run.steps, offset: run.offsets[local] ?? 0 };
      }
      fallback = { steps: run.steps, offset: run.offsets[run.offsets.length - 1] ?? 0 };
    }
    pos = end;
  }
  if (fallback) return fallback;
  const r = block.runs.find((x) => x.steps);
  return r?.steps ? { steps: r.steps, offset: r.offsets?.[0] ?? 0 } : undefined;
}

/** CFI of a character in a block (from precomputed steps when available). */
export function cfiAt(block: Block, charIndex: number, cfiBase: string): string | undefined {
  const sp = stepPositionAt(block, charIndex);
  if (sp) return EpubCFI.fromSteps(sp.steps, cfiBase, sp.offset ?? null).toString();
  const pos = domPositionAt(block, charIndex);
  if (!pos) return undefined;
  return EpubCFI.fromNode(pos.node, cfiBase, pos.offset ?? null).toString();
}

/**
 * Like `locateDomPosition`, from a CFI's steps and offset instead of a resolved DOM node
 * (exact path = same node; path prefix = inside that element; `[id]` fallback).
 */
export function locateStepPosition(content: ChapterContent, steps: CfiStep[], offset = 0): { block: number; index: number } | undefined {
  const isEl = steps.length > 0 && steps[steps.length - 1].type === 'element';
  const exact = (s?: CfiStep[]) => !!s && s.length === steps.length && sameSteps(s, steps);
  const inside = (s?: CfiStep[]) => !!s && isEl && s.length > steps.length && sameSteps(s, steps, steps.length);
  for (const block of content.blocks) {
    if (block.kind === 'image') {
      if (exact(block.steps) || inside(block.steps)) return { block: block.index, index: 0 };
      continue;
    }
    if (block.kind !== 'text') continue;
    let pos = 0;
    for (const run of block.runs) {
      if (exact(run.steps) || inside(run.steps)) {
        if (exact(run.steps) && run.offsets) {
          const idx = run.offsets.findIndex((o) => o >= offset);
          if (idx !== -1) return { block: block.index, index: pos + idx };
          pos += run.text.length;
          continue;
        }
        return { block: block.index, index: pos };
      }
      pos += run.text.length;
    }
  }
  if (isEl) {
    const id = steps[steps.length - 1].id;
    if (id && content.anchors.has(id)) return content.anchors.get(id);
  }
  for (let b = content.blocks.length - 1; b >= 0; b--) {
    const block = content.blocks[b];
    if (block.kind !== 'text') continue;
    let pos = 0;
    let hit: number | undefined;
    for (const run of block.runs) {
      if (exact(run.steps)) hit = pos + run.text.length - 1;
      pos += run.text.length;
    }
    if (hit !== undefined) return { block: b, index: Math.max(0, hit) };
  }
  return undefined;
}

export function locateDomPosition(
  content: ChapterContent,
  node: Node,
  offset = 0,
): { block: number; index: number } | undefined {
  const isEl = node.nodeType === ELEMENT_NODE;
  for (const block of content.blocks) {
    if (block.kind === 'image') {
      if (block.node && (block.node === node || (isEl && contains(node, block.node)))) return { block: block.index, index: 0 };
      continue;
    }
    if (block.kind !== 'text') continue;
    let pos = 0;
    for (const run of block.runs) {
      if (run.node && (run.node === node || (isEl && contains(node, run.node)))) {
        if (run.node === node && run.offsets) {
          // first char whose source offset >= offset
          const idx = run.offsets.findIndex((o) => o >= offset);
          if (idx !== -1) return { block: block.index, index: pos + idx };
          // offset is past this run – a later run may hold the rest of the node
          pos += run.text.length;
          continue;
        }
        return { block: block.index, index: pos };
      }
      pos += run.text.length;
    }
  }
  // Node may have produced no visible text (e.g. empty anchor): search by id
  if (isEl) {
    const id = (node as Element).getAttribute('id');
    if (id && content.anchors.has(id)) return content.anchors.get(id);
  }
  // A text node whose offset ran past all runs: return the end of its last run
  for (let b = content.blocks.length - 1; b >= 0; b--) {
    const block = content.blocks[b];
    if (block.kind !== 'text') continue;
    let pos = 0;
    let hit: number | undefined;
    for (const run of block.runs) {
      if (run.node === node) hit = pos + run.text.length - 1;
      pos += run.text.length;
    }
    if (hit !== undefined) return { block: b, index: Math.max(0, hit) };
  }
  return undefined;
}

function contains(ancestor: Node, node: Node): boolean {
  let n: Node | null = node;
  while (n) {
    if (n === ancestor) return true;
    n = n.parentNode;
  }
  return false;
}


/** SVG elements that draw something themselves (an <svg> with only <image>s is a picture frame). */
const SVG_DRAWING = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'use']);

function svgHasDrawing(svg: Element): boolean {
  const stack: Element[] = [svg];
  while (stack.length) {
    const el = stack.pop()!;
    for (let i = 0; i < el.childNodes.length; i++) {
      const c = el.childNodes[i];
      if (c.nodeType !== ELEMENT_NODE) continue;
      const ce = c as Element;
      if (SVG_DRAWING.has(localName(ce))) return true;
      stack.push(ce);
    }
  }
  return false;
}
