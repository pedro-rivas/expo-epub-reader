import { PageList } from '../pagelist';
import { parseXml } from '../utils/xml';

const nav = (items: string) =>
  parseXml(
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="page-list"><ol>${items}</ol></nav></body></html>`,
    'application/xhtml+xml',
  );

describe('PageList', () => {
  it('keeps each page with its own CFI when only some pages have one', () => {
    const list = new PageList(
      nav(
        '<li><a href="ch1.xhtml#p1">1</a></li>' +
          '<li><a href="ch1.xhtml#epubcfi(/6/2!/4/10)">2</a></li>' +
          '<li><a href="ch1.xhtml#epubcfi(/6/2!/4/20)">3</a></li>',
      ),
      'OEBPS/nav.xhtml',
    );
    expect(list.pages).toEqual([1, 2, 3]);
    expect(list.cfiFromPage(1)).toBe(-1);
    expect(list.cfiFromPage(2)).toBe('epubcfi(/6/2!/4/10)');
    expect(list.cfiFromPage(3)).toBe('epubcfi(/6/2!/4/20)');
    expect(list.pageFromCfi('epubcfi(/6/2!/4/12)')).toBe(2);
    expect(list.pageFromCfi('epubcfi(/6/2!/4/24)')).toBe(3);
  });

  it('maps percentages to pages from the first page on', () => {
    const list = new PageList(nav([1, 2, 3, 4, 5].map((n) => `<li><a href="ch1.xhtml#p${n}">${n}</a></li>`).join('')), '');
    expect(list.pageFromPercentage(0)).toBe(1);
    expect(list.pageFromPercentage(1)).toBe(5);
    expect(list.pageFromPercentage(list.percentageFromPage(3))).toBe(3);
  });
});
