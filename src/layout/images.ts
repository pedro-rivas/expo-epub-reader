import { gunzipSync } from 'fflate';
import { Skia, type SkCanvas, type SkData, type SkImage, type SkSVG } from 'react-native-skia';

import { disposeLater } from './dispose';
import { isSvgPath, looksLikeSvg, standaloneSvg, svgAssetHrefs, svgIntrinsicSize } from './svg';
import { decodeText } from '../core/archive';
import type { Book } from '../core/book';
import { resolveFrom } from '../core/utils/path';

/** A decoded SVG drawing with its intrinsic size (CSS px). */
export interface SvgImage {
  kind: 'svg';
  svg: SkSVG;
  width: number;
  height: number;
}

/** What an image block draws: a raster image or an SVG drawing. */
export type PageImage = SkImage | SvgImage;

function isSvgImage(image: PageImage): image is SvgImage {
  return (image as SvgImage).kind === 'svg';
}

/** Intrinsic size of a page image (CSS px). */
export function pageImageSize(image: PageImage): { width: number; height: number } {
  return isSvgImage(image) ? { width: image.width, height: image.height } : { width: image.width(), height: image.height() };
}

/**
 * Draw `image` scaled into the box (x, y, width, height), showing only its top `visible`
 * pixels (an image cut by a page break).
 */
export function drawPageImage(canvas: SkCanvas, image: PageImage, x: number, y: number, width: number, height: number, visible = height): void {
  if (isSvgImage(image)) {
    canvas.save();
    canvas.clipRect(Skia.XYWHRect(x, y, width, Math.min(height, visible)), 1, true);
    canvas.translate(x, y);
    // an SVG with a fixed size ignores the container size, so scale from its own size
    canvas.scale(width / image.width, height / image.height);
    canvas.drawSvg(image.svg, image.width, image.height);
    canvas.restore();
    return;
  }
  // the visible part of the box shows the same part of the picture (cut, not squeezed)
  const shown = Math.min(1, visible / height);
  canvas.drawImageRect(image, Skia.XYWHRect(0, 0, image.width(), image.height() * shown), Skia.XYWHRect(x, y, width, height * shown), Skia.Paint());
}

/**
 * Decoded-image cache for one book. Images are decoded once and shared by every page
 * that shows them; `clear()` disposes them when the book closes. SVG files and inline
 * `<svg>` drawings become Skia SVG drawings (the pictures they reference are passed in
 * as assets).
 */
export class ImageCache {
  private images = new Map<string, PageImage | null>();
  private pending = new Map<string, Promise<PageImage | null>>();
  /** Bumped by `clear()`: decodes started before it are dropped when they finish. */
  private generation = 0;

  constructor(private readonly book: Book) {}

  /** Number of decoded images held. */
  get size(): number {
    let n = 0;
    for (const img of this.images.values()) if (img) n++;
    return n;
  }

  peek(path: string): PageImage | null | undefined {
    return this.images.get(path);
  }

  /** An image file in the book (raster or SVG). */
  load(path: string): Promise<PageImage | null> {
    return this.cached(path, () => this.decode(path));
  }

  /** An inline `<svg>` drawing from the chapter at `baseHref` (relative links resolve against it). */
  loadInlineSvg(markup: string, baseHref: string): Promise<PageImage | null> {
    return this.cached(`svg:${baseHref}:${markup}`, () => this.decodeSvg(markup, baseHref));
  }

  private cached(key: string, make: () => Promise<PageImage | null>): Promise<PageImage | null> {
    if (this.images.has(key)) return Promise.resolve(this.images.get(key)!);
    let p = this.pending.get(key);
    if (!p) {
      const generation = this.generation;
      p = make().then((img) => {
        if (generation !== this.generation) {
          disposeLater(img && isSvgImage(img) ? img.svg : img);
          return null;
        }
        this.images.set(key, img);
        this.pending.delete(key);
        return img;
      });
      this.pending.set(key, p);
    }
    return p;
  }

  private async decode(path: string): Promise<PageImage | null> {
    try {
      if (!this.book.has(path)) return null;
      const bytes = await this.book.getBytes(path);
      const gzipped = bytes[0] === 0x1f && bytes[1] === 0x8b; // .svgz
      if (isSvgPath(path, this.book.mimeOf(path)) || looksLikeSvg(bytes)) {
        return this.decodeSvg(decodeText(gzipped ? gunzipSync(bytes) : bytes), path);
      }
      return Skia.Image.MakeFromEncoded(Skia.Data.fromBytes(bytes));
    } catch {
      return null;
    }
  }

  private async decodeSvg(markup: string, baseHref: string): Promise<SvgImage | null> {
    try {
      const assets: Record<string, SkData | null> = {};
      await Promise.all(
        svgAssetHrefs(markup).map(async (href) => {
          const path = resolveFrom(baseHref, href).split('#')[0];
          if (!this.book.has(path)) return;
          try {
            assets[href] = Skia.Data.fromBytes(await this.book.getBytes(path));
          } catch {
            // missing picture: drawn without it
          }
        }),
      );
      const svg = Skia.SVG.MakeFromString(standaloneSvg(markup), fontManager(), assets);
      if (!svg) return null;
      return { kind: 'svg', svg, ...svgIntrinsicSize(markup) };
    } catch {
      return null;
    }
  }

  clear(): void {
    this.generation++;
    disposeLater(...[...this.images.values()].map((img) => (img && isSvgImage(img) ? img.svg : img)));
    this.images.clear();
    this.pending.clear();
  }
}

let systemFonts: ReturnType<typeof Skia.FontMgr.System> | null | undefined;
/** System fonts for text inside SVGs (once). */
function fontManager() {
  if (systemFonts === undefined) {
    try {
      systemFonts = Skia.FontMgr.System();
    } catch {
      systemFonts = null;
    }
  }
  return systemFonts;
}
