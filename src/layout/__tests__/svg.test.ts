import { isSvgPath, looksLikeSvg, standaloneSvg, svgAssetHrefs, svgIntrinsicSize, svgLength } from '../svg';

describe('SVG helpers', () => {
  it('recognises SVG files by name, media type or content', () => {
    expect(isSvgPath('OEBPS/images/map.svg')).toBe(true);
    expect(isSvgPath('OEBPS/images/map.SVG?x=1')).toBe(true);
    expect(isSvgPath('OEBPS/images/map.png')).toBe(false);
    expect(isSvgPath('OEBPS/images/map', 'image/svg+xml')).toBe(true);
    const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
    expect(looksLikeSvg(bytes('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBe(true);
    expect(looksLikeSvg(bytes('\x89PNG\r\n'))).toBe(false);
  });

  it('converts lengths to CSS px and ignores percentages', () => {
    expect(svgLength('120')).toBe(120);
    expect(svgLength('120px')).toBe(120);
    expect(svgLength('72pt')).toBe(96);
    expect(svgLength('1in')).toBe(96);
    expect(svgLength('2em')).toBe(32);
    expect(svgLength('100%')).toBeUndefined();
    expect(svgLength('auto')).toBeUndefined();
    expect(svgLength(null)).toBeUndefined();
  });

  it('finds the intrinsic size from width/height and the viewBox', () => {
    expect(svgIntrinsicSize('<svg width="200" height="100"></svg>')).toEqual({ width: 200, height: 100 });
    // one side + viewBox: keep the aspect ratio
    expect(svgIntrinsicSize('<svg width="300" viewBox="0 0 600 200"></svg>')).toEqual({ width: 300, height: 100 });
    // percentages: the viewBox
    expect(svgIntrinsicSize('<svg width="100%" height="100%" viewBox="0 0 350 500"><image/></svg>')).toEqual({ width: 350, height: 500 });
    expect(svgIntrinsicSize("<svg viewBox='0,0,40,20'/>")).toEqual({ width: 40, height: 20 });
    // nothing usable: the CSS default
    expect(svgIntrinsicSize('<svg></svg>')).toEqual({ width: 300, height: 150 });
  });

  it('lists referenced files, not fragments, data or absolute URLs', () => {
    const markup = `<svg><image xlink:href="../images/a.png"/><image href='b.jpg'/><use href="#icon"/>
      <image href="data:image/png;base64,AAAA"/><a xlink:href="https://example.com/"/><image href="../images/a.png"/></svg>`;
    expect(svgAssetHrefs(markup)).toEqual(['../images/a.png', 'b.jpg']);
  });

  it('declares the SVG (and xlink) namespaces on inline drawings', () => {
    expect(standaloneSvg('<svg viewBox="0 0 1 1"><rect/></svg>')).toBe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect/></svg>');
    expect(standaloneSvg('<svg><use xlink:href="#a"/></svg>')).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><use xlink:href="#a"/></svg>',
    );
    const already = '<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>';
    expect(standaloneSvg(already)).toBe(already);
  });
});
