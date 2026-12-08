#!/usr/bin/env node
/**
 * Builds example/assets/samples/vertical.epub: a short book written vertically
 * (`writing-mode: vertical-rl`, `page-progression-direction="rtl"`), for paged reading.
 *
 *   1. a horizontal title page
 *   2. Japanese (the opening of Natsume Sōseki's "I Am a Cat", 1905, public domain), with
 *      Latin words and numbers (sideways), brackets, commas, stops, the long vowel mark and
 *      an ellipsis (vertical forms), a rule and a picture (upright). Ruby (furigana) on
 *      some words, beside the kanji.
 *   3. Chinese (the opening of "Romance of the Three Kingdoms", public domain)
 *
 * Run from the repo root: node example/scripts/make-vertical-sample.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, '../../package.json')); // fflate is a library dependency
const { strToU8, zipSync } = require('fflate');

const xhtml = (title, lang, body, cls = 'vrtl') => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}" xml:lang="${lang}" class="${cls}">
<head><title>${title}</title><link rel="stylesheet" href="style.css"/></head>
<body>
${body}
</body>
</html>`;

const ja = [
  '吾輩は猫である。名前はまだ無い。',
  'どこで生れたかとんと見当がつかぬ。何でも薄暗いじめじめした所でニャーニャー泣いていた事だけは記憶している。吾輩はここで始めて人間というものを見た。しかもあとで聞くとそれは書生という人間中で一番獰悪な種族であったそうだ。',
  '「この時妙なものだと思った感じが今でも残っている。」第一毛をもって装飾されべきはずの顔がつるつるしてまるで薬缶だ。その後猫にもだいぶ逢ったがこんな片輪には一度も出会わした事がない……',
  '（この版は1905年から1906年にかけて『ホトトギス』に連載された。英語の題は I Am a Cat である。）',
  'しかもあとで聞くとそれは書生という人間中で一番獰悪な種族であったそうだ。この書生というのは時々我々を捕えて煮て食うという話である。しかしその当時は何という考もなかったから別段恐しいとも思わなかった。ただ彼の掌に載せられてスーと持ち上げられた時何だかフワフワした感じがあったばかりである。',
];

// ruby (furigana) on some words: the reading set small above (beside, vertically) the kanji
const READINGS = { 吾輩: 'わがはい', 猫: 'ねこ', 名前: 'なまえ', 見当: 'けんとう', 書生: 'しょせい', 獰悪: 'どうあく', 薬缶: 'やかん' };
const rubify = (text) => text.replace(new RegExp(Object.keys(READINGS).join('|'), 'g'), (w) => `<ruby>${w}<rp>（</rp><rt>${READINGS[w]}</rt><rp>）</rp></ruby>`);

const zh = [
  '话说天下大势，分久必合，合久必分。周末七国分争，并入于秦。及秦灭之后，楚、汉分争，又并入于汉。汉朝自高祖斩白蛇而起义，一统天下，后来光武中兴，传至献帝，遂分为三国。',
  '推其致乱之由，殆始于桓、灵二帝。桓帝禁锢善类，崇信宦官。及桓帝崩，灵帝即位，大将军窦武、太傅陈蕃共相辅佐。时有宦官曹节等弄权，窦武、陈蕃谋诛之，机事不密，反为所害，中涓自此愈横。',
  '建宁二年四月望日，帝御温德殿。方升座，殿角狂风骤起，只见一条大青蛇，从梁上飞将下来，蟠于椅上。帝惊倒，左右急救入宫，百官俱奔避。须臾，蛇不见了。忽然大雷大雨，加以冰雹，落到半夜方止，坏却房屋无数。',
];

const cat = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 160" width="120" height="160">
<title>猫</title>
<rect x="0" y="0" width="120" height="160" fill="#f3efe6"/>
<circle cx="60" cy="95" r="40" fill="#555"/>
<polygon points="28,70 36,30 54,60" fill="#555"/><polygon points="92,70 84,30 66,60" fill="#555"/>
<circle cx="46" cy="88" r="6" fill="#ffd34d"/><circle cx="74" cy="88" r="6" fill="#ffd34d"/>
<text x="60" y="152" font-size="14" text-anchor="middle" fill="#333">TOP</text>
</svg>`;

const css = `
html.vrtl { -epub-writing-mode: vertical-rl; -webkit-writing-mode: vertical-rl; writing-mode: vertical-rl; }
p { text-indent: 1em; margin: 0; }
h1 { font-size: 1.4em; margin: 0 0 1em 0; }
.title { text-align: center; margin-top: 30%; }
.title h1 { font-size: 2em; }
`;

const title = xhtml('縦書きの見本', 'ja', `<div class="title"><h1>縦書きの見本</h1><p>Vertical Samples</p></div>`, 'horizontal');
const ch1 = xhtml(
  '吾輩は猫である',
  'ja',
  `<h1>吾輩は猫である</h1>
${ja.slice(0, 4).map((p) => `<p>${rubify(p)}</p>`).join('\n')}
<hr/>
<div>${cat}</div>
<p>${rubify(ja[4])}</p>`,
);
const ch2 = xhtml('三国演义', 'zh', `<h1>三国演义</h1>\n${zh.map((p) => `<p>${p}</p>`).join('\n')}`);

const nav = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head><title>目次</title></head>
<body><nav epub:type="toc"><ol>
<li><a href="title.xhtml">縦書きの見本</a></li>
<li><a href="ch1.xhtml">吾輩は猫である</a></li>
<li><a href="ch2.xhtml">三国演义</a></li>
</ol></nav></body>
</html>`;

const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="id">urn:uuid:9d2c4b10-vertical-sample</dc:identifier>
    <dc:title>Vertical Samples</dc:title>
    <dc:creator>expo-epub-reader</dc:creator>
    <dc:language>ja</dc:language>
    <meta property="dcterms:modified">2026-12-08T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="title" href="title.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml" properties="svg"/>
    <item id="ch2" href="ch2.xhtml" media-type="application/xhtml+xml"/>
    <item id="css" href="style.css" media-type="text/css"/>
  </manifest>
  <spine page-progression-direction="rtl">
    <itemref idref="title"/>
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
  'OEBPS/title.xhtml': strToU8(title),
  'OEBPS/ch1.xhtml': strToU8(ch1),
  'OEBPS/ch2.xhtml': strToU8(ch2),
  'OEBPS/style.css': strToU8(css),
};

const out = join(here, '../assets/samples/vertical.epub');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, zipSync(files));
console.log(`wrote ${out}`);
