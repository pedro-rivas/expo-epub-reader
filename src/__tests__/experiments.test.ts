/**
 * Experiment variants must not change results: same bytes from the archive, and the
 * same blocks / CFIs from both XHTML parsers, for every chapter of the real books.
 */
import * as fs from 'fs';
import * as path from 'path';

import { blockText, cfiAt, htmlToBlocks, locateDomPosition, type TextBlock } from '../content/htmlToBlocks';
import { makeEpub } from '../core/__fixtures__/makeEpub';
import { Archive, readCentralDirectory } from '../core/archive';
import { Book } from '../core/book';
import { EpubCFI } from '../core/epubcfi';

const DIR = path.resolve(__dirname, '../../example/assets/books');
const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => f.endsWith('.epub')) : [];
const inputs: [string, Uint8Array][] = [
  ['fixture-epub3', makeEpub({ version: '3.0', withNav: true, withNcx: true, encodedHref: true })],
  ['fixture-epub2', makeEpub({ version: '2.0', withNcx: true, coverStyle: 'epub2-meta' })],
  ...files.map((f): [string, Uint8Array] => [f, new Uint8Array(fs.readFileSync(path.join(DIR, f)))]),
];

describe('archiveIndex: centralDir', () => {
  it.each(inputs)('%s: same entries and bytes as unzipFilter', (_name, bytes) => {
    expect(readCentralDirectory(bytes)).not.toBeNull();
    const a = new Archive(bytes, { index: 'unzipFilter' });
    const b = new Archive(bytes, { index: 'centralDir' });
    expect(b.list().sort()).toEqual(a.list().sort());
    for (const name of a.list()) {
      expect(Buffer.from(b.getBytesSync(name)).equals(Buffer.from(a.getBytesSync(name)))).toBe(true);
    }
  });

  it('falls back to unzipFilter for data without a central directory', () => {
    expect(readCentralDirectory(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});

(files.length ? describe : describe.skip)('xhtmlParser: htmlparser2', () => {
  it.each(files)('%s: same block text and resolvable CFIs as xmldom', async (file) => {
    const bytes = new Uint8Array(fs.readFileSync(path.join(DIR, file)));
    const a = await Book.open(bytes, { experiments: { xhtmlParser: 'xmldom' } });
    const b = await Book.open(bytes, { experiments: { xhtmlParser: 'htmlparser2' } });
    for (const section of a.spine.spineItems) {
      const other = b.spine.get(section.index)!;
      const [docA, docB] = [await section.load(), await other.load()];
      const ca = htmlToBlocks(docA, { href: section.href });
      const cb = htmlToBlocks(docB, { href: other.href });
      const textA = ca.blocks.map((x) => (x.kind === 'text' ? blockText(x) : x.kind));
      const textB = cb.blocks.map((x) => (x.kind === 'text' ? blockText(x) : x.kind));
      expect(textB).toEqual(textA);
      // CFIs generated from the htmlparser2 DOM must resolve back to the same position
      const mid = cb.blocks.filter((x): x is TextBlock => x.kind === 'text' && blockText(x).length > 20)[0];
      if (mid) {
        const cfi = cfiAt(mid, 5, other.cfiBase)!;
        const hit = new EpubCFI(cfi).resolve(docB)!;
        expect(locateDomPosition(cb, hit.node, hit.offset)?.block).toBe(mid.index);
        // …and the same CFI resolves to the same text in the xmldom DOM
        const hitA = new EpubCFI(cfi).resolve(docA)!;
        expect(hitA.node.nodeValue).toBe(hit.node.nodeValue);
      }
      section.unload();
      other.unload();
    }
  });
});
