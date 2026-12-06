/**
 * DOM-free positions must match DOM-based ones exactly, for every chapter of the example
 * books:
 *  - the CFI built from precomputed steps === the CFI built by walking the DOM
 *  - locating a CFI from its steps === resolving it in the DOM and locating the node
 *
 *   npx jest --roots qa
 */
import { readFileSync } from 'fs';
import { join } from 'path';

import { blockText, cfiAt, domPositionAt, htmlToBlocks, locateDomPosition, locateStepPosition, type TextBlock } from '../src/content/htmlToBlocks';
import { deserializeContent, serializeContent } from '../src/content/serialize';
import { Book, EpubCFI } from '../src/core';

const BOOKS = ['alice-illustrated', 'wuthering-heights-epub2', 'crime-and-punishment'];
const ROOT = join(__dirname, '..', 'example', 'assets', 'books');

const domCfi = (block: Parameters<typeof domPositionAt>[0], i: number, base: string) => {
  const p = domPositionAt(block, i);
  return p ? EpubCFI.fromNode(p.node, base, p.offset ?? null).toString() : undefined;
};

test.each(BOOKS)('%s: step-based CFIs and lookups equal DOM-based ones', async (id) => {
  const book = await Book.open(new Uint8Array(readFileSync(join(ROOT, `${id}.epub`))));
  let cfis = 0;
  let lookups = 0;
  for (const section of book.spine.spineItems) {
    const doc = await section.load();
    const content = htmlToBlocks(doc, { href: section.href });
    const base = section.cfiBase;
    const samples: string[] = [];
    for (const block of content.blocks) {
      const len = block.kind === 'text' ? blockText(block as TextBlock).length : 1;
      const idx = block.kind === 'text' ? [0, Math.floor(len / 2), Math.max(0, len - 1)] : [0];
      for (const i of idx) {
        const a = cfiAt(block, i, base);
        const b = domCfi(block, i, base);
        expect(a).toBe(b);
        cfis++;
        if (a) samples.push(a);
      }
    }
    // element CFIs (ids: fragment-like targets, containment)
    const all = doc.getElementsByTagName('*');
    for (let i = 0; i < all.length; i++) {
      if (all[i].getAttribute('id')) samples.push(EpubCFI.fromNode(all[i], base).toString());
    }
    for (const s of samples) {
      const cfi = new EpubCFI(s);
      const hit = cfi.resolve(doc);
      const viaDom = hit ? locateDomPosition(content, hit.node, hit.offset) : undefined;
      const viaSteps = locateStepPosition(content, cfi.path.steps, cfi.path.terminal.offset ?? 0);
      expect({ cfi: s, pos: viaSteps }).toEqual({ cfi: s, pos: viaDom });
      lookups++;
    }
    section.unload();
  }
  book.destroy();
  expect(cfis).toBeGreaterThan(100);
  expect(lookups).toBeGreaterThan(100);
});

test.each(BOOKS)('%s: serialized content round-trips (text, CFIs, styles)', async (id) => {
  const book = await Book.open(new Uint8Array(readFileSync(join(ROOT, `${id}.epub`))));
  for (const section of book.spine.spineItems) {
    const doc = await section.load();
    const content = htmlToBlocks(doc, { href: section.href });
    const restored = deserializeContent(serializeContent(content))!;
    expect(restored.blocks.length).toBe(content.blocks.length);
    expect([...restored.anchors]).toEqual([...content.anchors]);
    content.blocks.forEach((b, i) => {
      const r = restored.blocks[i];
      expect(r.kind).toBe(b.kind);
      if (b.kind === 'text') {
        const rt = r as TextBlock;
        expect(blockText(rt)).toBe(blockText(b));
        expect(rt.runs.map((x) => [x.style, x.href, x.offsets])).toEqual(b.runs.map((x) => [x.style, x.href, x.offsets]));
        const len = blockText(b).length;
        for (const k of [0, Math.floor(len / 2), Math.max(0, len - 1)]) expect(cfiAt(rt, k, section.cfiBase)).toBe(cfiAt(b, k, section.cfiBase));
      } else expect(cfiAt(r, 0, section.cfiBase)).toBe(cfiAt(b, 0, section.cfiBase));
    });
    // equal styles are one shared object after restore (typesetter caches by identity)
    const uniq = new Set(content.blocks.flatMap((b) => (b.kind === 'text' ? b.runs.map((x) => x.style) : [])));
    const restoredUniq = new Set(restored.blocks.flatMap((b) => (b.kind === 'text' ? b.runs.map((x) => x.style) : [])));
    expect(restoredUniq.size).toBe(uniq.size);
    section.unload();
  }
  book.destroy();
});
