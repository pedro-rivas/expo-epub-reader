#!/usr/bin/env node
/**
 * Builds example/assets/samples/footnotes.epub: a short original text exercising the
 * three common footnote markups, for trying footnote popups.
 *
 *   1. EPUB 3: <a epub:type="noteref"> → <aside epub:type="footnote"> in the same file
 *   2. EPUB 3 endnotes: noteref → <li epub:type="endnote"> in notes.xhtml, with a ↩ backlink
 *   3. No semantics (Calibre/Gutenberg style): <sup><a href="notes.xhtml#fn3">3</a></sup>
 *      → <p id="fn3"><a href="ch2.xhtml#r3">3</a>. Note text</p>
 *
 * Run from the repo root: node example/scripts/make-footnotes-sample.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, '../../package.json')); // fflate is a library dependency
const { strToU8, zipSync } = require('fflate');

const xhtml = (title, body) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en">
<head><title>${title}</title><link rel="stylesheet" href="style.css"/></head>
<body>
${body}
</body>
</html>`;

const para = (s) => `<p>${s}</p>`;
const filler = [
  'The harbour was quiet that morning, and the lamps along the quay were still burning long after the sky had turned grey.',
  'Nobody in the town could say when the lighthouse had last been painted; everyone agreed it had once been red.',
  'The ferry left at nine, or at a quarter past if the captain had stopped to talk, which he usually had.',
  'In the bakery the first loaves came out of the oven, and the smell drifted down the steps to the water.',
];

const ch1 = xhtml(
  'One',
  `<section epub:type="chapter">
<h1>I. The Harbour</h1>
${para(`Mara kept a notebook of every ship that entered the harbour,<a epub:type="noteref" href="#fn1" id="r1"><sup>1</sup></a> though she never told anyone why.`)}
<aside epub:type="footnote" id="fn1"><p>She started the notebook at nine years old; the first entry is a fishing boat named <i>Patience</i>.</p></aside>
${filler.map(para).join('\n')}
${para(`Her grandfather said the old customs house still kept its ledgers in the cellar,<a epub:type="noteref" href="notes.xhtml#n2" id="r2"><sup>2</sup></a> and that one day she should read them.`)}
${filler.slice().reverse().map(para).join('\n')}
</section>`,
);

const ch2 = xhtml(
  'Two',
  `<section>
<h1>II. The Ledgers</h1>
${para(`The cellar door was not locked. The ledgers were stacked by year, the oldest bound in green cloth<sup><a href="notes.xhtml#fn3" id="r3">3</a></sup> and tied with string.`)}
${filler.map(para).join('\n')}
${para(`On the last page of the oldest ledger someone had drawn a small red lighthouse.`)}
</section>`,
);

const notes = xhtml(
  'Notes',
  `<section epub:type="endnotes">
<h1>Notes</h1>
<ol>
<li epub:type="endnote" id="n2"><p>The customs house closed in 1911. Its ledgers record every cargo landed in the town for sixty years. <a epub:type="backlink" href="ch1.xhtml#r2">↩</a></p></li>
</ol>
<p id="fn3"><a href="ch2.xhtml#r3">3</a>. Green cloth was used for the harbour accounts; the town's own records were bound in brown.</p>
</section>`,
);

const nav = xhtml(
  'Contents',
  `<nav epub:type="toc"><h1>Contents</h1><ol>
<li><a href="ch1.xhtml">I. The Harbour</a></li>
<li><a href="ch2.xhtml">II. The Ledgers</a></li>
<li><a href="notes.xhtml">Notes</a></li>
</ol></nav>`,
);

const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="id">urn:uuid:5f0c8a1e-footnote-sample</dc:identifier>
    <dc:title>Footnote Samples</dc:title>
    <dc:creator>expo-epub-reader</dc:creator>
    <dc:language>en</dc:language>
    <meta property="dcterms:modified">2026-12-06T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch2" href="ch2.xhtml" media-type="application/xhtml+xml"/>
    <item id="notes" href="notes.xhtml" media-type="application/xhtml+xml"/>
    <item id="css" href="style.css" media-type="text/css"/>
  </manifest>
  <spine>
    <itemref idref="ch1"/>
    <itemref idref="ch2"/>
    <itemref idref="notes"/>
  </spine>
</package>`;

const files = {
  mimetype: [strToU8('application/epub+zip'), { level: 0 }],
  'META-INF/container.xml': strToU8(`<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`),
  'OEBPS/content.opf': strToU8(opf),
  'OEBPS/nav.xhtml': strToU8(nav),
  'OEBPS/ch1.xhtml': strToU8(ch1),
  'OEBPS/ch2.xhtml': strToU8(ch2),
  'OEBPS/notes.xhtml': strToU8(notes),
  'OEBPS/style.css': strToU8('h1 { text-align: center; } aside { font-size: 0.9em; }'),
};

const out = join(here, '../assets/samples/footnotes.epub');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, zipSync(files));
console.log(`wrote ${out}`);
