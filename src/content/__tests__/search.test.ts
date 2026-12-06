import { EpubCFI } from '../../core/epubcfi';
import { parseXml } from '../../core/utils/xml';
import { blockText, cfiAt, htmlToBlocks, type TextBlock } from '../htmlToBlocks';
import { cfiForRange, locateRange, rangeText } from '../ranges';
import { foldText, searchContent } from '../search';

const XHTML = `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body>
  <h2 id="c1">Chapter <em>One</em></h2>
  <p>The café was   closed, said <b>Raskolnikov</b>. Another CAFE opened.</p>
  <p>Wordy words and a sword.</p>
  <p>Ends with a match: cafe</p>
</body></html>`;
const BASE = '/6/4[ch1]';

const content = htmlToBlocks(parseXml(XHTML, 'application/xhtml+xml'), { href: 'ch1.xhtml' });
const texts = content.blocks.filter((b): b is TextBlock => b.kind === 'text');

describe('foldText', () => {
  it('folds case, accents and whitespace, mapping back to the source', () => {
    const { folded, map } = foldText('Café  Noël');
    expect(folded).toBe('cafe noel');
    expect(map[4]).toBe(4); // the single space ↔ first source space
    expect(map[5]).toBe(6); // "n" ↔ source index 6
    expect(foldText('Café', true).folded).toBe('Café');
  });
});

describe('searchContent', () => {
  it('finds matches ignoring case and accents, with excerpts', () => {
    const hits = searchContent(content, 'cafe');
    expect(hits).toHaveLength(3);
    const p = texts[1];
    expect(blockText(p).slice(hits[0].start.index, hits[0].end.index)).toBe('café');
    expect(blockText(p).slice(hits[1].start.index, hits[1].end.index)).toBe('CAFE');
    const h = hits[0];
    expect(h.excerpt.slice(h.excerptMatch.start, h.excerptMatch.end)).toBe('café');
    expect(searchContent(content, 'café', { exact: true })).toHaveLength(1);
  });

  it('matches across collapsed whitespace and formatting runs', () => {
    const [hit] = searchContent(content, 'was closed, said raskolnikov');
    expect(hit).toBeDefined();
    expect(rangeText(content, hit)).toBe(blockText(texts[1]).slice(hit.start.index, hit.end.index));
  });

  it('supports whole-word matching', () => {
    expect(searchContent(content, 'word')).toHaveLength(3); // Wordy, words, sword
    expect(searchContent(content, 'word', { wholeWords: true })).toHaveLength(0);
    expect(searchContent(content, 'words', { wholeWords: true })).toHaveLength(1);
  });

  it('ignores empty queries', () => {
    expect(searchContent(content, '   ')).toEqual([]);
  });
});

describe('range CFIs', () => {
  it('round-trip search hits through range CFIs', () => {
    for (const hit of searchContent(content, 'cafe').concat(searchContent(content, 'chapter one'))) {
      const cfi = cfiForRange(content, hit, BASE)!;
      const parsed = new EpubCFI(cfi);
      expect(parsed.range).toBe(true);
      expect(locateRange(content, cfi)).toEqual({ start: hit.start, end: hit.end });
    }
  });

  it('collapses to the start position for navigation', () => {
    const [hit] = searchContent(content, 'raskolnikov');
    const cfi = new EpubCFI(cfiForRange(content, hit, BASE)!).collapse();
    expect(cfi.toString()).toBe(cfiAt(texts[1], hit.start.index, BASE));
  });

  it('handles a match at the very end of a block', () => {
    const hits = searchContent(content, 'cafe');
    const last = hits[hits.length - 1];
    expect(last.end.index).toBe(blockText(texts[3]).length);
    expect(locateRange(content, cfiForRange(content, last, BASE)!)).toEqual({ start: last.start, end: last.end });
  });

  it('treats a point CFI as an empty range', () => {
    const at = cfiAt(texts[2], 6, BASE)!;
    expect(locateRange(content, at)).toEqual({ start: { block: texts[2].index, index: 6 }, end: { block: texts[2].index, index: 6 } });
  });
});
