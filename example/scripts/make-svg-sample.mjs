#!/usr/bin/env node
/**
 * Builds example/assets/samples/svg.epub: a short book exercising SVG images.
 *
 *   1. <img src="images/chart.svg">: an SVG file with shapes and text (a bar chart)
 *   2. an inline <svg> drawing in the chapter (a compass rose)
 *   3. an SVG file that references a PNG (<image href="dot.png">): needs the PNG as an asset
 *   4. an <svg> that only frames a PNG (the cover-page pattern): shown as that PNG
 *
 * Run from the repo root: node example/scripts/make-svg-sample.mjs
 */
import { Buffer } from 'node:buffer';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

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

// ---- a small PNG (64×64, orange disc on light blue), without dependencies ----------------
function png(width, height, pixel) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 'ascii');
    data.copy(out, 8);
    out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter: none
    for (let x = 0; x < width; x++) raw.set(pixel(x, y), y * (width * 4 + 1) + 1 + x * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const dot = png(64, 64, (x, y) => ((x - 31.5) ** 2 + (y - 31.5) ** 2 < 26 ** 2 ? [232, 120, 40, 255] : [214, 230, 245, 255]));

// ---- SVG files --------------------------------------------------------------------------
const bars = [
  ['Mon', 42],
  ['Tue', 65],
  ['Wed', 30],
  ['Thu', 80],
  ['Fri', 55],
];
const chart = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="400" height="240" viewBox="0 0 400 240">
  <rect width="400" height="240" fill="#f7f4ec"/>
  <text x="200" y="26" font-family="sans-serif" font-size="16" text-anchor="middle" fill="#333">Boats in the harbour</text>
  <line x1="40" y1="200" x2="380" y2="200" stroke="#555" stroke-width="2"/>
  <line x1="40" y1="40" x2="40" y2="200" stroke="#555" stroke-width="2"/>
  ${bars
    .map(
      ([day, n], i) => `<rect x="${60 + i * 64}" y="${200 - n * 1.8}" width="40" height="${n * 1.8}" fill="${i % 2 ? '#3a7ca5' : '#16425b'}"/>
  <text x="${80 + i * 64}" y="220" font-family="sans-serif" font-size="13" text-anchor="middle" fill="#333">${day}</text>`,
    )
    .join('\n  ')}
</svg>`;

const badge = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="160" height="160" viewBox="0 0 160 160">
  <rect x="4" y="4" width="152" height="152" rx="24" fill="none" stroke="#16425b" stroke-width="8"/>
  <image x="48" y="48" width="64" height="64" xlink:href="dot.png"/>
</svg>`;

// an inline drawing: a compass rose
const compass = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="-100 -100 200 200">
  <title>A compass rose</title>
  <circle r="90" fill="#fff" stroke="#16425b" stroke-width="4"/>
  <polygon points="0,-80 14,0 0,80 -14,0" fill="#c0392b"/>
  <polygon points="-80,0 0,14 80,0 0,-14" fill="#16425b"/>
  <circle r="8" fill="#f7f4ec" stroke="#333" stroke-width="2"/>
  <text x="24" y="-62" font-family="serif" font-size="20" font-weight="bold" fill="#c0392b">N</text>
</svg>`;

// ---- chapter --------------------------------------------------------------------------------
const para = (s) => `<p>${s}</p>`;
const ch1 = xhtml(
  'SVG images',
  `<h1>SVG images</h1>
${para('An SVG file in an <code>img</code> element, with shapes and text:')}
<img src="images/chart.svg" alt="A bar chart of boats in the harbour"/>
${para('An inline SVG drawing, part of the chapter itself:')}
<div class="figure">${compass}</div>
${para('An SVG file that draws a PNG inside a frame:')}
<img src="images/badge.svg" alt="A badge"/>
${para('An SVG that only frames a picture, as cover pages often do:')}
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="100%" viewBox="0 0 64 64"><image width="64" height="64" xlink:href="images/dot.png"/></svg>
${para('The end.')}`,
);

const nav = xhtml('Contents', '<nav epub:type="toc"><h1>Contents</h1><ol><li><a href="ch1.xhtml">SVG images</a></li></ol></nav>');

const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="id">urn:uuid:5e0f7f43-2b3e-4c55-9b6a-svg-sample</dc:identifier>
    <dc:title>SVG Samples</dc:title>
    <dc:creator>expo-epub-reader</dc:creator>
    <dc:language>en</dc:language>
    <meta property="dcterms:modified">2026-12-06T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml" properties="svg"/>
    <item id="chart" href="images/chart.svg" media-type="image/svg+xml"/>
    <item id="badge" href="images/badge.svg" media-type="image/svg+xml"/>
    <item id="dot" href="images/dot.png" media-type="image/png"/>
    <item id="css" href="style.css" media-type="text/css"/>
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
  'OEBPS/images/chart.svg': strToU8(chart),
  'OEBPS/images/badge.svg': strToU8(badge),
  'OEBPS/images/dot.png': new Uint8Array(dot),
  'OEBPS/style.css': strToU8('h1 { text-align: center; } .figure { text-align: center; }'),
};

const out = join(here, '../assets/samples/svg.epub');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, zipSync(files));
console.log(`wrote ${out}`);
