/**
 * A small CSS engine for EPUB stylesheets: parses rules and matches selectors against
 * the chapter DOM, producing for each element the declarations that apply to it in
 * cascade order (specificity, then source order). The declarations are then read by
 * `parseInlineStyle`, exactly like a `style=""` attribute.
 *
 * Supported selectors: type, `*`, `.class`, `#id`, `[attr]`, `[attr=v]`, `[attr~=v]`,
 * `[attr|=v]`, `[attr^=v]`, `[attr$=v]`, `[attr*=v]`, compounds, the descendant, child
 * (`>`), adjacent (`+`) and sibling (`~`) combinators, `:first-child`, `:last-child`,
 * `:link`/`:visited`/`:any-link` (as `a[href]`), `:root`, and `::first-letter` (matched apart, for drop
 * caps: `firstLetterFor`). A rule with anything else (other pseudo-elements,
 * `:hover`, `:not(...)`, …) is skipped: only that rule, not the stylesheet.
 *
 * At-rules: `@media` blocks apply when the query mentions `screen`/`all`, is a bare feature
 * query (`(min-width: …)`) or is empty (not `print` or `speech`, not negated); `@font-face` rules are collected (`StyleSheet.fontFaces`);
 * `@import`, `@page`, `@namespace`, … are ignored.
 *
 * Rules for a dark page (`@media (prefers-color-scheme: dark)`) are kept apart: the page's
 * colours are the reader's, so they only say how a picture is shown there (`darkPictureFor`).
 */
import { ELEMENT_NODE, localName, type Element, type Node } from '../core/utils/xml';

type AttrOp = '' | '=' | '~=' | '|=' | '^=' | '$=' | '*=';

interface Compound {
  tag?: string;
  id?: string;
  classes: string[];
  attrs: { name: string; op: AttrOp; value: string }[];
  firstChild?: boolean;
  lastChild?: boolean;
  root?: boolean;
}

type Combinator = ' ' | '>' | '+' | '~';

/** A selector as compounds from right (subject) to left, with the combinator to the next. */
interface Selector {
  parts: { compound: Compound; combinator?: Combinator }[];
  specificity: number;
  /** `::first-letter`: the rule styles the subject's first letter (drop caps). */
  firstLetter?: boolean;
}

export interface CssRule {
  selector: Selector;
  /** Raw declarations, `prop: value; …`. */
  declarations: string;
  /** Only for a dark page: from `@media (prefers-color-scheme: dark)`. */
  dark?: boolean;
}

/**
 * What the book asks for a picture on a dark page: a black drawing without a background is
 * inverted, or stands on a sheet of the text's colour when inverting would spoil it (an engraving).
 */
export type DarkPicture = 'invert' | 'sheet';

/** An `@font-face` rule: an embedded font for a family. */
export interface FontFace {
  family: string;
  /** `url(...)` values of `src`, as written (relative to the stylesheet). */
  urls: string[];
  /** CSS weight (400 normal, 700 bold). */
  weight: number;
  italic: boolean;
}

export interface StyleSheet {
  rules: CssRule[];
  fontFaces: FontFace[];
}

// ---------------------------------------------------------------------- parsing --

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

/** Media query applies to a screen reader view? */
function mediaApplies(query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return q.split(',').some((part) => {
    const p = part.trim();
    if (p.startsWith('not ')) return false;
    if (/\bprint\b/.test(p) || /\bspeech\b/.test(p)) return false;
    return /\b(screen|all)\b/.test(p) || p.startsWith('(') || p.startsWith('only screen');
  });
}

