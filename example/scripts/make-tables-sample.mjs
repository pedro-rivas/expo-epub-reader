#!/usr/bin/env node
/**
 * Builds example/assets/samples/tables.epub: a short book exercising tables.
 *
 *   1. a bordered timetable with a <thead>, long enough to continue on another page
 *   2. a borderless table whose first row is <th> cells (the header rule)
 *   3. colspan and rowspan, a caption, links and several paragraphs in a cell
 *   4. a wide table that has to squeeze into a phone's width
 *
 * Run from the repo root: node example/scripts/make-tables-sample.mjs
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

const ports = ['Kirkwall', 'Stromness', 'Lerwick', 'Scrabster', 'Aberdeen', 'Ullapool', 'Stornoway', 'Oban', 'Mallaig', 'Tobermory', 'Castlebay', 'Lochboisdale'];
const timetable = ports
  .flatMap((port, i) => [
    `<tr><td>${port}</td><td>${String(6 + (i % 5)).padStart(2, '0')}:${i % 2 ? '30' : '05'}</td><td>${i % 3 ? 'Daily' : 'Weekdays only, weather permitting'}</td></tr>`,
    `<tr><td>${port} (return)</td><td>${String(14 + (i % 4)).padStart(2, '0')}:${i % 2 ? '15' : '45'}</td><td>${i % 4 ? 'Daily' : 'Not on public holidays'}</td></tr>`,
  ])
  .join('\n');

const ch1 = xhtml(
  'Tables',
  `<h1>Tables</h1>
<p>A bordered timetable with a header row. It continues on the next page, where the header row is repeated.</p>
<table border="1">
  <thead><tr><th>Port</th><th>Departs</th><th>Notes</th></tr></thead>
  <tbody>
${timetable}
  </tbody>
</table>
<p>A table without borders, headed by a row of <code>th</code> cells:</p>
<table>
  <tr><th>Tide</th><th>Height</th></tr>
  <tr><td>High water</td><td>3.4 m</td></tr>
  <tr><td>Low water</td><td>0.6 m</td></tr>
</table>
<p>Spanning cells, a caption, a link and two paragraphs in one cell:</p>
<table border="1">
  <caption>Crossings this week</caption>
  <tr><th>Day</th><th>Morning</th><th>Evening</th></tr>
  <tr><td rowspan="2">Monday<br/>and Tuesday</td><td>Calm</td><td>Fog</td></tr>
  <tr><td colspan="2"><p>Gale warning.</p><p>See <a href="ch2.xhtml#notes">the notes</a>.</p></td></tr>
  <tr><td>Friday</td><td colspan="2">No crossings</td></tr>
</table>
<p>A wide table that has to squeeze into the page:</p>
<table border="1">
  <tr><th>Boat</th><th>Built</th><th>Length</th><th>Beam</th><th>Draught</th><th>Crew</th><th>Passengers</th></tr>
  <tr><td>Hamnavoe</td><td>2002</td><td>112 m</td><td>19 m</td><td>4.3 m</td><td>36</td><td>600</td></tr>
  <tr><td>Hjaltland</td><td>2002</td><td>125 m</td><td>19 m</td><td>5.5 m</td><td>40</td><td>600</td></tr>
</table>
<p>The end of the tables.</p>`,
);

const ch2 = xhtml(
  'Notes',
  `<h1 id="notes">Notes</h1><p>Gale warnings are issued by the coastguard. Crossings resume when the wind drops below force seven.</p>`,
);

const nav = xhtml(
  'Contents',
  '<nav epub:type="toc"><h1>Contents</h1><ol><li><a href="ch1.xhtml">Tables</a></li><li><a href="ch2.xhtml">Notes</a></li></ol></nav>',
);

const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="id">urn:uuid:9b1f2c58-tables-sample</dc:identifier>
    <dc:title>Table Samples</dc:title>
    <dc:creator>expo-epub-reader</dc:creator>
    <dc:language>en</dc:language>
    <meta property="dcterms:modified">2026-12-06T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch2" href="ch2.xhtml" media-type="application/xhtml+xml"/>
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
  'OEBPS/style.css': strToU8('h1 { text-align: center; }'),
};

const out = join(here, '../assets/samples/tables.epub');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, zipSync(files));
console.log(`wrote ${out}`);
