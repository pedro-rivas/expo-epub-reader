#!/usr/bin/env node
/**
 * Builds example/assets/samples/webfonts.epub: a short book whose embedded fonts are only
 * WOFF2 (open with publisher fonts on).
 *
 *   - Playfair Display (regular, italic, bold) for the text and headings
 *   - Caveat, a handwriting font, for a note
 *   - a face listing a missing file first, then its WOFF2 (the next source is used)
 *
 * Fonts: Fontsource 5.3.1, SIL Open Font License 1.1 (example/scripts/fonts, licences
 * included in the book). Text: Lewis Carroll, "Alice's Adventures in Wonderland" (1865,
 * public domain).
 *
 * Run from the repo root: node example/scripts/make-webfonts-sample.mjs
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, '../../package.json')); // fflate is a library dependency
const { strToU8, zipSync } = require('fflate');
const font = (name) => new Uint8Array(readFileSync(join(here, 'fonts', name)));

const css = `
@font-face { font-family: "Playfair Display"; src: url(fonts/playfair-display-latin-400-normal.woff2) format("woff2"); }
@font-face { font-family: "Playfair Display"; font-style: italic; src: url(fonts/playfair-display-latin-400-italic.woff2) format("woff2"); }
@font-face { font-family: "Playfair Display"; font-weight: bold; src: url(fonts/playfair-display-latin-700-normal.woff2) format("woff2"); }
@font-face { font-family: "Caveat"; src: url(fonts/missing.ttf) format("truetype"), url(fonts/caveat-latin-400-normal.woff2) format("woff2"); }
body { font-family: "Playfair Display", serif; }
h1, h2 { font-weight: bold; }
p { margin: 0.4em 0; text-indent: 1em; }
.note { font-family: "Caveat", cursive; font-size: 1.4em; text-indent: 0; margin: 1em 0; }
.plain { font-family: serif; }
`;

const xhtml = (title, body) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en" xml:lang="en">
<head><title>${title}</title><link rel="stylesheet" href="style.css"/></head>
<body>
${body}
</body>
</html>`;

const ch1 = xhtml(
  'Down the Rabbit-Hole',
  `<h1>Down the Rabbit-Hole</h1>
<p>Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do: once or twice she had peeped into the book her sister was reading, but it had no pictures or conversations in it, <em>“and what is the use of a book,”</em> thought Alice <em>“without pictures or conversations?”</em></p>
<p class="note">This note is set in Caveat, a handwriting font. Its first source is missing, so the reader uses the WOFF2 one after it.</p>
<h2>A paragraph in bold</h2>
<p><strong>So she was considering in her own mind (as well as she could, for the hot day made her feel very sleepy and stupid), whether the pleasure of making a daisy-chain would be worth the trouble of getting up and picking the daisies, when suddenly a White Rabbit with pink eyes ran close by her.</strong></p>
<p class="plain">This paragraph asks for the reader’s own serif font, for comparison: there was nothing so very remarkable in that; nor did Alice think it so very much out of the way to hear the Rabbit say to itself, “Oh dear! Oh dear! I shall be late!”</p>`,
);

const nav = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head><title>Contents</title></head>
<body><nav epub:type="toc"><ol><li><a href="ch1.xhtml">Down the Rabbit-Hole</a></li></ol></nav></body>
</html>`;

const fonts = ['playfair-display-latin-400-normal.woff2', 'playfair-display-latin-400-italic.woff2', 'playfair-display-latin-700-normal.woff2', 'caveat-latin-400-normal.woff2'];

const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="id">urn:uuid:5e1f7a20-webfonts-sample</dc:identifier>
    <dc:title>Web Font Samples</dc:title>
    <dc:creator>expo-epub-reader</dc:creator>
    <dc:language>en</dc:language>
    <meta property="dcterms:modified">2026-12-07T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="css" href="style.css" media-type="text/css"/>
${fonts.map((f, i) => `    <item id="font${i}" href="fonts/${f}" media-type="font/woff2"/>`).join('\n')}
  </manifest>
  <spine>
    <itemref idref="ch1"/>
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
  'OEBPS/style.css': strToU8(css),
  'OEBPS/fonts/OFL-PlayfairDisplay.txt': font('OFL-PlayfairDisplay.txt'),
  'OEBPS/fonts/OFL-Caveat.txt': font('OFL-Caveat.txt'),
};
for (const f of fonts) files[`OEBPS/fonts/${f}`] = [font(f), { level: 0 }];

const out = join(here, '../assets/samples/webfonts.epub');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, zipSync(files));
console.log(`wrote ${out}`);