/** Split `css` into top-level statements, recursing into applicable @media blocks. */
function walkBlocks(css: string, onRule: (prelude: string, body: string, dark: boolean) => void, dark = false): void {
  let i = 0;
  const n = css.length;
  while (i < n) {
    // prelude up to '{' or ';'
    let j = i;
    let quote = '';
    while (j < n) {
      const c = css[j];
      if (quote) {
        if (c === quote && css[j - 1] !== '\\') quote = '';
      } else if (c === '"' || c === "'") quote = c;
      else if (c === '{' || c === ';') break;
      j++;
    }
    const prelude = css.slice(i, j).trim();
    if (j >= n) return;
    if (css[j] === ';') {
      i = j + 1; // @import / @charset / @namespace …
      continue;
    }
    // matching '}'
    let depth = 1;
    let k = j + 1;
    quote = '';
    while (k < n && depth > 0) {
      const c = css[k];
      if (quote) {
        if (c === quote && css[k - 1] !== '\\') quote = '';
      } else if (c === '"' || c === "'") quote = c;
      else if (c === '{') depth++;
      else if (c === '}') depth--;
      k++;
    }
    const body = css.slice(j + 1, k - 1);
    if (prelude.startsWith('@')) {
      const m = /^@media\b([\s\S]*)$/i.exec(prelude);
      if (m && mediaApplies(m[1])) walkBlocks(body, onRule, dark || /prefers-color-scheme\s*:\s*dark/i.test(m[1]));
      else if (dark && /^@supports\s*\(\s*filter\s*:[^()]*(\([^()]*\))?\s*\)$/i.test(prelude)) walkBlocks(body, onRule, dark);
      else if (/^@font-face\b/i.test(prelude)) onRule('@font-face', body, dark);
      // other at-rules (@page, @supports, @keyframes…) are ignored
    } else if (prelude) {
      onRule(prelude, body, dark);
    }
    i = k;
  }
}

const IDENT = '-?[_a-zA-Z\\u00a0-\\uffff][-_a-zA-Z0-9\\u00a0-\\uffff]*';
const TOKEN = new RegExp(
  [
    // 1 combinator / whitespace
    `(\\s*[>+~]\\s*|\\s+)`,
    // 2 type or *
    `(\\*|${IDENT}(?:\\|${IDENT})?)`,
    // 3 #id
    `#(${IDENT})`,
    // 4 .class
    `\\.(${IDENT})`,
    // 5 attr name, 6 op, 7/8/9 value
    `\\[\\s*(${IDENT})\\s*(?:([~|^$*]?=)\\s*(?:"([^"]*)"|'([^']*)'|([^\\]\\s]+))\\s*(?:i\\s*)?)?\\]`,
    // 10 pseudo, 11 args
    `::?(${IDENT})(\\([^)]*\\))?`,
  ].join('|'),
  'y',
);

/** Parse one selector (no commas). Returns null when it uses something unsupported. */
export function parseSelector(text: string): Selector | null {
  const s = text.trim();
  if (!s) return null;
  const compounds: { compound: Compound; combinator?: Combinator }[] = [];
  let cur: Compound = { classes: [], attrs: [] };
  let empty = true;
  let ids = 0;
  let classes = 0;
  let tags = 0;
  let firstLetter = false;
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < s.length) {
    const start = TOKEN.lastIndex;
    const m = TOKEN.exec(s);
    if (!m || m.index !== start) return null;
    if (firstLetter) return null; // ::first-letter ends the selector
    // no named groups: keep the regex portable to every JS engine
    const g = { ws: m[1], tag: m[2], id: m[3], cls: m[4], an: m[5], op: m[6], v1: m[7], v2: m[8], v3: m[9], pseudo: m[10], args: m[11] };
    if (g.ws !== undefined) {
      if (empty) return null;
      const comb = (g.ws.trim() || ' ') as Combinator;
      compounds.push({ compound: cur, combinator: comb });
      cur = { classes: [], attrs: [] };
      empty = true;
      continue;
    }
    empty = false;
    if (g.tag !== undefined) {
      const name = g.tag.includes('|') ? g.tag.split('|')[1] : g.tag;
      if (name !== '*') {
        cur.tag = name.toLowerCase();
        tags++;
      }
    } else if (g.id !== undefined) {
      cur.id = g.id;
      ids++;
    } else if (g.cls !== undefined) {
      cur.classes.push(g.cls);
      classes++;
    } else if (g.an !== undefined) {
      cur.attrs.push({ name: g.an.toLowerCase(), op: (g.op ?? '') as AttrOp, value: g.v1 ?? g.v2 ?? g.v3 ?? '' });
      classes++;
    } else if (g.pseudo !== undefined) {
      const p = g.pseudo.toLowerCase();
      if (p === 'first-letter' && !g.args) {
        firstLetter = true; // (also the old single-colon form)
        tags++;
        continue;
      }
      if (m[0].startsWith('::')) return null; // other pseudo-elements: not rendered
      if (g.args) return null; // :not(), :nth-child(), :lang() …
      if (p === 'first-child') cur.firstChild = true;
      else if (p === 'last-child') cur.lastChild = true;
      else if (p === 'root') cur.root = true;
      else if (p === 'link' || p === 'visited' || p === 'any-link') cur.attrs.push({ name: 'href', op: '', value: '' });
      else return null; // :hover, :before …: dynamic or pseudo-element
      classes++;
    }
  }
  if (empty) return null;
  compounds.push({ compound: cur });
  // store right-to-left: parts[0] is the subject; combinator links to the next (left) part
  const parts: Selector['parts'] = [];
  for (let i = compounds.length - 1; i >= 0; i--) {
    parts.push({ compound: compounds[i].compound, combinator: i > 0 ? compounds[i - 1].combinator : undefined });
  }
  const selector: Selector = { parts, specificity: ids * 10000 + classes * 100 + tags };
  if (firstLetter) selector.firstLetter = true;
  return selector;
}

