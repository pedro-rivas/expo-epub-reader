/**
 * Minimal style model for the Skia renderer: built-in per-tag defaults, the book's CSS
 * (matched by css.ts) and inline `style=""` attributes. Sizes are stored in `em` relative to the theme's base font size
 * so a font-size change only needs re-layout, not re-parsing.
 */

export type TextAlign = 'start' | 'left' | 'center' | 'right' | 'justify';
export type GenericFamily = 'serif' | 'sans-serif' | 'monospace';

export interface RunStyle {
  /** Font size relative to the base size (1 = theme font size). */
  fontScale: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  family?: GenericFamily;
  /** Specific family names from inline CSS, tried before the theme family. */
  families?: string[];
  color?: string;
  link: boolean;
  verticalAlign?: 'super' | 'sub';
  transform?: 'uppercase' | 'lowercase' | 'capitalize';
  smallCaps?: boolean;
}

export interface BlockStyle {
  align: TextAlign;
  /** First-line indent in em. */
  indent: number;
  /** Extra left margin in em (accumulates through nesting). */
  marginLeft: number;
  marginTop: number;
  marginBottom: number;
  /** Line-height multiplier, if specified. */
  lineHeight?: number;
  preformatted: boolean;
  hidden: boolean;
  pageBreakBefore: boolean;
  pageBreakAfter: boolean;
  /** CSS `clear`: the block starts below floated pictures on that side (or both). */
  clear?: 'left' | 'right' | 'both' | null;
  /** CSS `word-break: keep-all` (inherited): CJK and Hangul words aren't broken across lines. */
  keepAll?: boolean;
  /** Right inset in em from the column's right edge (inside boxes: their borders and padding). */
  marginRight?: number;
  /**
   * The right margins and padding (em) of the elements around, which pictures and their
   * captions keep, so they stay centred. Text ignores them, to use a phone's whole column.
   */
  pictureRight?: number;
}

export const DEFAULT_RUN_STYLE: RunStyle = {
  fontScale: 1,
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  link: false,
};

const HEADINGS: Record<string, { scale: number; margin: number }> = {
  h1: { scale: 1.6, margin: 0.9 },
  h2: { scale: 1.4, margin: 0.85 },
  h3: { scale: 1.2, margin: 0.8 },
  h4: { scale: 1.1, margin: 0.8 },
  h5: { scale: 1.0, margin: 0.7 },
  h6: { scale: 0.9, margin: 0.7 },
};

export function headingLevel(tag: string): number | undefined {
  return HEADINGS[tag] ? parseInt(tag.slice(1), 10) : undefined;
}

/** Inline (run-level) defaults by tag. Returns a partial style to merge. */
export function inlineDefaults(tag: string): Partial<RunStyle> | null {
  switch (tag) {
    case 'em':
    case 'i':
    case 'cite':
    case 'dfn':
    case 'var':
    case 'address':
      return { italic: true };
    case 'strong':
    case 'b':
    case 'th':
    case 'dt':
      return { bold: true };
    case 'u':
    case 'ins':
      return { underline: true };
    case 's':
    case 'strike':
    case 'del':
      return { strike: true };
    case 'code':
    case 'kbd':
    case 'samp':
    case 'tt':
    case 'pre':
      return { family: 'monospace' };
    case 'small':
      return { fontScale: 0.83 };
    case 'big':
      return { fontScale: 1.2 };
    case 'sup':
      return { fontScale: 0.7, verticalAlign: 'super' };
    case 'sub':
      return { fontScale: 0.7, verticalAlign: 'sub' };
    case 'a':
      return { link: true };
    case 'figcaption':
      return { italic: true, fontScale: 0.9 };
    default: {
      const h = HEADINGS[tag];
      return h ? { bold: true, fontScale: h.scale } : null;
    }
  }
}

