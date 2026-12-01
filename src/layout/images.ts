import { Skia, type SkImage } from 'react-native-skia';

import { disposeLater } from './dispose';
import type { Book } from '../core/book';

/**
 * Decoded-image cache for one book. Images are decoded once and shared by every page
 * that shows them; `clear()` disposes them when the book closes.
 */
export class ImageCache {
  private images = new Map<string, SkImage | null>();
  private pending = new Map<string, Promise<SkImage | null>>();

  constructor(private readonly book: Book) {}

  /** Number of decoded images held. */
  get size(): number {
    let n = 0;
    for (const img of this.images.values()) if (img) n++;
    return n;
  }

  peek(path: string): SkImage | null | undefined {
    return this.images.get(path);
  }

  load(path: string): Promise<SkImage | null> {
    if (this.images.has(path)) return Promise.resolve(this.images.get(path)!);
    let p = this.pending.get(path);
    if (!p) {
      p = this.decode(path).then((img) => {
        this.images.set(path, img);
        this.pending.delete(path);
        return img;
      });
      this.pending.set(path, p);
    }
    return p;
  }

  private async decode(path: string): Promise<SkImage | null> {
    try {
      if (!this.book.has(path)) return null;
      const bytes = await this.book.getBytes(path);
      const data = Skia.Data.fromBytes(bytes);
      // SVG isn't a raster format; MakeFromEncoded returns null and we show alt text.
      return Skia.Image.MakeFromEncoded(data);
    } catch {
      return null;
    }
  }

  clear(): void {
    disposeLater(...this.images.values());
    this.images.clear();
    this.pending.clear();
  }
}
