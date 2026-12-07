#!/usr/bin/env node
/**
 * Builds example/assets/samples/floats.epub: a short book exercising drop caps and floats.
 *
 *   1. a drop cap from `::first-letter { float: left }` (the usual publisher CSS)
 *   2. a drop cap from a floated <span>, with an opening quote
 *   3. a picture floated right and one floated left, with text wrapping beside them
 *   4. a floated picture with a caption under it
 *   5. pictures floated left and right, side by side, and a paragraph that clears them
 *
 * Run from the repo root: node example/scripts/make-floats-sample.mjs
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

const css = `
h1 { text-align: center; }
p { text-indent: 1.2em; margin: 0; }
p.first { text-indent: 0; margin-top: 1em; }
p.first::first-letter { float: left; font-size: 3.6em; line-height: 0.8; margin-right: 0.08em; }
span.dropcap { float: left; font-size: 3em; line-height: 0.85; }
.right { float: right; width: 35%; margin-left: 1em; }
.left { float: left; width: 30%; margin-right: 1em; }
.figure { float: left; width: 40%; margin-right: 1em; }
.pair-left { float: left; width: 22%; }
.pair-right { float: right; width: 28%; }
.clear { clear: both; text-indent: 0; margin-top: 1em; font-style: italic; }
p.caption { text-indent: 0; text-align: center; font-size: 85%; font-style: italic; }
`;

const lighthouse = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 200" width="120" height="200">
  <rect width="120" height="200" fill="#dfe9f3"/>
  <path d="M0 170 Q30 160 60 170 T120 170 V200 H0 Z" fill="#7aa0c4"/>
  <polygon points="45,60 75,60 82,170 38,170" fill="#f4f1ea" stroke="#333" stroke-width="2"/>
  <rect x="44" y="95" width="34" height="14" fill="#c0392b"/><rect x="41" y="135" width="40" height="14" fill="#c0392b"/>
  <rect x="48" y="40" width="24" height="20" fill="#f7d774" stroke="#333" stroke-width="2"/>
  <polygon points="44,40 60,24 76,40" fill="#333"/>
</svg>`;

const boat = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120" width="160" height="120">
  <rect width="160" height="120" fill="#eef4f7"/>
  <path d="M0 95 Q40 85 80 95 T160 95 V120 H0 Z" fill="#7aa0c4"/>
  <path d="M30 80 H130 L115 98 H45 Z" fill="#8e5b3c"/>
  <path d="M80 20 V80 M80 22 L120 72 H80 M78 30 L45 72 H78" fill="#fdfdfd" stroke="#333" stroke-width="2"/>
</svg>`;

const prose = [
  'The keeper climbed the hundred and twelve steps every evening at dusk, a can of paraffin in one hand and a rag in the other, counting each step aloud because the counting kept the wind out of his head.',
  'From the gallery he could see the whole of the sound: the ferry tied up for the night, the lights of the village strung along the shore, and beyond them the long dark shoulder of the island where nobody had lived since the war.',
  'On clear nights the beam reached twenty miles. On nights like this one, with the rain coming sideways off the sea, it reached hardly past the rocks, and he wound the clockwork with more care than usual, as if care could push the light further.',
  'He kept a log, as the board required, and in the margins of the log he kept another one that the board knew nothing about: the birds that struck the glass, the ships that passed without a name, the evenings the island seemed to show a light of its own.',
];

const ch1 = xhtml(
  'Drop caps',
  `<h1>Drop Caps</h1>
<p class="first">${prose[0]}</p>
<p>${prose[1]}</p>
<p class="first"><span class="dropcap">“W</span>e shall have weather,” said the ferryman, and he was right, as he usually was about the weather and seldom about anything else. ${prose[2]}</p>
<p>${prose[3]}</p>`,
);

const ch2 = xhtml(
  'Floats',
  `<h1>Floats</h1>
<img class="right" src="lighthouse.svg" alt="A lighthouse"/>
<p>${prose[0]} ${prose[1]}</p>
<p>${prose[2]}</p>
<div class="left"><img src="boat.svg" alt="A sailing boat"/></div>
<p>${prose[3]} ${prose[0]}</p>
<p>${prose[1]}</p>
<div class="figure"><img src="boat.svg" alt="The ferry"/><p class="caption">The ferry at its mooring, with a caption under it</p></div>
<p>${prose[2]} ${prose[3]}</p>`,
);

const ch3 = xhtml(
  'Side by side',
  `<h1>Side by Side</h1>
<img class="pair-left" src="lighthouse.svg" alt="A lighthouse"/>
<img class="pair-right" src="boat.svg" alt="A sailing boat"/>
<p>${prose[1]} ${prose[2]}</p>
<p>${prose[3]}</p>
<p class="clear">This paragraph clears both pictures (clear: both) and starts below them.</p>
<p>${prose[0]}</p>`,
);

const nav = xhtml(
  'Contents',
  '<nav epub:type="toc"><h1>Contents</h1><ol><li><a href="ch1.xhtml">Drop caps</a></li><li><a href="ch2.xhtml">Floats</a></li><li><a href="ch3.xhtml">Side by side</a></li></ol></nav>',
);

const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="id">urn:uuid:4d2e8a17-floats-sample</dc:identifier>
    <dc:title>Drop Caps and Floats</dc:title>
    <dc:creator>expo-epub-reader</dc:creator>
    <dc:language>en</dc:language>
    <meta property="dcterms:modified">2026-12-07T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch2" href="ch2.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch3" href="ch3.xhtml" media-type="application/xhtml+xml"/>
    <item id="css" href="style.css" media-type="text/css"/>
    <item id="lighthouse" href="lighthouse.svg" media-type="image/svg+xml"/>
    <item id="boat" href="boat.svg" media-type="image/svg+xml"/>
  </manifest>
  <spine>
    <itemref idref="ch1"/>
    <itemref idref="ch2"/>
    <itemref idref="ch3"/>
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
  'OEBPS/ch3.xhtml': strToU8(ch3),
  'OEBPS/style.css': strToU8(css),
  'OEBPS/lighthouse.svg': strToU8(lighthouse),
  'OEBPS/boat.svg': strToU8(boat),
};

const out = join(here, '../assets/samples/floats.epub');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, zipSync(files));
console.log(`wrote ${out}`);