/** Block-level defaults by tag (margins in em of the base size). */
export function blockDefaults(tag: string): Partial<BlockStyle> | null {
  const h = HEADINGS[tag];
  if (h) return { marginTop: h.margin, marginBottom: h.margin * 0.6, align: 'start' };
  switch (tag) {
    case 'p':
      return {};
    case 'blockquote':
      return { marginLeft: 1.5, marginTop: 0.8, marginBottom: 0.8 };
    case 'ul':
    case 'ol':
      return { marginTop: 0.5, marginBottom: 0.5 };
    case 'li':
      return { marginLeft: 1.4 };
    case 'dd':
      return { marginLeft: 1.5 };
    case 'pre':
      return { preformatted: true, marginTop: 0.8, marginBottom: 0.8 };
    case 'figure':
      return { marginTop: 1, marginBottom: 1, align: 'center' };
    case 'figcaption':
      return { align: 'center' };
    case 'center':
      return { align: 'center' };
    case 'hr':
      return { marginTop: 1, marginBottom: 1 };
    default:
      return null;
  }
}

// ---------------------------------------------------------------- inline CSS --

export type BoxSideName = 'top' | 'right' | 'bottom' | 'left';

/** A border side as declared (merged in cascade order; absent fields keep CSS initial values). */
export interface BorderDecl {
  /** Width in em. */
  width?: number;
  /** `border-style` keyword (lower-case). */
  style?: string;
  color?: string;
}

export interface InlineCss {
  run: Partial<RunStyle>;
  block: Partial<BlockStyle>;
  /** `border*` declarations by side. */
  border?: Partial<Record<BoxSideName, BorderDecl>>;
  /** `background-color` (or the colour in `background`); null when set to none/transparent. */
  background?: string | null;
  /** `border-radius` in em (the first value). */
  radius?: number;
  /** `padding*` in em, by side (also folded into `block` margins for elements without a box). */
  padding?: Partial<Record<BoxSideName, number>>;
  /** `margin*` in em, by side, as declared (`auto` is 0). */
  margins?: Partial<Record<BoxSideName, number>>;
  /** `writing-mode` (also `-epub-` and `-webkit-` prefixed): vertical right-to-left, or horizontal. */
  writingMode?: 'vertical-rl' | 'horizontal-tb';
  display?: string;
  /** `margin-left` and `margin-right` are both `auto` (a centred box, e.g. a table). */
  centered?: boolean;
  /** `width`: a percentage of the containing block, or a length in em. */
  width?: { pct: number } | { em: number };
  /** `float: left | right`. */
  float?: 'left' | 'right';
}

/**
 * Parse a `style=""` attribute. `parentScale` converts px/% sizes relative to the
 * inherited size; `basePx` is the nominal px size of 1em (16 like browsers).
 */
