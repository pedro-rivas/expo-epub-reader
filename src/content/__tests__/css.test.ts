import { parseXml } from '../../core/utils/xml';
import { StyleResolver, parseSelector, parseStyleSheet, stylesheetRefs } from '../css';

const doc = (body: string, head = '') =>
  parseXml(
    `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title>${head}</head><body>${body}</body></html>`,
    'application/xhtml+xml',
  );

const byId = (d: Document, id: string) => {
  const all = d.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) if (all[i].getAttribute('id') === id) return all[i];
  throw new Error(id);
};

const resolver = (css: string) => new StyleResolver([parseStyleSheet(css)]);

describe('parseSelector', () => {
  it('computes specificity', () => {
    expect(parseSelector('p')!.specificity).toBe(1);
    expect(parseSelector('p.poem')!.specificity).toBe(101);
    expect(parseSelector('#x .a b')!.specificity).toBe(10101);
    expect(parseSelector('a:link')!.specificity).toBe(101);
  });

  it('reads ::first-letter (and the old :first-letter) as a rule for the first letter', () => {
    expect(parseSelector('p::first-letter')!.firstLetter).toBe(true);
    expect(parseSelector('.cap:first-letter')!.firstLetter).toBe(true);
    expect(parseSelector('p.cap')!.firstLetter).toBeUndefined();
  });

  it('rejects what it cannot match', () => {
    expect(parseSelector('p::before')).toBeNull();
    expect(parseSelector('p::first-letter span')).toBeNull(); // nothing may follow it
    expect(parseSelector('a:hover')).toBeNull();
    expect(parseSelector('p:not(.x)')).toBeNull();
    expect(parseSelector('li:nth-child(2)')).toBeNull();
    expect(parseSelector('')).toBeNull();
  });
});

describe('parseStyleSheet', () => {
  it('reads rules, selector lists, comments and @media', () => {
    const s = parseStyleSheet(`
      /* comment { not a rule } */
      @charset "utf-8";
      @import url(other.css);
      h1, h2 { text-align: center }
      @media screen { body { margin-left: 10% } }
      @media print { p { color: red } }
      @font-face { font-family: X; src: url(x.ttf) }
      .pagedjs_page_content > div { margin-left: 10% }
      a:hover { color: red }
    `);
    expect(s.rules.map((r) => r.declarations)).toEqual([
      'text-align: center',
      'text-align: center',
      'margin-left: 10%',
      'margin-left: 10%',
    ]);
  });
});

describe('StyleResolver', () => {
  it('matches type, class, id, compound and attribute selectors', () => {
    const d = doc(`<p id="a" class="poem first" lang="en-GB">x</p><a id="l" href="#x">y</a><a id="n" name="z">z</a>`);
    const r = resolver(`
      p { a: 1 } .poem { b: 2 } p.first.poem { c: 3 } #a { d: 4 } .other { e: 5 }
      [lang|=en] { f: 6 } a:link { g: 7 } [class~="first"] { h: 8 }
    `);
    expect(r.declarationsFor(byId(d, 'a'))).toBe('a: 1;b: 2;f: 6;h: 8;c: 3;d: 4');
    expect(r.declarationsFor(byId(d, 'l'))).toBe('g: 7');
    expect(r.declarationsFor(byId(d, 'n'))).toBe('');
  });

  it('matches combinators', () => {
    const d = doc(`<div class="chapter"><h2 id="h">T</h2><p id="p1">a</p><p id="p2">b</p></div><p id="out">c</p>`);
    const r = resolver(`
      div.chapter p { a: 1 }
      .chapter > p { b: 2 }
      h2 + p { c: 3 }
      h2 ~ p { d: 4 }
      p:first-child { e: 5 }
      h2:first-child { f: 6 }
      body > p { g: 7 }
    `);
    // cascade order: h2 + p / h2 ~ p (0,0,2) < .chapter > p (0,1,1) < div.chapter p (0,1,2)
    expect(r.declarationsFor(byId(d, 'p1'))).toBe('c: 3;d: 4;b: 2;a: 1');
    expect(r.declarationsFor(byId(d, 'p2'))).toBe('d: 4;b: 2;a: 1');
    expect(r.declarationsFor(byId(d, 'h'))).toBe('f: 6');
    expect(r.declarationsFor(byId(d, 'out'))).toBe('g: 7');
  });

  it('orders by specificity, then source order, across sheets', () => {
    const d = doc(`<p id="x" class="c">x</p>`);
    const r = new StyleResolver([parseStyleSheet(`.c { a: 1 } p { b: 1 }`), parseStyleSheet(`p { b: 2 } .c { a: 2 }`)]);
    expect(r.declarationsFor(byId(d, 'x'))).toBe('b: 1;b: 2;a: 1;a: 2');
  });

  it('orders sheets as the chapter lists them, not as they were first parsed', () => {
    // b.css parsed first (an earlier chapter linked only it), then a.css; this chapter
    // links a.css before b.css, so b.css must win the tie
    const b = parseStyleSheet(`p { color: b }`);
    const a = parseStyleSheet(`p { color: a }`);
    const d = doc(`<p id="x">x</p>`);
    expect(new StyleResolver([a, b]).declarationsFor(byId(d, 'x'))).toBe('color: a;color: b');
    expect(new StyleResolver([b, a]).declarationsFor(byId(d, 'x'))).toBe('color: b;color: a');
  });
});

