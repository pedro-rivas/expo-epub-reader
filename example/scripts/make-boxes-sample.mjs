#!/usr/bin/env node
/**
 * Builds example/assets/samples/boxes.epub: a short book for CSS borders and backgrounds.
 *
 *   1. Boxes: a heading underlined by its border, a note with a border and background, a
 *      pull quote with a left border, a code block, rounded, double and dotted boxes, and a
 *      box inside a box
 *   2. A long sidebar: a box that crosses a page break (open at the break), with a picture
 *      floated inside it
 *
 * Text: Lewis Carroll, "Alice's Adventures in Wonderland" (1865, public domain).
 *
 * Run from the repo root: node example/scripts/make-boxes-sample.mjs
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
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en" xml:lang="en">
<head><title>${title}</title><link rel="stylesheet" href="style.css"/></head>
<body>
${body}
</body>
</html>`;

const alice = [
  'Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do: once or twice she had peeped into the book her sister was reading, but it had no pictures or conversations in it, “and what is the use of a book,” thought Alice “without pictures or conversations?”',
  'So she was considering in her own mind (as well as she could, for the hot day made her feel very sleepy and stupid), whether the pleasure of making a daisy-chain would be worth the trouble of getting up and picking the daisies, when suddenly a White Rabbit with pink eyes ran close by her.',
  'There was nothing so very remarkable in that; nor did Alice think it so very much out of the way to hear the Rabbit say to itself, “Oh dear! Oh dear! I shall be late!” (when she thought it over afterwards, it occurred to her that she ought to have wondered at this, but at the time it all seemed quite natural).',
  'But when the Rabbit actually took a watch out of its waistcoat-pocket, and looked at it, and then hurried on, Alice started to her feet, for it flashed across her mind that she had never before seen a rabbit with either a waistcoat-pocket, or a watch to take out of it, and burning with curiosity, she ran across the field after it, and fortunately was just in time to see it pop down a large rabbit-hole under the hedge.',
  'In another moment down went Alice after it, never once considering how in the world she was to get out again.',
  'The rabbit-hole went straight on like a tunnel for some way, and then dipped suddenly down, so suddenly that Alice had not a moment to think about stopping herself before she found herself falling down a very deep well.',
  'Either the well was very deep, or she fell very slowly, for she had plenty of time as she went down to look about her and to wonder what was going to happen next. First, she tried to look down and make out what she was coming to, but it was too dark to see anything; then she looked at the sides of the well, and noticed that they were filled with cupboards and book-shelves; here and there she saw maps and pictures hung upon pegs.',
  'She took down a jar from one of the shelves as she passed; it was labelled “ORANGE MARMALADE”, but to her great disappointment it was empty: she did not like to drop the jar for fear of killing somebody underneath, so managed to put it into one of the cupboards as she fell past it.',
];

const css = `
p { margin: 0.4em 0; text-indent: 1em; }
h1 { text-align: center; }
h2 { border-bottom: 1px solid #888; padding-bottom: 0.2em; }
.note { border: 1px solid #b0a070; background: #fff8dc; padding: 0.6em 1em; margin: 1em 0; }
.note h3 { margin: 0 0 0.3em 0; }
.note p { text-indent: 0; }
.pull { border-left: 4px solid #999; padding-left: 1em; margin: 1em 0 1em 0; font-style: italic; }
pre { background: #f2f2f2; border: 1px dashed #aaa; padding: 0.5em 0.8em; }
.rounded { border: 2px solid #2a7a4a; border-radius: 10px; background-color: #eef8ee; padding: 0.8em; margin: 1em 2em; }
.double { border: 5px double #555; padding: 0.5em 1em; text-align: center; }
.dotted { border: 2px dotted #a33; padding: 0.4em 0.8em; }
.outer { border: 1px solid #888; padding: 0.6em; }
.inner { background: #e6eef8; padding: 0.5em; margin-top: 0.5em; }
.sidebar { border: 1px solid #6a5acd; border-left-width: 6px; background: #f3f1ff; padding: 0.5em 1em; margin: 1em 0; }
.sidebar p { text-indent: 0; }
.pic { float: left; width: 5em; margin: 0 0.8em 0.4em 0; }
`;

const rabbit = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
<title>A white rabbit</title>
<circle cx="50" cy="60" r="32" fill="#ddd" stroke="#555" stroke-width="3"/>
<ellipse cx="38" cy="20" rx="8" ry="22" fill="#ddd" stroke="#555" stroke-width="3"/>
<ellipse cx="62" cy="20" rx="8" ry="22" fill="#ddd" stroke="#555" stroke-width="3"/>
<circle cx="40" cy="55" r="4" fill="#c33"/><circle cx="60" cy="55" r="4" fill="#c33"/>
</svg>`;

const ch1 = xhtml(
  'Boxes',
  `<h1>Boxes</h1>
<h2>A heading with a rule under it</h2>
<p>${alice[0]}</p>
<aside class="note">
<h3>Note</h3>
<p>This note has a thin border, a pale background and padding on every side. In a dark theme its background becomes a faint wash of the text colour.</p>
</aside>
<p>${alice[1]}</p>
<blockquote class="pull"><p>“Oh dear! Oh dear! I shall be late!”</p></blockquote>
<pre>curiouser = alice.grow()
while (curiouser) and curiouser</pre>
<div class="rounded"><p>A rounded box, set in from both sides of the page, with a green border and a green background.</p></div>
<div class="double"><p>A double border</p></div>
<p>${alice[2]}</p>
<div class="dotted"><p>A dotted border around a short paragraph.</p></div>
<div class="outer">
<p>A box with a border, holding a paragraph and another box:</p>
<div class="inner"><p>The inner box only has a background, inside the outer box’s padding.</p></div>
</div>
<p>${alice[3]}</p>`,
);

const ch2 = xhtml(
  'A long sidebar',
  `<h1>A long sidebar</h1>
<p>${alice[4]}</p>
<div class="sidebar">
<div class="pic">${rabbit}</div>
${alice.slice(0, 8).map((p) => `<p>${p}</p>`).join('\n')}
</div>
<p>${alice[5]}</p>`,
);

const nav = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head><title>Contents</title></head>
<body>
<nav epub:type="toc"><ol>
<li><a href="ch1.xhtml">Boxes</a></li>
<li><a href="ch2.xhtml">A long sidebar</a></li>
</ol></nav>
</body>
</html>`;

const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="id">urn:uuid:3b9a2f40-boxes-sample</dc:identifier>
    <dc:title>Box Samples</dc:title>
    <dc:creator>expo-epub-reader</dc:creator>
    <dc:language>en</dc:language>
    <meta property="dcterms:modified">2026-12-07T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch2" href="ch2.xhtml" media-type="application/xhtml+xml" properties="svg"/>
    <item id="css" href="style.css" media-type="text/css"/>
  </manifest>
  <spine>
    <itemref idref="ch1"/>
    <itemref idref="ch2"/>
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
  'OEBPS/style.css': strToU8(css),
};

const out = join(here, '../assets/samples/boxes.epub');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, zipSync(files));
console.log(`wrote ${out}`);
