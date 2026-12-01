/** Builds small in-memory EPUBs for tests. */
import { strToU8, zipSync, type Zippable } from 'fflate';

export interface FixtureOptions {
  version: '2.0' | '3.0';
  opfDir?: string; // e.g. 'OEBPS'
  withNav?: boolean;
  withNcx?: boolean;
  navProperties?: string; // e.g. 'nav scripted'
  coverStyle?: 'epub3' | 'epub2-meta' | 'none';
  encodedHref?: boolean; // chapter file name with a space, referenced percent-encoded
  nonLinear?: boolean;
  pageList?: boolean;
}

const PNG_1x1 = Uint8Array.from([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21,
  196, 137, 0, 0, 0, 13, 73, 68, 65, 84, 120, 156, 99, 248, 15, 4, 0, 9, 251, 3, 253, 227, 85, 242, 156, 0, 0, 0, 0,
  73, 69, 78, 68, 174, 66, 96, 130,
]);

export function chapterXhtml(title: string, body: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head><title>${title}</title><link rel="stylesheet" href="../Styles/style.css"/></head>
<body>${body}</body>
</html>`;
}

export function makeEpub(opts: FixtureOptions): Uint8Array {
  const dir = opts.opfDir ?? 'OEBPS';
  const p = (f: string) => (dir ? `${dir}/${f}` : f);
  const ch2File = opts.encodedHref ? 'Text/chapter two.xhtml' : 'Text/ch2.xhtml';
  const ch2Href = opts.encodedHref ? 'Text/chapter%20two.xhtml' : 'Text/ch2.xhtml';
  const navProps = opts.navProperties ?? 'nav';
  const cover = opts.coverStyle ?? 'epub3';

  const manifest = [
    `<item id="ch1" href="Text/ch1.xhtml" media-type="application/xhtml+xml"/>`,
    `<item id="ch2" href="${ch2Href}" media-type="application/xhtml+xml"/>`,
    `<item id="notes" href="Text/notes.xhtml" media-type="application/xhtml+xml"/>`,
    `<item id="css" href="Styles/style.css" media-type="text/css"/>`,
    cover !== 'none'
      ? `<item id="cover-img" href="Images/cover.png" media-type="image/png"${cover === 'epub3' ? ' properties="cover-image"' : ''}/>`
      : '',
    opts.withNav ? `<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="${navProps}"/>` : '',
    opts.withNcx ? `<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>` : '',
  ].join('\n    ');

  const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="${opts.version}" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
    <dc:title>Test Book</dc:title>
    <dc:creator>Ada Lovelace</dc:creator>
    <dc:creator>Charles Babbage</dc:creator>
    <dc:language>en</dc:language>
    <dc:identifier id="bookid">urn:uuid:1234</dc:identifier>
    <dc:publisher>Fixture Press</dc:publisher>
    <dc:subject>Testing</dc:subject>
    ${cover === 'epub2-meta' ? '<meta name="cover" content="cover-img"/>' : ''}
    ${opts.version === '3.0' ? '<meta property="dcterms:modified">2026-01-01T00:00:00Z</meta>' : ''}
  </metadata>
  <manifest>
    ${manifest}
  </manifest>
  <spine${opts.withNcx ? ' toc="ncx"' : ''} page-progression-direction="ltr">
    <itemref idref="ch1"/>
    <itemref idref="ch2"/>
    <itemref idref="notes"${opts.nonLinear ? ' linear="no"' : ''}/>
  </spine>
</package>`;

  const nav = `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head><title>Nav</title></head>
<body>
  <nav epub:type="toc"><h1>Contents</h1>
    <ol>
      <li><a href="Text/ch1.xhtml">Chapter One</a>
        <ol><li><a href="Text/ch1.xhtml#s2">Section 1.2</a></li></ol>
      </li>
      <li><a href="${ch2Href}">Chapter Two</a></li>
    </ol>
  </nav>
  <nav epub:type="landmarks"><ol><li><a epub:type="bodymatter" href="Text/ch1.xhtml">Start</a></li></ol></nav>
  ${
    opts.pageList
      ? `<nav epub:type="page-list"><ol><li><a href="Text/ch1.xhtml#p1">1</a></li><li><a href="${ch2Href}#p2">2</a></li></ol></nav>`
      : ''
  }
</body></html>`;

  const ncx = `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head><meta name="dtb:uid" content="urn:uuid:1234"/></head>
  <docTitle><text>Test Book</text></docTitle>
  <navMap>
    <navPoint id="np1" playOrder="1"><navLabel><text>Chapter One</text></navLabel><content src="Text/ch1.xhtml"/>
      <navPoint id="np1a" playOrder="2"><navLabel><text>Section 1.2</text></navLabel><content src="Text/ch1.xhtml#s2"/></navPoint>
    </navPoint>
    <navPoint id="np2" playOrder="3"><navLabel><text>Chapter Two</text></navLabel><content src="${ch2Href}"/></navPoint>
  </navMap>
  ${
    opts.pageList
      ? `<pageList><pageTarget id="pg1" type="normal" value="1"><navLabel><text>1</text></navLabel><content src="Text/ch1.xhtml#p1"/></pageTarget></pageList>`
      : ''
  }
</ncx>`;

  const files: Zippable = {
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8(`<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="${p('content.opf')}" media-type="application/oebps-package+xml"/></rootfiles>
</container>`),
    [p('content.opf')]: strToU8(opf),
    [p('Text/ch1.xhtml')]: strToU8(
      chapterXhtml(
        'One',
        `<h1 id="top">Chapter One</h1>
<p id="p1">It was a <em>dark</em> and <strong>stormy</strong> night.</p>
<p>Second paragraph with a <a href="ch2.xhtml#start">link</a> and a needle.</p>
<h2 id="s2">Section 1.2</h2>
<p>Another needle in the haystack. &amp; entities&#160;work.</p>
<img src="../Images/cover.png" alt="cover"/>`,
      ),
    ),
    [p(ch2File)]: strToU8(chapterXhtml('Two', `<h1 id="start">Chapter Two</h1><p id="p2">The end.</p>`)),
    [p('Text/notes.xhtml')]: strToU8(chapterXhtml('Notes', `<p>Notes</p>`)),
    [p('Styles/style.css')]: strToU8('p { text-indent: 1em; }'),
  };
  if (cover !== 'none') files[p('Images/cover.png')] = PNG_1x1;
  if (opts.withNav) files[p('nav.xhtml')] = strToU8(nav);
  if (opts.withNcx) files[p('toc.ncx')] = strToU8(ncx);
  return zipSync(files);
}
