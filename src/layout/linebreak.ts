/**
 * Line-breaking rules for Chinese, Japanese and Korean text, applied on top of Skia's own
 * (ICU) line breaker so that every platform breaks the same way.
 *
 * The rules are given as the block positions before which the typesetter inserts an
 * invisible WORD JOINER (U+2060), where a line must not break:
 *
 *   - no line starts with closing brackets and quotes, CJK commas and stops, iteration
 *     marks, the prolonged sound mark or small kana (Japanese "kinsoku", strict);
 *   - no line ends with an opening bracket or quote;
 *   - doubled marks (…… ‥‥ —— ――) stay together;
 *   - with CSS `word-break: keep-all` (common in Korean books), words aren't broken: no
 *     break between two letters where one of them is CJK or Hangul.
 *
 * Blocks without CJK or Hangul get no joiners (Latin text is left to ICU).
 */

/** Joins two characters into one unbreakable unit (zero width, not drawn). */
export const WORD_JOINER = '⁠';

const CJK = /[\u1100-\u11ff\u2e80-\u2fdf\u3000-\u303f\u3040-\u30ff\u3100-\u31ff\u3400-\u4dbf\u4e00-\u9fff\ua960-\ua97f\uac00-\ud7ff\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef]/;

/** Characters that must not start a line. */
const NO_START = new Set(
  [
    // closing brackets and quotes
    ')]}」』）〕］｝〉》】〙〗〛｠”’»›',
    // CJK and fullwidth punctuation
    '、。，．・：；？！‼⁇⁈⁉ヽヾゝゞ々〻ーｰ゠〜～',
    // Latin punctuation after CJK
    ',.:;!?',
    // small kana
    'ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶㇰㇱㇲㇳㇴㇵㇶㇷㇸㇹㇺㇻㇼㇽㇾㇿｧｨｩｪｫｬｭｮｯ',
  ].join(''),
);

/** Characters that must not end a line. */
const NO_END = new Set('([{「『（〔［｛〈《【〘〖〚｟“‘«‹');

/** Marks written doubled, which stay together. */
const DOUBLED = new Set('…‥—―');

const WS = /\s/;
const LETTER = /[\p{L}\p{N}]/u;

/** Whether a text has any CJK or Hangul (the rules apply only then). */
export function hasCjk(text: string): boolean {
  return CJK.test(text);
}

/**
 * Positions in `text` before which a line must not break (sorted, no duplicates). With
 * `keepAll`, words of CJK or Hangul letters aren't broken either.
 */
export function cjkJoins(text: string, keepAll = false): number[] {
  if (!hasCjk(text)) return [];
  const out: number[] = [];
  for (let i = 1; i < text.length; i++) {
    const prev = text[i - 1];
    const ch = text[i];
    if (WS.test(prev) || WS.test(ch)) continue;
    const join =
      NO_START.has(ch) ||
      NO_END.has(prev) ||
      (DOUBLED.has(ch) && ch === prev) ||
      (keepAll && LETTER.test(prev) && LETTER.test(ch) && (CJK.test(prev) || CJK.test(ch)));
    if (join) out.push(i);
  }
  return out;
}

/** What an "f" (or a long s) is drawn joined to in text fonts: ff fi fl ft ffi ffl … */
const JOINED_TO_F = new Set('bfhiíjklt');

/**
 * Whether two letters are usually drawn as one shape (a ligature). A soft hyphen between
 * them doesn't separate them, so a line broken there would show the shape on both lines,
 * without a hyphen ("after": "aft / fter").
 */
export function joinedLetters(prev: string | undefined, next: string | undefined): boolean {
  return (prev === 'f' || prev === '\u017f') && next !== undefined && JOINED_TO_F.has(next);
}