export function parseInlineStyle(style: string, parentScale = 1, basePx = 16): InlineCss {
  const out: InlineCss = { run: {}, block: {} };
  let autoLeft = false;
  let autoRight = false;
  for (const decl of style.split(';')) {
    const idx = decl.indexOf(':');
    if (idx === -1) continue;
    const prop = decl.slice(0, idx).trim().toLowerCase();
    const value = decl
      .slice(idx + 1)
      .replace(/!important/i, '')
      .trim();
    const lower = value.toLowerCase();
    switch (prop) {
      case 'font-size': {
        const s = parseFontSize(lower, parentScale, basePx);
        if (s) out.run.fontScale = s;
        break;
      }
      case 'font-weight':
        out.run.bold = lower === 'bold' || lower === 'bolder' || parseInt(lower, 10) >= 600;
        break;
      case 'font-style':
        out.run.italic = lower === 'italic' || lower === 'oblique';
        break;
      case 'font-variant':
        if (lower.includes('small-caps')) out.run.smallCaps = true;
        break;
      case 'font-family': {
        const fams = value
          .split(',')
          .map((f) => f.trim().replace(/^['"]|['"]$/g, ''))
          .filter(Boolean);
        const generic = fams.map((f) => f.toLowerCase()).find((f) => f === 'serif' || f === 'sans-serif' || f === 'monospace');
        if (generic) out.run.family = generic as GenericFamily;
        const specific = fams.filter((f) => !['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy'].includes(f.toLowerCase()));
        if (specific.length) out.run.families = specific;
        break;
      }
      case 'color':
        out.run.color = value;
        break;
      case 'text-decoration':
      case 'text-decoration-line':
        if (lower.includes('underline')) out.run.underline = true;
        if (lower.includes('line-through')) out.run.strike = true;
        if (lower === 'none') {
          out.run.underline = false;
          out.run.strike = false;
        }
        break;
      case 'word-break':
        if (lower === 'keep-all') out.block.keepAll = true;
        else if (lower === 'normal' || lower === 'break-all' || lower === 'break-word') out.block.keepAll = false;
        break;
      case 'text-transform':
        if (lower === 'uppercase' || lower === 'lowercase' || lower === 'capitalize') out.run.transform = lower;
        break;
      case 'vertical-align':
        if (lower === 'super') out.run.verticalAlign = 'super';
        if (lower === 'sub') out.run.verticalAlign = 'sub';
        break;
      case 'text-align':
        if (['left', 'right', 'center', 'justify', 'start'].includes(lower)) out.block.align = lower as TextAlign;
        if (lower === 'end') out.block.align = 'right';
        break;
      case 'text-indent': {
        const v = parseLength(lower, parentScale, basePx);
        if (v !== undefined) out.block.indent = v;
        break;
      }
      case 'margin-top':
      case 'margin-right':
      case 'margin-bottom':
      case 'margin-left': {
        const side = prop.slice(7) as BoxSideName;
        if (side === 'left') autoLeft = lower === 'auto';
        if (side === 'right') autoRight = lower === 'auto';
        const v = parseLength(lower, parentScale, basePx);
        if (v !== undefined) out.margins = { ...out.margins, [side]: v };
        break;
      }
      case 'padding-top':
      case 'padding-right':
      case 'padding-bottom':
      case 'padding-left': {
        const v = parseLength(lower, parentScale, basePx);
        if (v !== undefined) out.padding = { ...out.padding, [prop.slice(8) as BoxSideName]: v };
        break;
      }
      case 'padding': {
        const [t, r = t, b = t, l = r] = splitValue(lower).map((p) => parseLength(p, parentScale, basePx));
        const pad: Partial<Record<BoxSideName, number>> = { ...out.padding };
        out.padding = pad;
        if (t !== undefined) pad.top = t;
        if (r !== undefined) pad.right = r;
        if (b !== undefined) pad.bottom = b;
        if (l !== undefined) pad.left = l;
        break;
      }
      case 'background':
      case 'background-color': {
        const color = backgroundColor(value);
        if (color !== undefined) out.background = color;
        break;
      }
      case 'border-radius': {
        const v = parseLength(splitValue(lower)[0] ?? '', parentScale, basePx);
        if (v !== undefined) out.radius = v;
        break;
      }
      case 'width': {
        const n = parseFloat(lower);
        if (lower.endsWith('%') && n > 0) out.width = { pct: Math.min(100, n) };
        else {
          const v = lower === 'auto' ? undefined : parseLength(lower, parentScale, basePx);
          out.width = v ? { em: v } : undefined;
        }
        break;
      }
      case 'margin': {
        const raw = lower.split(/\s+/);
        const parts = raw.map((p) => parseLength(p, parentScale, basePx));
        const [t, r = t, b = t, l = r] = parts;
        const [rt, rr = rt, , rl = rr] = raw;
        autoLeft = rl === 'auto';
        autoRight = rr === 'auto';
        const m: Partial<Record<BoxSideName, number>> = { ...out.margins };
        out.margins = m;
        if (t !== undefined) m.top = t;
        if (r !== undefined) m.right = r;
        if (b !== undefined) m.bottom = b;
        if (l !== undefined) m.left = l;
        break;
      }
      case 'line-height': {
        const n = parseFloat(lower);
        if (!isNaN(n)) {
          if (/^[\d.]+$/.test(lower)) out.block.lineHeight = n;
          else if (lower.endsWith('%')) out.block.lineHeight = n / 100;
          else if (lower.endsWith('em')) out.block.lineHeight = n;
        }
        break;
      }
      case 'display':
        out.display = lower;
        break;
      case 'writing-mode':
      case '-epub-writing-mode':
      case '-webkit-writing-mode':
        // (vertical-lr, for Mongolian, isn't supported: it stays horizontal)
        if (lower === 'vertical-rl' || lower === 'tb-rl' || lower === 'tb') out.writingMode = 'vertical-rl';
        else if (lower === 'horizontal-tb' || lower === 'lr-tb' || lower === 'lr' || lower === 'vertical-lr') out.writingMode = 'horizontal-tb';
        break;
      default:
        if (prop.startsWith('border')) parseBorder(out, prop, value, parentScale, basePx);
        break;
      case 'clear':
        if (lower === 'left' || lower === 'right' || lower === 'both') out.block.clear = lower;
        else if (lower === 'none') out.block.clear = null;
        break;
      case 'float':
        if (lower === 'left' || lower === 'right') out.float = lower;
        else if (lower === 'none') out.float = undefined;
        break;
      case 'page-break-before':
      case 'break-before':
        if (lower === 'always' || lower === 'page') out.block.pageBreakBefore = true;
        break;
      case 'page-break-after':
      case 'break-after':
        if (lower === 'always' || lower === 'page') out.block.pageBreakAfter = true;
        break;
    }
  }
  if (autoLeft && autoRight) out.centered = true;
  // without a box (no border or background), padding is space like a margin
  for (const side of ['top', 'bottom', 'left'] as const) {
    const m = out.margins?.[side];
    const p = out.padding?.[side];
    if (m === undefined && p === undefined) continue;
    const key = side === 'top' ? 'marginTop' : side === 'bottom' ? 'marginBottom' : 'marginLeft';
    out.block[key] = (m ?? 0) + (p ?? 0);
  }
  return out;
}

const BORDER_STYLES = new Set(['none', 'hidden', 'solid', 'dashed', 'dotted', 'double', 'groove', 'ridge', 'inset', 'outset']);
const BORDER_WIDTHS: Record<string, number> = { thin: 1, medium: 3, thick: 5 };
const SIDES: BoxSideName[] = ['top', 'right', 'bottom', 'left'];

/** Split a CSS value at spaces outside parentheses (`1px solid rgb(0, 0, 0)` → 3 parts). */
function splitValue(value: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of value.trim()) {
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if (/\s/.test(ch) && depth === 0) {
      if (cur) out.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

function borderWidth(token: string, parentScale: number, basePx: number): number | undefined {
  const lower = token.toLowerCase();
  if (BORDER_WIDTHS[lower] !== undefined) return BORDER_WIDTHS[lower] / basePx;
  if (!/^[\d.]/.test(lower)) return undefined;
  return parseLength(lower, parentScale, basePx);
}

/** `border`, `border-top`, `border-width`, `border-left-color`… merged into `out.border`. */
function parseBorder(out: InlineCss, prop: string, value: string, parentScale: number, basePx: number): void {
  const parts = prop.split('-'); // border[-side][-field]
  const side = SIDES.includes(parts[1] as BoxSideName) ? (parts[1] as BoxSideName) : undefined;
  const field = side ? parts[2] : parts[1];
  if (field && field !== 'width' && field !== 'style' && field !== 'color') return; // border-radius, border-collapse, border-image…
  const border: NonNullable<InlineCss['border']> = { ...out.border };
  out.border = border;
  const tokens = splitValue(value);
  const set = (s: BoxSideName, patch: BorderDecl) => {
    border[s] = { ...border[s], ...patch };
  };
  if (!field) {
    // shorthand: width, style and colour in any order; the others reset to initial values
    const decl: BorderDecl = { width: undefined, style: undefined, color: undefined };
    for (const t of tokens) {
      const lower = t.toLowerCase();
      if (BORDER_STYLES.has(lower)) decl.style = lower;
      else {
        const w = borderWidth(t, parentScale, basePx);
        if (w !== undefined) decl.width = w;
        else decl.color = t;
      }
    }
    for (const s of side ? [side] : SIDES) set(s, decl);
    return;
  }
  // per-field: one value per side (top right bottom left), or one for the named side
  const values = tokens.map((t): BorderDecl => {
    if (field === 'style') return { style: t.toLowerCase() };
    if (field === 'width') return { width: borderWidth(t, parentScale, basePx) };
    return { color: t };
  });
  if (side) {
    if (values[0]) set(side, values[0]);
    return;
  }
  const [t, r = t, b = t, l = r] = values;
  if (!t) return;
  set('top', t);
  set('right', r);
  set('bottom', b);
  set('left', l);
}

const BACKGROUND_WORDS = new Set([
  'repeat', 'no-repeat', 'repeat-x', 'repeat-y', 'space', 'round', 'center', 'top', 'bottom', 'left', 'right',
  'fixed', 'scroll', 'local', 'cover', 'contain', 'auto', 'border-box', 'padding-box', 'content-box', 'text',
  'inherit', 'initial', 'unset', 'revert', 'currentcolor',
]);

/** The colour of a `background`/`background-color` value: null for none/transparent, undefined if there is none. */
function backgroundColor(value: string): string | null | undefined {
  let color: string | null | undefined;
  for (const t of splitValue(value)) {
    const lower = t.toLowerCase();
    if (lower === 'none' || lower === 'transparent') color = null;
    else if (/^(url|linear-gradient|radial-gradient|conic-gradient|repeating-|image-set|var)\(/.test(lower) || t.includes('/')) continue;
    else if (/^#[0-9a-f]{3,8}$/.test(lower) || /^(rgba?|hsla?)\(/.test(lower)) color = t;
    else if (/^[a-z]+$/.test(lower) && !BACKGROUND_WORDS.has(lower)) color = t;
  }
  return color;
}

const NAMED_SIZES: Record<string, number> = {
  'xx-small': 0.6,
  'x-small': 0.75,
  small: 0.89,
  medium: 1,
  large: 1.2,
  'x-large': 1.5,
  'xx-large': 2,
  smaller: 0.83,
  larger: 1.2,
};

function parseFontSize(value: string, parentScale: number, basePx: number): number | undefined {
  if (NAMED_SIZES[value]) {
    return value === 'smaller' || value === 'larger' ? parentScale * NAMED_SIZES[value] : NAMED_SIZES[value];
  }
  const n = parseFloat(value);
  if (isNaN(n) || n <= 0) return undefined;
  if (value.endsWith('rem')) return n;
  if (value.endsWith('em')) return parentScale * n;
  if (value.endsWith('%')) return (parentScale * n) / 100;
  if (value.endsWith('px')) return n / basePx;
  if (value.endsWith('pt')) return (n * 4) / 3 / basePx;
  return undefined;
}

/** Length → em (relative to base). Percentages are treated as % of 1em*10 (rough). */
function parseLength(value: string, parentScale: number, basePx: number): number | undefined {
  if (value === '0' || value === 'auto') return 0;
  const n = parseFloat(value);
  if (isNaN(n)) return undefined;
  if (value.endsWith('rem')) return n;
  if (value.endsWith('em')) return n * parentScale;
  if (value.endsWith('px')) return n / basePx;
  if (value.endsWith('pt')) return (n * 4) / 3 / basePx;
  if (value.endsWith('%')) return n / 10; // ~ % of a 10em-wide measure; good enough for indents
  return undefined;
}

export function mergeRun(base: RunStyle, patch: Partial<RunStyle> | null | undefined): RunStyle {
  if (!patch) return base;
  const next = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined) (next as Record<string, unknown>)[k] = v;
  }
  return next;
}

export function sameRunStyle(a: RunStyle, b: RunStyle): boolean {
  return (
    a.fontScale === b.fontScale &&
    a.bold === b.bold &&
    a.italic === b.italic &&
    a.underline === b.underline &&
    a.strike === b.strike &&
    a.family === b.family &&
    a.color === b.color &&
    a.link === b.link &&
    a.verticalAlign === b.verticalAlign &&
    a.transform === b.transform &&
    a.smallCaps === b.smallCaps &&
    (a.families ?? []).join() === (b.families ?? []).join()
  );
}
