/**
 * Converts a chapter's XHTML DOM into a flat list of layout blocks for the Skia
 * typesetter. Each text run remembers which DOM text node (and offsets) it came from
 * so page positions can be turned into CFIs and back.
 */
import { XMLSerializer } from '@xmldom/xmldom';

import { PathMemo, sameSteps } from './cfiPath';
import { readerDeclarations, type StyleResolver } from './css';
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
  NS,
  bodyOf,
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
}

export interface RuleBlock extends BlockBase {
  kind: 'rule';
}

export type Block = TextBlock | ImageBlock | RuleBlock;

export interface ChapterContent {
  href: string;
  blocks: Block[];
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
    for (const id of pendingAnchors) {
      b.anchors.push({ id, index: 0 });
      registerAnchor(id, b.index, 0);
    }
    pendingAnchors = [];
    blocks.push(b);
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
      anchors: [],
      headingLevel: level,
      keepWithNext: level !== undefined,
    };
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
    if (!cur.runs.length || cur.runs.every((r) => !r.text.replace(/[\s\u00a0]/g, ''))) {
      // empty block (e.g. <p>&nbsp;</p>): keep its vertical space, drop it
      blocks.pop();
      pendingMarginTop = Math.max(pendingMarginTop, cur.marginTop + 0.8);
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
    appendRun(block, { text, style: ctx.run, href: ctx.href, noteref: ctx.noteref, node, steps: paths.path(node), offsets });
  };

  const addImage = (el: Element, src: string, ctx: Ctx) => {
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
      anchors: [],
      fullPage: false,
    };
    const id = el.getAttribute('id');
    if (id) pendingAnchors.push(id);
    pushBlock(img);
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
      if (el.hasAttribute('hidden')) continue;
      const type = epubType(el);
      if (/\bpagebreak\b/.test(type) && !el.textContent?.trim()) continue;
      if (options.hideFootnotes && tag === 'aside' && isFootnoteAside(el, type)) continue;

      const css = styleOf(el, tag, ctx.run.fontScale);
      if (css?.display === 'none') continue;

      // ---- images ------------------------------------------------------
      if (tag === 'img') {
        const src = el.getAttribute('src');
        if (src) addImage(el, src, ctx);
        continue;
      }
      if (tag === 'image') {
        // SVG <image xlink:href="..."> (common for cover pages)
        const src = el.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || el.getAttribute('xlink:href') || el.getAttribute('href');
        if (src) addImage(el, src, ctx);
        continue;
      }
      if (tag === 'svg') {
        // a drawing (paths, shapes, text) becomes an SVG image; a wrapper around <image>
        // elements (cover pages) shows those images
        if (svgHasDrawing(el)) addInlineSvg(el, ctx);
        else walkSvg(el, ctx);
        continue;
      }
      if (tag === 'br') {
        const block = ensureBlock(ctx);
        appendRun(block, { text: '\n', style: ctx.run });
        lastWasSpace = true;
        continue;
      }
      if (tag === 'hr') {
        flush();
        pushBlock({ kind: 'rule', index: blocks.length, marginTop: 0.8, marginBottom: 0.8, marginLeft: 0, anchors: [] });
        continue;
      }

      // Table cells: each row becomes one line, cells separated by an em space; block
      // elements inside a cell (Gutenberg wraps cell text in <div>) are treated as inline.
      const isCell = tag === 'td' || tag === 'th';
      if (isCell && cur && curLen > 0) {
        appendRun(cur, { text: ' ', style: ctx.run });
        lastWasSpace = true;
      }
      const isBlock =
        !isCell &&
        (!ctx.inCell || tag === 'table') &&
        (BLOCK_TAGS.has(tag) || (css?.display !== undefined && ['block', 'list-item', 'table', 'flex'].includes(css.display)));
      const id = el.getAttribute('id') || el.getAttribute('name');

      // ---- child context -------------------------------------------------
      let run = mergeRun(ctx.run, inlineDefaults(tag));
      if (css) run = mergeRun(run, css.run);
      const next: Ctx = { ...ctx, run };
      if (isCell) next.inCell = true;
      if (tag === 'table') next.inCell = false;
      if (tag === 'sup') next.sup = true;
      if (tag === 'a') {
        const linkHref = el.getAttribute('href');
        if (linkHref) {
          next.href = isAbsoluteUrl(linkHref) ? linkHref : resolveFrom(href, linkHref);
          next.noteref = isNoteRef(el, type, linkHref, !!ctx.sup) || undefined;
        } else next.run = { ...next.run, link: false };
      }

      if (!isBlock) {
        if (id) {
          if (cur) {
            cur.anchors.push({ id, index: curLen });
            registerAnchor(id, cur.index, curLen);
          } else pendingAnchors.push(id);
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
      if (css) {
        const b = css.block;
        if (b.align) blockStyle.align = b.align;
        if (b.indent !== undefined) blockStyle.indent = b.indent;
        if (b.marginTop !== undefined) blockStyle.marginTop = b.marginTop;
        if (b.marginBottom !== undefined) blockStyle.marginBottom = b.marginBottom;
        if (b.marginLeft !== undefined) blockStyle.marginLeft = ctx.block.marginLeft + b.marginLeft;
        if (b.lineHeight !== undefined) blockStyle.lineHeight = b.lineHeight;
        if (b.pageBreakBefore) blockStyle.pageBreakBefore = true;
        if (b.pageBreakAfter) blockStyle.pageBreakAfter = true;
      }
      if (blockStyle.pageBreakBefore && blocks.length) pendingBreak = true;
      if (id) pendingAnchors.push(id);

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

      pendingMarginTop = Math.max(pendingMarginTop, blockStyle.marginTop);
      const before = blocks.length;
      walk(el, next);
      flush();
      if (blocks.length > before) {
        const last = blocks[blocks.length - 1];
        last.marginBottom = Math.max(last.marginBottom, blockStyle.marginBottom);
      } else {
        pendingMarginTop = Math.max(pendingMarginTop, blockStyle.marginBottom);
      }
      if (blockStyle.pageBreakAfter) pendingBreak = true;
    }
  };

  const addInlineSvg = (svg: Element, ctx: Ctx) => {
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
      anchors: [],
      fullPage: false,
      svg: new XMLSerializer().serializeToString(svg),
    };
    const id = svg.getAttribute('id');
    if (id) pendingAnchors.push(id);
    pushBlock(img);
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
          const src = ce.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || ce.getAttribute('xlink:href') || ce.getAttribute('href');
          if (src) addImage(ce, src, ctx);
        } else stack.push(ce);
      }
    }
  };

  const body = bodyOf(doc);
  if (body) {
    const rootCtx: Ctx = { run: DEFAULT_RUN_STYLE, block: baseBlock, tag: 'p' };
    // html and body styles are inherited by everything (alignment, font size, style…)
    const html = body.parentNode && (body.parentNode as Node).nodeType === ELEMENT_NODE ? (body.parentNode as Element) : null;
    for (const el of [html, body]) {
      if (!el) continue;
      const css = styleOf(el, localName(el), rootCtx.run.fontScale);
      if (!css) continue;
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

  // A chapter that is only an image (cover / plate pages) renders it full page.
  if (blocks.length === 1 && blocks[0].kind === 'image') blocks[0].fullPage = true;

  return { href, blocks, anchors };
}

/** Concatenated plain text of a text block. */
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

export { NS };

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
