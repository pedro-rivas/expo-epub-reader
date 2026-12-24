import { strToU8, unzipSync, zipSync } from 'fflate';

import { chapterXhtml, makeEpub } from '../__fixtures__/makeEpub';
import { ResourceNotFoundError } from '../archive';
import { Book } from '../book';
import { EpubError, isEpubError } from '../errors';
import { resolve, resolveFrom, normalize, relative } from '../utils/path';
import { bodyOf, cleanText, parseXml } from '../utils/xml';

describe('path utils', () => {
  it('normalizes and resolves', () => {
    expect(normalize('a/./b/../c//d')).toBe('a/c/d');
    expect(resolve('OEBPS/Text', '../Images/x%20y.png')).toBe('OEBPS/Images/x y.png');
    expect(resolve('OEBPS', '/root.css')).toBe('root.css');
    expect(resolve('OEBPS', 'http://example.com/a')).toBe('http://example.com/a');
    expect(resolveFrom('OEBPS/Text/ch1.xhtml', '#note')).toBe('OEBPS/Text/ch1.xhtml#note');
    expect(resolveFrom('OEBPS/nav.xhtml', 'Text/ch1.xhtml#s2')).toBe('OEBPS/Text/ch1.xhtml#s2');
    expect(relative('OEBPS/Text', 'OEBPS/Images/a.png')).toBe('../Images/a.png');
  });
});

describe('Book (EPUB3 with nav)', () => {
  let book: Book;
  beforeAll(async () => {
    book = await Book.open(
      makeEpub({ version: '3.0', withNav: true, withNcx: true, navProperties: 'nav scripted', pageList: true }),
    );
  });

  it('parses metadata', () => {
    expect(book.metadata.title).toBe('Test Book');
    expect(book.metadata.creator).toBe('Ada Lovelace');
    expect(book.metadata.creators).toEqual(['Ada Lovelace', 'Charles Babbage']);
    expect(book.metadata.language).toBe('en');
    expect(book.metadata.publisher).toBe('Fixture Press');
    expect(book.metadata.subjects).toEqual(['Testing']);
    expect(book.metadata.modified_date).toBe('2026-01-01T00:00:00Z');
    expect(book.metadata.direction).toBe('ltr');
    expect(book.metadata.version).toBe('3.0');
    expect(book.packaging.uniqueIdentifier).toBe('urn:uuid:1234');
    expect(book.key()).toBe('epub:urn:uuid:1234');
  });

  it('finds the nav even with multiple properties tokens', () => {
    expect(book.packaging.navPath).toBe('nav.xhtml');
    expect(book.packaging.ncxPath).toBe('toc.ncx');
  });

  it('builds the spine with resolved hrefs and cfi bases', () => {
    expect(book.spine.length).toBe(3);
    const s0 = book.spine.get(0)!;
    expect(s0.href).toBe('OEBPS/Text/ch1.xhtml');
    expect(s0.cfiBase).toBe('/6/2[ch1]');
    expect(book.spine.get('#ch2')!.index).toBe(1);
    expect(book.spine.get('OEBPS/Text/ch2.xhtml#start')!.index).toBe(1);
    expect(book.spine.get('epubcfi(/6/4[ch2]!/4/2/1:0)')!.index).toBe(1);
    expect(s0.next()!.index).toBe(1);
    expect(s0.prev()).toBeUndefined();
  });

  it('parses the nav toc tree with resolved hrefs', () => {
    const toc = book.navigation.toc;
    expect(toc.map((t) => t.label)).toEqual(['Chapter One', 'Chapter Two']);
    expect(toc[0].href).toBe('OEBPS/Text/ch1.xhtml');
    expect(toc[0].subitems[0].href).toBe('OEBPS/Text/ch1.xhtml#s2');
    expect(toc[0].subitems[0].depth).toBe(1);
    expect(book.navigation.length).toBe(3);
    expect(book.navigation.get('OEBPS/Text/ch1.xhtml#s2')!.label).toBe('Section 1.2');
    expect(book.navigation.landmark('bodymatter')!.href).toBe('OEBPS/Text/ch1.xhtml');
  });

  it('parses the page list', () => {
    expect(book.pageList.items.map((i) => i.label)).toEqual(['1', '2']);
    expect(book.pageList.firstPage).toBe(1);
    expect(book.pageList.lastPage).toBe(2);
  });

  it('finds the epub3 cover', async () => {
    expect(book.cover).toBe('OEBPS/Images/cover.png');
    const bytes = await book.coverBytes();
    expect(bytes![0]).toBe(137); // PNG signature
  });

  it('loads a section document and handles entities', async () => {
    const doc = await book.spine.get(0)!.load();
    const text = cleanText(bodyOf(doc));
    expect(text).toContain('It was a dark and stormy night.');
    expect(text).toContain('& entities work.');
  });

  it('searches a section and returns resolvable CFIs', async () => {
    const section = book.spine.get(0)!;
    const results = await section.find('needle');
    expect(results).toHaveLength(2);
    expect(results[0].cfi.startsWith('epubcfi(/6/2[ch1]!/4/')).toBe(true);
    expect(results[0].excerpt).toContain('needle');
  });

  it('finds matches at their place after letters that grow when lower-cased', async () => {
    const files = unzipSync(makeEpub({ version: '3.0', withNav: true }));
    files['OEBPS/Text/ch1.xhtml'] = strToU8(chapterXhtml('One', '<p>İİ Needle (a+b)</p>'));
    const section = (await Book.open(zipSync(files))).spine.get(0)!;
    const [hit] = await section.find('needle');
    // "Needle" is at 3..9 (after "İİ "), not shifted by the two extra code units of "i̇i̇"
    expect(hit.cfi).toMatch(/,\/1:3,\/1:9\)$/);
    expect((await section.find('(A+B)')).length).toBe(1); // query characters are literal
  });
});

