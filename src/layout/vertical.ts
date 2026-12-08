/**
 * Vertical writing (CSS `writing-mode: vertical-rl`). A vertical chapter is laid out in a
 * frame turned 90° clockwise: a column of the page is a line of the turned frame, and the
 * columns follow each other right to left as lines follow each other top to bottom. So
 * line breaking, CJK rules, justification and pagination work unchanged; drawing turns
 * the canvas, which leaves Latin text sideways (as CSS `text-orientation: mixed` does) and
 * draws the characters that stand upright (kana, kanji, Hangul, full-width forms, CJK
 * punctuation) one by one, turned back, with the font's vertical forms (`vert`).
 */
import type { ReaderTheme } from './theme';

/**
 * Characters drawn upright in vertical text: those with Vertical_Orientation U, Tu or Tr
 * (UAX #50) in the CJK blocks. Tu/Tr punctuation and brackets get their vertical forms from
 * the font. Latin, digits and most symbols stay sideways.
 */
export function isUprightCodePoint(cp: number): boolean {
  if (cp < 0x1100) return false;
  return (
    (cp >= 0x1100 && cp <= 0x11ff) || // Hangul Jamo
    (cp >= 0x2e80 && cp <= 0x2fff) || // CJK radicals, Kangxi radicals, ideographic description
    (cp >= 0x3000 && cp <= 0x9fff) || // CJK symbols and punctuation, kana, bopomofo, Hangul compatibility, kanbun, CJK strokes, enclosed and compatibility, extension A, unified ideographs
    (cp >= 0xa000 && cp <= 0xa4cf) || // Yi
    (cp >= 0xa960 && cp <= 0xa97f) || // Hangul Jamo extended A
    (cp >= 0xac00 && cp <= 0xd7ff) || // Hangul syllables, Jamo extended B
    (cp >= 0xf900 && cp <= 0xfaff) || // CJK compatibility ideographs
    (cp >= 0xfe10 && cp <= 0xfe1f) || // vertical forms
    (cp >= 0xfe30 && cp <= 0xfe4f) || // CJK compatibility forms
    (cp >= 0xff01 && cp <= 0xff60) || // full-width forms
    (cp >= 0xffe0 && cp <= 0xffe7) ||
    (cp >= 0x1f200 && cp <= 0x1f2ff) || // enclosed ideographic supplement
    (cp >= 0x20000 && cp <= 0x3ffff) // supplementary ideographic planes
  );
}

/** The UTF-16 unit at `i` belongs to an upright character (either half of a surrogate pair). */
export function uprightAt(text: string, i: number): boolean {
  const unit = text.charCodeAt(i);
  if (unit >= 0xdc00 && unit <= 0xdfff && i > 0) return isUprightCodePoint(text.codePointAt(i - 1) ?? unit);
  return isUprightCodePoint(text.codePointAt(i) ?? unit);
}

/**
 * The theme of the turned frame: its top margin is the page's right one (the first column),
 * its left margin the page's top one (the start of each column).
 */
export function turnedTheme(theme: ReaderTheme): ReaderTheme {
  const { top, right, bottom, left } = theme.margins;
  return { ...theme, margins: { top: right, right: bottom, bottom: left, left: top } };
}

/**
 * Vertical presentation forms (U+FE10–FE19, U+FE30–FE4F) of CJK punctuation and brackets:
 * drawn in their place, as not every font (or fallback font) has vertical alternates.
 */
const VERTICAL_FORMS: Record<string, string> = {
  '\uff0c': '\ufe10', // ，
  '\u3001': '\ufe11', // 、
  '\u3002': '\ufe12', // 。
  '\uff1a': '\ufe13', // ：
  '\uff1b': '\ufe14', // ；
  '\uff01': '\ufe15', // ！
  '\uff1f': '\ufe16', // ？
  '\u3016': '\ufe17', // 〖
  '\u3017': '\ufe18', // 〗
  '\uff08': '\ufe35', // （
  '\uff09': '\ufe36', // ）
  '\uff5b': '\ufe37', // ｛
  '\uff5d': '\ufe38', // ｝
  '\u3014': '\ufe39', // 〔
  '\u3015': '\ufe3a', // 〕
  '\u3010': '\ufe3b', // 【
  '\u3011': '\ufe3c', // 】
  '\u300a': '\ufe3d', // 《
  '\u300b': '\ufe3e', // 》
  '\u3008': '\ufe3f', // 〈
  '\u3009': '\ufe40', // 〉
  '\u300c': '\ufe41', // 「
  '\u300d': '\ufe42', // 」
  '\u300e': '\ufe43', // 『
  '\u300f': '\ufe44', // 』
  '\uff3b': '\ufe47', // ［
  '\uff3d': '\ufe48', // ］
};

/** The character to draw for `ch` in vertical text (its vertical form, if it has one). */
export function verticalForm(ch: string): string {
  return VERTICAL_FORMS[ch] ?? ch;
}
