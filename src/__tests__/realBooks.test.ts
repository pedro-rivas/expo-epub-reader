/**
 * Integration test over the real books bundled with the example app
 * (Project Gutenberg EPUB2 + EPUB3). Skipped if the files are missing.
 */
import * as fs from 'fs';
import * as path from 'path';

import { blockText, htmlToBlocks, locateDomPosition, cfiAt, type TextBlock } from '../content/htmlToBlocks';
import { Book } from '../core/book';
import { EpubCFI } from '../core/epubcfi';

const DIR = path.resolve(__dirname, '../../example/assets/books');
const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => f.endsWith('.epub')) : [];

(files.length ? describe : describe.skip)('real books', () => {
  it.each(files)('%s parses end to end', async (file) => {
    const book = await Book.open(new Uint8Array(fs.readFileSync(path.join(DIR, file))));
    expect(book.metadata.title.length).toBeGreaterThan(0);
    expect(book.metadata.creator.length).toBeGreaterThan(0);
    expect(book.spine.length).toBeGreaterThan(1);
    expect(book.navigation.toc.length).toBeGreaterThan(0);

    // every TOC entry points at a spine item
    for (const item of book.navigation.flatten()) {
      if (item.href) expect(book.spine.get(item.href)).toBeDefined();
    }

    // cover resolves to a real file when declared
    if (book.cover) expect(book.has(book.cover)).toBe(true);

    let textBlocks = 0;
    let images = 0;
    for (const section of book.spine.spineItems) {
      const doc = await section.load();
      const content = htmlToBlocks(doc, { href: section.href });
      for (const b of content.blocks) {
        if (b.kind === 'image') {
          images++;
          expect(book.has(b.src)).toBe(true);
        }
        if (b.kind === 'text') textBlocks++;
      }
      // CFI round trip on the middle text block of the chapter
      const texts = content.blocks.filter((b): b is TextBlock => b.kind === 'text' && blockText(b).length > 20);
      const mid = texts[Math.floor(texts.length / 2)];
      if (mid) {
        const idx = Math.floor(blockText(mid).length / 2);
        const cfi = cfiAt(mid, idx, section.cfiBase)!;
        const hit = new EpubCFI(cfi).resolve(doc)!;
        const pos = locateDomPosition(content, hit.node, hit.offset)!;
        expect(pos.block).toBe(mid.index);
        expect(Math.abs(pos.index - idx)).toBeLessThanOrEqual(1);
      }
      section.unload();
    }
    if (process.env.EPUB_STATS) {
       
      console.log(file, JSON.stringify({ title: book.metadata.title, version: book.metadata.version, spine: book.spine.length, toc: book.navigation.length, cover: book.cover, textBlocks, images }));
    }
    expect(textBlocks).toBeGreaterThan(50);
    if (file.includes('illustrated')) expect(images).toBeGreaterThan(10);
    book.destroy();
  });
});
