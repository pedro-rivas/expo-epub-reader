/** Cases ported from epub.js test/epubcfi.js (string + DOM parts). */
import { EpubCFI } from '../epubcfi';
import { getElementById, parseXml, textNodes } from '../utils/xml';

describe('EpubCFI parsing', () => {
  it('parses a cfi on init', () => {
    const cfi = new EpubCFI('epubcfi(/6/2[cover]!/6)');
    expect(cfi.spinePos).toBe(0);
  });

  it('ignores the base if a full cfi is given', () => {
    const cfi = new EpubCFI('epubcfi(/6/2[cover]!/6)', '/6/6[end]');
    expect(cfi.spinePos).toBe(0);
  });

  it('parses a character offset', () => {
    const p = EpubCFI.parse('epubcfi(/6/4[chap01ref]!/4[body01]/10[para05]/3:3)');
    expect(p.path.terminal.offset).toBe(3);
  });

  it('parses a range', () => {
    const p = EpubCFI.parse('epubcfi(/6/4[chap01ref]!/4[body01]/10[para05],/2/1:1,/3:4)');
    expect(p.range).toBe(true);
    expect(p.start!.steps).toHaveLength(2);
    expect(p.end!.steps).toHaveLength(1);
    expect(p.start!.terminal.offset).toBe(1);
    expect(p.end!.terminal.offset).toBe(4);
  });

  it.each([
    'epubcfi(/6/2[cover]!/6)',
    'epubcfi(/6/4[chap01ref]!/4[body01]/10[para05]/2/1:3)',
    'epubcfi(/6/4[chap01ref]!/4[body01]/10[para05],/2/1:1,/3:4)',
  ])('round-trips %s', (str) => {
    expect(new EpubCFI(str).toString()).toBe(str);
  });

  it('detects cfi strings', () => {
    expect(EpubCFI.isCfiString('epubcfi(/6/2[cover]!/6)')).toBe(true);
    expect(EpubCFI.isCfiString('/6/2[cover]!/6')).toBe(false);
  });

  it('generates chapter components', () => {
    expect(EpubCFI.generateChapterComponent(2, 1, 'ch2')).toBe('/6/4[ch2]');
  });
});

describe('EpubCFI.compare', () => {
  const c = EpubCFI.compare;
  it.each<[string, string, number]>([
    ['epubcfi(/6/4[cover]!/4)', 'epubcfi(/6/2[cover]!/4)', 1],
    ['epubcfi(/6/4[cover]!/4)', 'epubcfi(/6/6[cover]!/4)', -1],
    ['epubcfi(/6/2[cover]!/8/2)', 'epubcfi(/6/2[cover]!/6)', 1],
    ['epubcfi(/6/2[cover]!/4/2)', 'epubcfi(/6/2[cover]!/6)', -1],
    ['epubcfi(/6/2[cover]!/8/2)', 'epubcfi(/6/2[cover]!/6/4/2/2)', 1],
    ['epubcfi(/6/2[cover]!/4/4)', 'epubcfi(/6/2[cover]!/6/4/2/2)', -1],
    ['epubcfi(/6/2[cover]!/4/6)', 'epubcfi(/6/2[cover]!/4/6/8/1:0)', -1],
    ['epubcfi(/6/2[cover]!/6/8)', 'epubcfi(/6/2[cover]!/6/2)', 1],
    ['epubcfi(/6/2[cover]!/4/20)', 'epubcfi(/6/2[cover]!/6/10)', -1],
    ['epubcfi(/6/2[cover]!/4/5)', 'epubcfi(/6/2[cover]!/4/3)', 1],
    ['epubcfi(/6/2[cover]!/4/7)', 'epubcfi(/6/2[cover]!/4/13)', -1],
    ['epubcfi(/6/2[cover]!/4/5:1)', 'epubcfi(/6/2[cover]!/4/5:0)', 1],
    ['epubcfi(/6/2[cover]!/4/5:2)', 'epubcfi(/6/2[cover]!/4/5:30)', -1],
    ['epubcfi(/6/2[cover]!/4/8/5:1)', 'epubcfi(/6/2[cover]!/4/6/15:2)', 1],
    ['epubcfi(/6/2[cover]!/4/8/1:0)', 'epubcfi(/6/2[cover]!/4/8/1:0)', 0],
  ])('compare(%s, %s) = %d', (a, b, expected) => {
    expect(c(a, b)).toBe(expected);
  });
});

describe('EpubCFI <-> DOM', () => {
  const base = '/6/4[chap01ref]';
  const doc = parseXml(
    `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body id="body01">` +
      `<div><p>zero</p><p id="para1">Hello <em>big</em> world</p><p id="para2">Second paragraph</p></div>` +
      `</body></html>`,
    'application/xhtml+xml',
  );
  const para1 = getElementById(doc, 'para1')!;
  const para2 = getElementById(doc, 'para2')!;

  it('builds a cfi from an element', () => {
    expect(EpubCFI.fromNode(para1, base).toString()).toBe('epubcfi(/6/4[chap01ref]!/4[body01]/2/4[para1])');
  });

  it('builds a cfi from a text node with offset', () => {
    const t = textNodes(para1)[1]; // " world"
    expect(EpubCFI.fromNode(t, base, 3).toString()).toBe('epubcfi(/6/4[chap01ref]!/4[body01]/2/4[para1]/3:3)');
  });

  it('builds a collapsed range cfi', () => {
    const t = textNodes(para1)[0];
    const cfi = EpubCFI.fromRange({ startContainer: t, startOffset: 2, endContainer: t, endOffset: 2 }, base);
    expect(cfi.range).toBe(false);
    expect(cfi.toString()).toBe('epubcfi(/6/4[chap01ref]!/4[body01]/2/4[para1]/1:2)');
  });

  it('builds a range cfi across paragraphs', () => {
    const a = textNodes(para1)[0];
    const b = textNodes(para2)[0];
    const cfi = EpubCFI.fromRange({ startContainer: a, startOffset: 1, endContainer: b, endOffset: 6 }, base);
    expect(cfi.range).toBe(true);
    expect(cfi.toString()).toBe('epubcfi(/6/4[chap01ref]!/4[body01]/2,/4[para1]/1:1,/6[para2]/1:6)');
  });

  it('resolves a cfi back to node + offset', () => {
    const t = textNodes(para1)[1];
    const str = EpubCFI.fromNode(t, base, 3).toString();
    const hit = new EpubCFI(str).resolve(doc)!;
    expect(hit.node).toBe(t);
    expect(hit.offset).toBe(3);
  });

  it('resolves the start of a range', () => {
    const hit = new EpubCFI('epubcfi(/6/4[chap01ref]!/4[body01]/2,/4[para1]/1:1,/6[para2]/1:6)').resolve(doc)!;
    expect(hit.node.nodeValue).toBe('Hello ');
    expect(hit.offset).toBe(1);
  });
});
