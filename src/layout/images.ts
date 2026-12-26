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

/** Every colour's opposite; what's transparent stays so. */
const INVERTED = [-1, 0, 0, 0, 1, 0, -1, 0, 0, 1, 0, 0, -1, 0, 1, 0, 0, 0, 1, 0];

/**
 * Draw `image` scaled into the box (x, y, width, height), showing only its top `visible`
 * pixels (an image cut by a page break). `invert`: in the opposite colours (a black drawing
 * on a dark page).
 */
export function drawPageImage(canvas: SkCanvas, image: PageImage, x: number, y: number, width: number, height: number, visible = height, invert = false): void {
  const paint = Skia.Paint();
  if (invert) paint.setColorFilter(Skia.ColorFilter.MakeMatrix(INVERTED));
  if (isSvgImage(image)) {
    if (invert) canvas.saveLayer(paint, Skia.XYWHRect(x, y, width, Math.min(height, visible)));
    else canvas.save();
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
  canvas.drawImageRect(image, Skia.XYWHRect(0, 0, image.width(), image.height() * shown), Skia.XYWHRect(x, y, width, height * shown), paint);
}

/** How long a picture nobody uses stays: a chapter laid out again (new size or font) finds it still decoded. */
const UNUSED_MS = 4000;

/** The pictures of one laid-out chapter: they stay decoded until `release()`. */
export interface ImageHold {
  load(path: string): Promise<PageImage | null>;
  loadInlineSvg(markup: string, baseHref: string): Promise<PageImage | null>;
  release(): void;
}

/**
 * Decoded-image cache for one book. Images are decoded once and shared by every page
 * that shows them. Those loaded through `hold()` go a little after the last hold on them is
 * released; the others when `clear()` disposes everything, as the book closes. SVG files and inline
 * `<svg>` drawings become Skia SVG drawings (the pictures they reference are passed in
 * as assets).
 */
export class ImageCache {
  private images = new Map<string, PageImage | null>();
  private pending = new Map<string, Promise<PageImage | null>>();
  /** Bumped by `clear()`: decodes started before it are dropped when they finish. */
  private generation = 0;
  /** Holds on each picture. */
  private holds = new Map<string, number>();
  /** Loaded without a hold: kept until `clear()`. */
  private kept = new Set<string>();
  private unused = new Map<string, ReturnType<typeof setTimeout>>();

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
    this.kept.add(path);
    return this.cached(path, () => this.decode(path));
  }

  /** An inline `<svg>` drawing from the chapter at `baseHref` (relative links resolve against it). */
  loadInlineSvg(markup: string, baseHref: string): Promise<PageImage | null> {
    const key = inlineKey(markup, baseHref);
    this.kept.add(key);
    return this.cached(key, () => this.decodeSvg(markup, baseHref));
  }

  /** For a laid-out chapter: what it loads stays until it releases it (and no other chapter holds it). */
  hold(): ImageHold {
    const mine = new Set<string>();
    const generation = this.generation;
    let released = false;
    const take = (key: string) => {
      if (released || generation !== this.generation || mine.has(key)) return;
      mine.add(key);
      this.holds.set(key, (this.holds.get(key) ?? 0) + 1);
      clearTimeout(this.unused.get(key));
      this.unused.delete(key);
    };
    return {
      load: (path) => {
        take(path);
        return this.cached(path, () => this.decode(path));
      },
      loadInlineSvg: (markup, baseHref) => {
        const key = inlineKey(markup, baseHref);
        take(key);
        return this.cached(key, () => this.decodeSvg(markup, baseHref));
      },
      release: () => {
        if (released) return;
        released = true;
        if (generation !== this.generation) return;
        for (const key of mine) {
          const left = this.holds.get(key)! - 1;
          if (left) this.holds.set(key, left);
          else {
            this.holds.delete(key);
            this.dropLater(key);
          }
        }
      },
    };
  }

  private dropLater(key: string): void {
    if (this.kept.has(key) || this.unused.has(key)) return;
    this.unused.set(
      key,
      setTimeout(() => {
        this.unused.delete(key);
        if (this.holds.has(key) || this.kept.has(key) || !this.images.has(key)) return;
        const img = this.images.get(key);
        this.images.delete(key);
        disposeLater(img && isSvgImage(img) ? img.svg : img);
      }, UNUSED_MS),
    );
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
        if (!this.holds.has(key)) this.dropLater(key); // released before it was decoded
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
      const data = Skia.Data.fromBytes(bytes);
      const image = Skia.Image.MakeFromEncoded(data);
      data.dispose?.(); // the image keeps its own reference; this one would wait for the garbage collector
      return image;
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
    this.holds.clear();
    this.kept.clear();
    for (const timer of this.unused.values()) clearTimeout(timer);
    this.unused.clear();
  }
}

const inlineKey = (markup: string, baseHref: string) => `svg:${baseHref}:${markup}`;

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