describe('darkPictureFor', () => {
  // as in Standard Ebooks' core.css
  const sheet = parseStyleSheet(`
    img.black { background: #fff !important }
    @media all and (prefers-color-scheme: dark){
      @supports(filter: invert(100%)){
        img.black{ filter: invert(100%); }
        img.black.realistic{ background: currentColor; filter: none; }
      }
      p { display: none }
    }
    @supports (display: grid) { img { display: none } }
    @media (prefers-color-scheme: light) { p { margin-left: 1em } }`);
  const r = new StyleResolver([sheet]);
  const d = doc(`<p id="p">x</p><img id="a" class="black"/><img id="b" class="black realistic"/><img id="c"/>`);

  it('reads how the book shows its drawings on a dark page', () => {
    expect(r.darkPictureFor(byId(d, 'a'))).toBe('invert');
    expect(r.darkPictureFor(byId(d, 'b'))).toBe('sheet');
    expect(r.darkPictureFor(byId(d, 'c'))).toBeUndefined();
  });

  it('keeps the rules for a dark page out of the others', () => {
    expect(r.declarationsFor(byId(d, 'a'))).toBe('background: #fff !important');
    expect(r.declarationsFor(byId(d, 'c'))).toBe('');
    expect(r.declarationsFor(byId(d, 'p'))).toBe('margin-left: 1em');
  });

  it('only takes a full inversion for one', () => {
    const of = (filter: string) => new StyleResolver([parseStyleSheet(`@media (prefers-color-scheme:dark) { img { filter: ${filter} } }`)]).darkPictureFor(byId(d, 'c'));
    expect(['invert(1)', 'invert()', 'invert(100%) hue-rotate(180deg)'].map(of)).toEqual(['invert', 'invert', 'invert']);
    expect(['invert(0)', 'invert(10%)', 'brightness(.8)', 'none'].map(of)).toEqual([undefined, undefined, undefined, undefined]);
  });
});

describe('stylesheetRefs', () => {
  it('lists linked and embedded sheets for screen, in order', () => {
    const d = doc(
      '',
      `<link rel="stylesheet" type="text/css" href="0.css"/>
       <style>p { a: 1 }</style>
       <link rel="alternate stylesheet" href="night.css"/>
       <link rel="stylesheet" href="print.css" media="print"/>
       <link rel="stylesheet" href="1.css" media="screen, print"/>`,
    );
    expect(stylesheetRefs(d)).toEqual([{ href: '0.css' }, { text: 'p { a: 1 }' }, { href: '1.css' }]);
  });
});