/** Split a selector list on top-level commas. */
function splitList(prelude: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let last = 0;
  for (let i = 0; i < prelude.length; i++) {
    const c = prelude[i];
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === ',' && depth === 0) {
      out.push(prelude.slice(last, i));
      last = i + 1;
    }
  }
  out.push(prelude.slice(last));
  return out;
}

/** Parse the declarations of an `@font-face` rule. */
function parseFontFace(body: string): FontFace | null {
  let family = '';
  let urls: string[] = [];
  let weight = 400;
  let italic = false;
  for (const decl of body.split(';')) {
    const idx = decl.indexOf(':');
    if (idx === -1) continue;
    const prop = decl.slice(0, idx).trim().toLowerCase();
    const value = decl.slice(idx + 1).trim();
    if (prop === 'font-family') family = value.replace(/^['"]|['"]$/g, '').trim();
    else if (prop === 'src') urls = [...value.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi)].map((m) => m[2].trim());
    else if (prop === 'font-weight') {
      const v = value.toLowerCase();
      weight = v === 'bold' || v === 'bolder' ? 700 : v === 'normal' || v === 'lighter' ? 400 : parseInt(v, 10) || 400;
    } else if (prop === 'font-style') italic = /italic|oblique/i.test(value);
  }
  return family && urls.length ? { family, urls, weight, italic } : null;
}

export function parseStyleSheet(css: string): StyleSheet {
  const rules: CssRule[] = [];
  const fontFaces: FontFace[] = [];
  walkBlocks(stripComments(css), (prelude, body, dark) => {
    if (prelude === '@font-face') {
      const face = parseFontFace(body);
      if (face) fontFaces.push(face);
      return;
    }
    const declarations = body.trim();
    if (!declarations) return;
    for (const sel of splitList(prelude)) {
      const selector = parseSelector(sel);
      if (selector) rules.push(dark ? { selector, declarations, dark } : { selector, declarations });
    }
  });
  return { rules, fontFaces };
}

// --------------------------------------------------------------------- matching --

const parentElement = (el: Element): Element | null => {
  const p = el.parentNode as Node | null;
  return p && p.nodeType === ELEMENT_NODE ? (p as Element) : null;
};

const prevElement = (el: Element): Element | null => {
  let n = el.previousSibling as Node | null;
  while (n && n.nodeType !== ELEMENT_NODE) n = n.previousSibling as Node | null;
  return n as Element | null;
};

const nextElement = (el: Element): Element | null => {
  let n = el.nextSibling as Node | null;
  while (n && n.nodeType !== ELEMENT_NODE) n = n.nextSibling as Node | null;
  return n as Element | null;
};

function classList(el: Element): string[] {
  const c = el.getAttribute('class');
  return c ? c.split(/\s+/).filter(Boolean) : [];
}

function matchesCompound(el: Element, c: Compound): boolean {
  if (c.tag && localName(el).toLowerCase() !== c.tag) return false;
  if (c.id && el.getAttribute('id') !== c.id) return false;
  if (c.classes.length) {
    const list = classList(el);
    for (const k of c.classes) if (!list.includes(k)) return false;
  }
  for (const a of c.attrs) {
    if (!el.hasAttribute(a.name)) return false;
    if (!a.op) continue;
    const v = el.getAttribute(a.name) ?? '';
    switch (a.op) {
      case '=':
        if (v !== a.value) return false;
        break;
      case '~=':
        if (!v.split(/\s+/).includes(a.value)) return false;
        break;
      case '|=':
        if (v !== a.value && !v.startsWith(`${a.value}-`)) return false;
        break;
      case '^=':
        if (!a.value || !v.startsWith(a.value)) return false;
        break;
      case '$=':
        if (!a.value || !v.endsWith(a.value)) return false;
        break;
      case '*=':
        if (!a.value || !v.includes(a.value)) return false;
        break;
    }
  }
  if (c.firstChild && prevElement(el)) return false;
  if (c.lastChild && nextElement(el)) return false;
  if (c.root && parentElement(el)) return false;
  return true;
}

function matches(el: Element, sel: Selector, i = 0): boolean {
  const { compound, combinator } = sel.parts[i];
  if (!matchesCompound(el, compound)) return false;
  if (i === sel.parts.length - 1) return true;
  switch (combinator) {
    case '>': {
      const p = parentElement(el);
      return !!p && matches(p, sel, i + 1);
    }
    case '+': {
      const p = prevElement(el);
      return !!p && matches(p, sel, i + 1);
    }
    case '~': {
      for (let p = prevElement(el); p; p = prevElement(p)) if (matches(p, sel, i + 1)) return true;
      return false;
    }
    default: {
      for (let p = parentElement(el); p; p = parentElement(p)) if (matches(p, sel, i + 1)) return true;
      return false;
    }
  }
}

/**
 * Resolves the declarations that apply to an element from a set of stylesheets.
 * Rules are indexed by the subject's id / class / tag so each element is only tested
 * against rules that could match it.
 */
export class StyleResolver {
  private byId = new Map<string, CssRule[]>();
  private byClass = new Map<string, CssRule[]>();
  private byTag = new Map<string, CssRule[]>();
  private universal: CssRule[] = [];
  readonly size: number;
  /** Memo for consumers: most elements share the same declarations (e.g. every <p>). */
  readonly memo = new Map<string, unknown>();
  /** `::first-letter` rules, matched separately (`firstLetterFor`). */
  private letters: StyleResolver | null = null;
  /** Rules for a dark page, matched separately (`darkPictureFor`). */
  private dark: StyleResolver | null = null;
  /**
   * Source order of each rule among these sheets, in the order given. (A sheet is parsed
   * once and shared by every chapter that links it, so its own rule numbers say nothing
   * about where it comes in this chapter.)
   */
  private rank = new Map<CssRule, number>();

  constructor(sheets: StyleSheet[]) {
    let size = 0;
    const letterRules: CssRule[] = [];
    const darkRules: CssRule[] = [];
    const add = (map: Map<string, CssRule[]>, key: string, r: CssRule) => {
      const list = map.get(key);
      if (list) list.push(r);
      else map.set(key, [r]);
    };
    for (const sheet of sheets) {
      for (const r of sheet.rules) {
        this.rank.set(r, size++);
        if (r.dark) {
          darkRules.push(r);
          continue;
        }
        if (r.selector.firstLetter) {
          letterRules.push(r);
          continue;
        }
        const subject = r.selector.parts[0].compound;
        if (subject.id) add(this.byId, subject.id, r);
        else if (subject.classes.length) add(this.byClass, subject.classes[0], r);
        else if (subject.tag) add(this.byTag, subject.tag, r);
        else this.universal.push(r);
      }
    }
    this.size = size;
    if (letterRules.length) {
      const plain = letterRules.map((r) => ({ ...r, selector: { ...r.selector, firstLetter: undefined } }));
      this.letters = new StyleResolver([{ rules: plain, fontFaces: [] }]);
    }
    if (darkRules.length) this.dark = new StyleResolver([{ rules: darkRules.map((r) => ({ ...r, dark: undefined })), fontFaces: [] }]);
  }

  /** How the book wants a picture shown on a dark page, if it says. */
  darkPictureFor(el: Element): DarkPicture | undefined {
    const declarations = this.dark?.declarationsFor(el);
    if (!declarations) return undefined;
    let inverted = false;
    let sheet = false;
    for (const decl of declarations.split(';')) {
      const [prop, value] = decl.split(':').map((s) => s.trim().toLowerCase());
      if (prop === 'filter') inverted = /\binvert\(\s*(100%|1(\.0+)?)?\s*\)/.test(value ?? '');
      else if (prop === 'background' || prop === 'background-color') sheet = !!value && !/^(none|transparent|initial|unset|inherit)\b/.test(value);
    }
    return inverted ? 'invert' : sheet ? 'sheet' : undefined;
  }

  /** Declarations of the `::first-letter` rules matching an element, or ''. */
  firstLetterFor(el: Element): string {
    return this.letters ? this.letters.declarationsFor(el) : '';
  }

  /** Matched declarations in cascade order (lowest priority first), or '' if none. */
  declarationsFor(el: Element): string {
    const candidates = new Set<CssRule>();
    const add = (list: CssRule[] | undefined) => {
      if (list) for (const r of list) candidates.add(r);
    };
    const id = el.getAttribute('id');
    if (id) add(this.byId.get(id));
    for (const c of classList(el)) add(this.byClass.get(c));
    add(this.byTag.get(localName(el).toLowerCase()));
    add(this.universal);
    if (!candidates.size) return '';
    const hits: CssRule[] = [];
    for (const r of candidates) if (matches(el, r.selector)) hits.push(r);
    if (!hits.length) return '';
    hits.sort((a, b) => a.selector.specificity - b.selector.specificity || this.rank.get(a)! - this.rank.get(b)!);
    return hits.map((r) => r.declarations).join(';');
  }
}

/** Stylesheet references of a chapter document, in document order. */
export function stylesheetRefs(doc: { getElementsByTagName(name: string): ArrayLike<Element> }): ({ href: string } | { text: string })[] {
  const out: ({ href: string } | { text: string })[] = [];
  const head = doc.getElementsByTagName('head')[0];
  if (!head) return out;
  const walk = (n: Node) => {
    for (let c = n.firstChild as Node | null; c; c = c.nextSibling as Node | null) {
      if (c.nodeType !== ELEMENT_NODE) continue;
      const el = c as Element;
      const name = localName(el).toLowerCase();
      if (name === 'link') {
        const rel = (el.getAttribute('rel') ?? '').toLowerCase().split(/\s+/);
        const media = el.getAttribute('media');
        if (rel.includes('stylesheet') && !rel.includes('alternate') && el.getAttribute('href') && (!media || mediaApplies(media))) {
          out.push({ href: el.getAttribute('href')! });
        }
      } else if (name === 'style') {
        const media = el.getAttribute('media');
        if (!media || mediaApplies(media)) out.push({ text: el.textContent ?? '' });
      }
    }
  };
  walk(head);
  return out;
}

// ------------------------------------------------------------- reader policy --

const ROOT_TAGS = new Set(['html', 'body']);

/**
 * Keep the parts of a book's CSS that describe the text, drop the parts the reader
 * (and the person reading) control: text colours (themes, dark mode), backgrounds and
 * borders on `html`/`body` (the page is the theme's; boxes inside are kept), specific font
 * families (the reader's font; generic `monospace` is kept for code, and the book's
 * embedded fonts when `embeddedFonts` lists them), page-level margins/padding/line-height/
 * absolute font size on `html`/`body`, and `text-align: justify` (the theme's `textAlign` decides; other alignments are kept).
 */
export function readerDeclarations(declarations: string, tag: string, embeddedFonts?: ReadonlySet<string>): string {
  const root = ROOT_TAGS.has(tag);
  const out: string[] = [];
  for (const decl of declarations.split(';')) {
    const idx = decl.indexOf(':');
    if (idx === -1) continue;
    const prop = decl.slice(0, idx).trim().toLowerCase();
    const value = decl.slice(idx + 1).trim();
    const lower = value.toLowerCase().replace(/!important/, '').trim();
    if (prop === 'color') continue;
    // boxes (borders and backgrounds) are drawn in the theme's colours; the page itself is the theme's
    if ((prop.startsWith('background') || prop.startsWith('border')) && root) continue;
    if (prop === 'font-family') {
      // the book's own embedded fonts are kept when publisher fonts are on
      const embedded = embeddedFonts?.size
        ? value
            .split(',')
            .map((f) => f.trim().replace(/^['"]|['"]$/g, ''))
            .find((f) => embeddedFonts.has(f.toLowerCase()))
        : undefined;
      if (embedded) out.push(`font-family: "${embedded}"${/\bmonospace\b/.test(lower) ? ', monospace' : ''}`);
      else if (/\bmonospace\b/.test(lower)) out.push('font-family: monospace');
      continue;
    }
    if (prop === 'text-align' && lower === 'justify') continue;
    if (root) {
      if (prop.startsWith('margin') || prop.startsWith('padding') || prop === 'line-height') continue;
      if (prop === 'font-size' && /(px|pt|cm|mm|in|pc)$/.test(lower)) continue;
    }
    out.push(`${prop}: ${value}`);
  }
  return out.join(';');
}