describe('Book (EPUB2 with NCX only)', () => {
  it('parses the ncx toc, meta cover and linear="no"', async () => {
    const book = await Book.open(
      makeEpub({ version: '2.0', withNcx: true, coverStyle: 'epub2-meta', nonLinear: true, encodedHref: true, pageList: true }),
    );
    expect(book.packaging.navPath).toBe('');
    expect(book.navigation.toc.map((t) => t.label)).toEqual(['Chapter One', 'Chapter Two']);
    expect(book.navigation.toc[0].subitems[0].label).toBe('Section 1.2');
    expect(book.navigation.toc[1].href).toBe('OEBPS/Text/chapter two.xhtml');
    expect(book.cover).toBe('OEBPS/Images/cover.png');
    expect(book.pageList.items).toHaveLength(1);

    // encoded href resolution
    const ch2 = book.spine.get('OEBPS/Text/chapter%20two.xhtml')!;
    expect(ch2.index).toBe(1);
    const doc = await ch2.load();
    expect(cleanText(bodyOf(doc))).toContain('The end.');

    // non-linear item is skipped by next()
    expect(ch2.next()).toBeUndefined();
    expect(book.spine.last()!.index).toBe(1);
  });

  it('reads a unique identifier written without the dc prefix', async () => {
    const files = unzipSync(makeEpub({ version: '3.0', withNav: true }));
    const opf = new TextDecoder().decode(files['OEBPS/content.opf']);
    files['OEBPS/content.opf'] = strToU8(opf.replace('<dc:identifier id="bookid">urn:uuid:1234</dc:identifier>', '<identifier id="bookid">urn:uuid:1234</identifier>'));
    const bare = await Book.open(zipSync(files));
    expect(bare.packaging.uniqueIdentifier).toBe('urn:uuid:1234');
  });

  it('finds a section by CFI when a broken spine entry comes before it', async () => {
    // the CFI's spine step is the itemref's place in the spine, broken entries included
    const files = unzipSync(makeEpub({ version: '3.0', withNav: true }));
    const opf = new TextDecoder().decode(files['OEBPS/content.opf']);
    files['OEBPS/content.opf'] = strToU8(opf.replace('<itemref idref="ch1"/>', '<itemref idref="ch1"/><itemref idref="missing"/>'));
    const broken = await Book.open(zipSync(files));
    expect(broken.spine.length).toBe(3);
    const ch2 = broken.spine.get('#ch2')!;
    expect(ch2.index).toBe(1);
    expect(ch2.cfiBase).toBe('/6/6[ch2]');
    const cfi = 'epubcfi(/6/6[ch2]!/4/2/1:0)';
    expect(broken.spine.get(cfi)).toBe(ch2);
    expect(broken.spine.atCfiPosition(2)).toBe(ch2);
    expect(broken.spine.atCfiPosition(1)).toBeUndefined();
    expect(broken.percentageFromCfi(cfi)).toBeCloseTo(1 / 3);
  });

  it('works with the OPF at the container root and no cover', async () => {
    const book = await Book.open(makeEpub({ version: '2.0', withNcx: true, opfDir: '', coverStyle: 'none' }));
    expect(book.packageDir).toBe('');
    expect(book.spine.get(0)!.href).toBe('Text/ch1.xhtml');
    expect(book.cover).toBe('');
    expect(await book.coverBytes()).toBeNull();
  });
});

describe('parseXml fallback', () => {
  it('parses sloppy html when xhtml parsing fails', () => {
    const doc = parseXml('<html><body><p>Unclosed <br> tag &nbsp; here<p>next</body></html>', 'application/xhtml+xml');
    expect(cleanText(bodyOf(doc))).toContain('Unclosed');
  });
});

