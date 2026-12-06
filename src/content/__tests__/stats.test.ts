import { parseXml } from '../../core/utils/xml';
import { htmlToBlocks } from '../htmlToBlocks';
import { charsBefore, countWords, textStats } from '../stats';

describe('text stats', () => {
  it('counts words, including CJK characters', () => {
    expect(countWords('')).toBe(0);
    expect(countWords('  one two\tthree\nfour ')).toBe(4);
    expect(countWords('non breaking')).toBe(2);
    expect(countWords('日本語 text')).toBe(4);
  });

  it('measures a chapter and positions in it', () => {
    const doc = parseXml(
      '<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>Title</h1><p>One two three.</p><img src="a.png"/><p>Four five.</p></body></html>',
      'application/xhtml+xml',
    );
    const content = htmlToBlocks(doc, { href: 'c.xhtml' });
    const stats = textStats(content);
    expect(stats.chars).toBe('Title'.length + 'One two three.'.length + 'Four five.'.length);
    expect(stats.words).toBe(6);
    expect(stats.blockStarts).toEqual([0, 5, 19, 19]);
    expect(charsBefore(stats, { block: 1, index: 4 })).toBe(9);
    expect(charsBefore(stats, { block: 3, index: 0 })).toBe(19);
    expect(charsBefore(stats, { block: 99, index: 0 })).toBe(stats.chars);
  });
});
