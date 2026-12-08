#!/usr/bin/env node
/**
 * Builds example/assets/samples/cjk.epub: a short book for Chinese, Japanese and Korean
 * line breaking.
 *
 *   1. Japanese (the opening of Natsume Sōseki's "I Am a Cat", 1905, public domain): no line
 *      may start with 。、」 small kana or ー, nor end with 「
 *      with ruby (furigana) over some words
 *   2. Chinese (the opening of "Romance of the Three Kingdoms", public domain)
 *   3. Korean with `word-break: keep-all` (lines break between words), then without it
 *
 * Run from the repo root: node example/scripts/make-cjk-sample.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, '../../package.json')); // fflate is a library dependency
const { strToU8, zipSync } = require('fflate');

const xhtml = (title, lang, body) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}" xml:lang="${lang}">
<head><title>${title}</title><link rel="stylesheet" href="style.css"/></head>
<body>
${body}
</body>
</html>`;

const ja = [
  '吾輩は猫である。名前はまだ無い。',
  'どこで生れたかとんと見当がつかぬ。何でも薄暗いじめじめした所でニャーニャー泣いていた事だけは記憶している。吾輩はここで始めて人間というものを見た。しかもあとで聞くとそれは書生という人間中で一番獰悪な種族であったそうだ。この書生というのは時々我々を捕えて煮て食うという話である。',
  'しかしその当時は何という考もなかったから別段恐しいとも思わなかった。ただ彼の掌に載せられてスーと持ち上げられた時何だかフワフワした感じがあったばかりである。掌の上で少し落ちついて書生の顔を見たのがいわゆる人間というものの見始であろう。',
  '「この時妙なものだと思った感じが今でも残っている。」第一毛をもって装飾されべきはずの顔がつるつるしてまるで薬缶だ。その後猫にもだいぶ逢ったがこんな片輪には一度も出会わした事がない。のみならず顔の真中があまりに突起している。そうしてその穴の中から時々ぷうぷうと煙を吹く。どうも咽せぽくて実に弱った。これが人間の飲む煙草というものである事はようやくこの頃知った。',
];

// ruby (furigana) on some words: the reading set small above (beside, vertically) the kanji
const READINGS = { 吾輩: 'わがはい', 猫: 'ねこ', 名前: 'なまえ', 見当: 'けんとう', 書生: 'しょせい', 獰悪: 'どうあく', 薬缶: 'やかん' };
const rubify = (text) => text.replace(new RegExp(Object.keys(READINGS).join('|'), 'g'), (w) => `<ruby>${w}<rp>（</rp><rt>${READINGS[w]}</rt><rp>）</rp></ruby>`);

const zh = [
  '话说天下大势，分久必合，合久必分。周末七国分争，并入于秦。及秦灭之后，楚、汉分争，又并入于汉。汉朝自高祖斩白蛇而起义，一统天下，后来光武中兴，传至献帝，遂分为三国。',
  '推其致乱之由，殆始于桓、灵二帝。桓帝禁锢善类，崇信宦官。及桓帝崩，灵帝即位，大将军窦武、太傅陈蕃共相辅佐。时有宦官曹节等弄权，窦武、陈蕃谋诛之，机事不密，反为所害，中涓自此愈横。',
  '建宁二年四月望日，帝御温德殿。方升座，殿角狂风骤起，只见一条大青蛇，从梁上飞将下来，蟠于椅上。帝惊倒，左右急救入宫，百官俱奔避。须臾，蛇不见了。忽然大雷大雨，加以冰雹，落到半夜方止，坏却房屋无数。',
];

// (written for this sample)
const ko = [
  '바닷가 작은 마을에는 오래된 등대가 하나 있었다. 등대지기는 매일 저녁 해가 지면 백열두 개의 계단을 올라가 불을 밝혔다. 바람이 거센 밤에도, 비가 옆으로 들이치는 밤에도 그는 한 번도 거르지 않았다.',
  '맑은 밤이면 등대의 불빛은 이십 마일 밖까지 닿았다. 그러나 오늘처럼 비바람이 몰아치는 밤에는 바위 너머로도 잘 보이지 않았고, 그는 평소보다 더 정성스럽게 태엽을 감았다. 마치 정성이 불빛을 더 멀리 보내 줄 수 있다는 듯이.',
];

const css = `
p { text-indent: 1em; margin: 0.4em 0; }
h1 { text-align: center; }
.keep { word-break: keep-all; }
`;

const ch1 = xhtml('吾輩は猫である', 'ja', `<h1>吾輩は猫である</h1>\n${ja.map((p) => `<p>${rubify(p)}</p>`).join('\n')}`);
const ch2 = xhtml('三国演义', 'zh', `<h1>三国演义</h1>\n${zh.map((p) => `<p>${p}</p>`).join('\n')}`);
const ch3 = xhtml(
  '등대',
  'ko',
  `<h1>등대</h1>\n<p><em>word-break: keep-all</em></p>\n<div class="keep">${ko.map((p) => `<p>${p}</p>`).join('\n')}</div>\n<p><em>word-break: normal</em></p>\n${ko.map((p) => `<p>${p}</p>`).join('\n')}`,
);

const nav = xhtml(
  'Contents',
  'en',
  '<nav epub:type="toc"><h1>Contents</h1><ol><li><a href="ch1.xhtml">吾輩は猫である</a></li><li><a href="ch2.xhtml">三国演义</a></li><li><a href="ch3.xhtml">등대</a></li></ol></nav>',
);

const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="id">urn:uuid:7c1d5e90-cjk-sample</dc:identifier>
    <dc:title>CJK Samples</dc:title>
    <dc:creator>expo-epub-reader</dc:creator>
    <dc:language>ja</dc:language>
    <meta property="dcterms:modified">2026-12-07T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch2" href="ch2.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch3" href="ch3.xhtml" media-type="application/xhtml+xml"/>
    <item id="css" href="style.css" media-type="text/css"/>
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
};

const out = join(here, '../assets/samples/cjk.epub');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, zipSync(files));
console.log(`wrote ${out}`);