describe('Book errors', () => {
  const base = () => unzipSync(makeEpub({ version: '3.0', withNav: true }));
  const open = (files: Record<string, Uint8Array>) => Book.open(zipSync(files));
  const code = (p: Promise<unknown>) =>
    p.then(
      () => 'opened',
      (e) => (e instanceof EpubError ? e.code : `not an EpubError: ${String(e)}`),
    );

  it('rejects non-epub data', async () => {
    expect(await code(Book.open(new Uint8Array([1, 2, 3, 4])))).toBe('INVALID_ARCHIVE');
    expect(await code(Book.open(new Uint8Array([1, 2, 3, 4]), { experiments: { archiveIndex: 'centralDir' } }))).toBe(
      'INVALID_ARCHIVE',
    );
  });

  it('reports a missing container or package', async () => {
    const noContainer = base();
    delete noContainer['META-INF/container.xml'];
    for (const k of Object.keys(noContainer)) if (k.endsWith('.opf')) delete noContainer[k];
    expect(await code(open(noContainer))).toBe('INVALID_CONTAINER');

    const badContainer = { ...base(), 'META-INF/container.xml': strToU8('<container><rootfiles/></container>') };
    expect(await code(open(badContainer))).toBe('INVALID_CONTAINER');

    const noOpf = base();
    for (const k of Object.keys(noOpf)) if (k.endsWith('.opf')) delete noOpf[k];
    expect(await code(open(noOpf))).toBe('INVALID_PACKAGE');

    const badOpf = base();
    for (const k of Object.keys(badOpf)) if (k.endsWith('.opf')) badOpf[k] = strToU8('<package><metadata/></package>');
    expect(await code(open(badOpf))).toBe('INVALID_PACKAGE');
  });

  const encryption = (algorithm: string) =>
    strToU8(`<?xml version="1.0"?>
<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#">
  <enc:EncryptedData><enc:EncryptionMethod Algorithm="${algorithm}"/>
    <enc:CipherData><enc:CipherReference URI="OEBPS/Text/ch1.xhtml"/></enc:CipherData></enc:EncryptedData>
</encryption>`);

  it('rejects DRM-encrypted content, naming the scheme', async () => {
    const adept = {
      ...base(),
      'META-INF/encryption.xml': encryption('http://www.w3.org/2001/04/xmlenc#aes128-cbc'),
      'META-INF/rights.xml': strToU8('<rights/>'),
    };
    const err = await open(adept).catch((e) => e);
    expect(isEpubError(err, 'DRM_PROTECTED')).toBe(true);
    expect(err.message).toContain('Adobe');

    const lcp = {
      ...base(),
      'META-INF/encryption.xml': encryption('http://www.w3.org/2001/04/xmlenc#aes256-cbc'),
      'META-INF/license.lcpl': strToU8('{}'),
    };
    expect(await code(open(lcp))).toBe('DRM_PROTECTED');
  });

  it('opens books whose only encryption is font obfuscation', async () => {
    for (const alg of ['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC']) {
      expect(await code(open({ ...base(), 'META-INF/encryption.xml': encryption(alg) }))).toBe('opened');
    }
  });

  it('keeps ResourceNotFoundError an EpubError', async () => {
    const book = await open(base());
    const err = await book.getText('nope.xhtml').catch((e) => e);
    expect(err).toBeInstanceOf(ResourceNotFoundError);
    expect(isEpubError(err, 'RESOURCE_NOT_FOUND')).toBe(true);
  });

  it('reports a corrupt chapter as an EpubError', async () => {
    const files = base();
    files['OEBPS/Text/ch2.xhtml'] = strToU8('<html>' + 'compressible text '.repeat(200) + '</html>');
    const zip = zipSync(files, { level: 6 });
    // garble the start of ch2's deflate stream (just after its local header)
    const name = strToU8('OEBPS/Text/ch2.xhtml');
    let at = -1;
    for (let i = 0; i < zip.length - 4 && at < 0; i++) {
      if (zip[i] === 0x50 && zip[i + 1] === 0x4b && zip[i + 2] === 3 && zip[i + 3] === 4 && name.every((c, k) => zip[i + 30 + k] === c)) at = i;
    }
    const data = at + 30 + name.length + (zip[at + 28] | (zip[at + 29] << 8));
    zip.fill(0xff, data, data + 8);
    for (const archiveIndex of ['centralDir', 'unzipFilter'] as const) {
      const book = await Book.open(zip.slice(), { experiments: { archiveIndex } });
      const err = await book.getText('OEBPS/Text/ch2.xhtml').catch((e) => e);
      expect([archiveIndex, isEpubError(err, 'INVALID_ARCHIVE')]).toEqual([archiveIndex, true]);
    }
  });

  it('lets go of the file when it is destroyed', async () => {
    const book = await Book.open(makeEpub({ version: '3.0', withNav: true }));
    const { href } = book.spine.first()!;
    expect(await book.getText(href)).toContain('<');
    book.destroy();
    expect((book.resources as unknown as { data: Uint8Array }).data).toHaveLength(0);
    await expect(book.getText(href)).rejects.toMatchObject({ code: 'BOOK_CLOSED' });
    await expect(book.getBytes(href)).rejects.toMatchObject({ code: 'BOOK_CLOSED' });
    book.destroy(); // twice is fine
  });
});
