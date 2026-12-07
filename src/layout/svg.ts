/**
 * SVG helpers for book images: recognising SVG files, their intrinsic size, and the
 * files they reference (raster images Skia needs as assets). No Skia here, so they are
 * testable anywhere; decoding and drawing live in images.ts.
 */

/** CSS default size of a replaced element without a size (300×150). */
export const DEFAULT_SVG_SIZE = { width: 300, height: 150 };

/** The path or media type names an SVG file. */
export function isSvgPath(path: string, mediaType?: string): boolean {
  return mediaType === 'image/svg+xml' || /\.svgz?$/i.test(path.split(/[?#]/)[0]);
}

/** The bytes look like SVG markup (for files with an unhelpful name or media type). */
export function looksLikeSvg(bytes: Uint8Array): boolean {
  const head = String.fromCharCode(...bytes.subarray(0, Math.min(bytes.length, 512)));
  return /<svg[\s>]/i.test(head);
}

const UNIT_PX: Record<string, number> = { px: 1, pt: 4 / 3, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, em: 16, rem: 16, ex: 8 };

/** A length attribute in CSS px; undefined for percentages, `auto` or garbage. */
export function svgLength(value: string | null | undefined): number | undefined {
  if (!value) return undefined;
  const m = /^\s*([0-9]*\.?[0-9]+(?:e[-+]?\d+)?)\s*([a-z%]*)\s*$/i.exec(value);
  if (!m) return undefined;
  const unit = m[2].toLowerCase();
  if (unit === '%') return undefined;
  const factor = unit ? UNIT_PX[unit] : 1;
  const n = parseFloat(m[1]) * (factor ?? NaN);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** The root `<svg>` start tag's attributes. */
function rootAttributes(markup: string): Record<string, string> {
  const tag = /<svg\b([^>]*)>/i.exec(markup)?.[1] ?? '';
  const attrs: Record<string, string> = {};
  const re = /([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(tag))) attrs[m[1].toLowerCase()] = m[3] ?? m[4] ?? '';
  return attrs;
}

/**
 * Intrinsic size of an SVG in CSS px: `width`/`height` attributes, completed from the
 * `viewBox` aspect ratio, else the `viewBox` itself, else 300×150.
 */
export function svgIntrinsicSize(markup: string): { width: number; height: number } {
  const a = rootAttributes(markup);
  let width = svgLength(a.width);
  let height = svgLength(a.height);
  const vb = (a.viewbox ?? '').trim().split(/[\s,]+/).map(Number);
  const [vw, vh] = vb.length === 4 && vb[2] > 0 && vb[3] > 0 ? [vb[2], vb[3]] : [undefined, undefined];
  if (width && !height && vw && vh) height = (width * vh) / vw;
  if (height && !width && vw && vh) width = (height * vw) / vh;
  if (!width || !height) {
    width = width ?? vw;
    height = height ?? vh;
  }
  if (!width || !height) return { ...DEFAULT_SVG_SIZE };
  return { width, height };
}

/** Relative files referenced by `href` / `xlink:href` (images; not `#fragments` or data/absolute URLs). */
export function svgAssetHrefs(markup: string): string[] {
  const out = new Set<string>();
  const re = /\b(?:xlink:)?href\s*=\s*("([^"]*)"|'([^']*)')/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(markup))) {
    const href = (m[2] ?? m[3] ?? '').trim();
    if (!href || href.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(href)) continue;
    out.add(href);
  }
  return [...out];
}

/**
 * Markup ready for Skia's SVG parser: the root element declares the SVG namespace (and
 * xlink when used), which inline `<svg>` taken out of an XHTML page may inherit instead.
 */
export function standaloneSvg(markup: string): string {
  return markup.replace(/<svg\b([^>]*)>/i, (whole, attrs: string) => {
    let extra = '';
    if (!/\sxmlns\s*=/.test(attrs)) extra += ' xmlns="http://www.w3.org/2000/svg"';
    if (/xlink:/.test(markup) && !/\sxmlns:xlink\s*=/.test(attrs)) extra += ' xmlns:xlink="http://www.w3.org/1999/xlink"';
    return extra ? `<svg${extra}${attrs}>` : whole;
  });
}
