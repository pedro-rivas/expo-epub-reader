import { EpubCFI } from '../../core/epubcfi';
import { parseXml } from '../../core/utils/xml';
import { StyleResolver, parseStyleSheet, readerDeclarations } from '../css';
import { blockText, cfiAt, htmlToBlocks, locateDomPosition, type ImageBlock, type TextBlock } from '../htmlToBlocks';
import { deserializeContent, serializeContent } from '../serialize';
import { parseInlineStyle } from '../styles';

const wrap = (body: string) =>
  parseXml(
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>x</title><style>p{}</style></head><body>${body}</body></html>`,
    'application/xhtml+xml',
  );

const HREF = 'OEBPS/Text/ch1.xhtml';

describe('htmlToBlocks', () => {
  it('collapses whitespace and keeps inline styles as runs', () => {
    const { blocks } = htmlToBlocks(wrap(`<p>  Hello\n   <em>big</em>   <strong>bold</strong> world.  </p>`), { href: HREF });
    expect(blocks).toHaveLength(1);
    const b = blocks[0] as TextBlock;
    expect(blockText(b)).toBe('Hello big bold world.');
    expect(b.runs.map((r) => [r.text, r.style.italic, r.style.bold])).toEqual([
      ['Hello ', false, false],
      ['big', true, false],
      [' ', false, false],
      ['bold', false, true],
      [' world.', false, false],
    ]);
  });

  it('produces headings with scale and keepWithNext', () => {
    const { blocks } = htmlToBlocks(wrap(`<h1>Title</h1><p>Body</p>`), { href: HREF });
    const h = blocks[0] as TextBlock;
    expect(h.headingLevel).toBe(1);
    expect(h.keepWithNext).toBe(true);
    expect(h.runs[0].style.bold).toBe(true);
    expect(h.runs[0].style.fontScale).toBeGreaterThan(1);
  });

  it('flattens nested divs and keeps separate paragraphs', () => {
    const { blocks } = htmlToBlocks(wrap(`<div><div><p>a</p><p>b</p></div>c</div>`), { href: HREF });
    expect(blocks.map((b) => blockText(b as TextBlock))).toEqual(['a', 'b', 'c']);
  });

  it('handles br, hr, images and links', () => {
    const { blocks } = htmlToBlocks(
      wrap(`<p>line1<br/>line2 <a href="ch2.xhtml#x">go</a></p><hr/><p><img src="../Images/pic.jpg" alt="Pic" width="300"/></p>`),
      { href: HREF },
    );
    expect(blocks.map((b) => b.kind)).toEqual(['text', 'rule', 'image']);
    const t = blocks[0] as TextBlock;
    expect(blockText(t)).toBe('line1\nline2 go');
    const link = t.runs.find((r) => r.href)!;
    expect(link.href).toBe('OEBPS/Text/ch2.xhtml#x');
    expect(link.style.link).toBe(true);
    const img = blocks[2];
    expect(img.kind === 'image' && img.src).toBe('OEBPS/Images/pic.jpg');
    expect(img.kind === 'image' && img.width).toBe(300);
  });

  it('marks a single-image chapter as full page (svg cover)', () => {
    const { blocks } = htmlToBlocks(
      wrap(`<div><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><image xlink:href="../Images/cover.jpg"/></svg></div>`),
      { href: HREF },
    );
    expect(blocks).toHaveLength(1);
    expect(blocks[0].kind === 'image' && blocks[0].fullPage).toBe(true);
  });

  it('numbers ordered lists and bullets unordered ones', () => {
    const { blocks } = htmlToBlocks(wrap(`<ol start="3"><li>three</li><li>four</li></ol><ul><li>dot</li></ul>`), { href: HREF });
    expect(blocks.map((b) => blockText(b as TextBlock))).toEqual(['3. three', '4. four', '• dot']);
    expect((blocks[0] as TextBlock).marginLeft).toBeGreaterThan(0);
  });

  it('applies inline css', () => {
    const { blocks } = htmlToBlocks(
      wrap(`<p style="text-align:center; text-indent: 2em; font-size: 150%"><span style="font-weight:bold;text-transform:uppercase">loud</span></p><p style="display:none">gone</p>`),
      { href: HREF },
    );
    expect(blocks).toHaveLength(1);
    const b = blocks[0] as TextBlock;
    expect(b.align).toBe('center');
    expect(b.indent).toBe(2);
    expect(b.runs[0].text).toBe('LOUD');
    expect(b.runs[0].style.bold).toBe(true);
    expect(b.runs[0].style.fontScale).toBeCloseTo(1.5);
  });

  it('records anchors for fragment navigation', () => {
    const { anchors } = htmlToBlocks(wrap(`<p>intro</p><h2 id="s2">Sec</h2><p>text <span id="mid">here</span></p><a id="empty"></a><p>after</p>`), { href: HREF });
    expect(anchors.get('s2')).toEqual({ block: 1, index: 0 });
    expect(anchors.get('mid')).toEqual({ block: 2, index: 5 });
    expect(anchors.get('empty')).toEqual({ block: 3, index: 0 });
  });

  it('keeps anchors that come after the last visible content', () => {
    const { anchors, blocks } = htmlToBlocks(wrap(`<p>only text</p><hr/><p><span id="pg"><a id="Page_1"></a></span></p>`), { href: HREF });
    expect(blocks.map((b) => b.kind)).toEqual(['text', 'rule']);
    expect(anchors.get('Page_1')).toEqual({ block: 1, index: 0 });
    expect(anchors.get('pg')).toEqual({ block: 1, index: 0 });
  });

  it('turns a table into one block per cell, with its row and column', () => {
    const { blocks, anchors } = htmlToBlocks(
      wrap(`<p>Before.</p>
        <table border="1" id="t1">
          <caption>Ferries</caption>
          <thead><tr><th>Day</th><th>Time</th><th>Boat</th></tr></thead>
          <tbody>
            <tr><td rowspan="2"><div>Monday</div><div>(and holidays)</div></td><td>9:00</td><td><a href="#p1">Ada</a></td></tr>
            <tr><td>9:15</td><td><img src="../Images/boat.png" alt="boat"/></td></tr>
            <tr><td colspan="2">No ferry</td><td></td></tr>
          </tbody>
        </table><p>After.</p>`),
      { href: HREF },
    );
    const texts = blocks.map((b) => (b.kind === 'text' ? blockText(b) : b.kind));
    expect(texts).toEqual(['Before.', 'Ferries', 'Day', 'Time', 'Boat', 'Monday\n(and holidays)', '9:00', 'Ada', '', '9:15', 'boat', 'No ferry', '', 'After.']);
    const cells = blocks.filter((b): b is TextBlock => b.kind === 'text' && !!b.cell && !b.cell.caption);
    // the caption is a borderless row above the table, across all its columns
    const caption = blocks[1] as TextBlock;
    expect(caption.cell).toMatchObject({ row: -1, col: 0, colspan: 3, border: false, header: false, caption: true });
    expect(caption.align).toBe('center');
    expect(cells.map((c) => [c.cell!.row, c.cell!.col, c.cell!.colspan])).toEqual([
      [0, 0, 1],
      [0, 1, 1],
      [0, 2, 1],
      [1, 0, 1],
      [1, 1, 1],
      [1, 2, 1],
      // the rowspan keeps column 0 taken: an empty cell fills it, the row's cells start at column 1
      [2, 0, 1],
      [2, 1, 1],
      [2, 2, 1],
      [3, 0, 2],
      [3, 2, 1],
    ]);
    expect(cells.every((c) => c.cell!.cols === 3 && c.cell!.border && c.cell!.table === 0)).toBe(true);
    expect(cells.slice(0, 3).every((c) => c.cell!.header && c.cell!.repeat && c.runs[0].style.bold)).toBe(true);
    expect(cells.slice(3).some((c) => c.cell!.header)).toBe(false);
    expect(cells[5].runs.find((r) => r.href)?.href).toBe('OEBPS/Text/ch1.xhtml#p1');
    expect(cells[6].runs).toEqual([]); // the filler under the rowspan
    expect(anchors.get('t1')).toEqual({ block: 1, index: 0 });
    // the empty cell keeps its place in the grid
    expect(cells[10].runs).toEqual([]);
  });

  it('treats a first row of <th> as the header', () => {
    const { blocks } = htmlToBlocks(wrap(`<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table>`), { href: HREF });
    const cells = blocks.filter((b): b is TextBlock => b.kind === 'text' && !!b.cell);
    expect(cells.map((c) => blockText(c))).toEqual(['A', 'B', '1', '2']);
    expect(cells.map((c) => c.cell!.repeat)).toEqual([true, true, false, false]);
    expect(cells[0].cell!.border).toBe(false);
  });

  it('reads layout tables in order, as ordinary blocks', () => {
    const texts = (html: string) => {
      const { blocks } = htmlToBlocks(wrap(html), { href: HREF });
      return blocks.map((b) => (b.kind === 'text' ? `${b.cell ? 'cell:' : ''}${blockText(b)}` : b.kind));
    };
    // a plate beside its caption (Gutenberg)
    expect(texts(`<table><tr><td style="text-align: center"><i>A saucepan flew by</i></td><td><img src="../Images/p70.jpg" alt="A saucepan"/></td></tr></table>`)).toEqual([
      'A saucepan flew by',
      'image',
    ]);
    // a picture beside a nested contents table: the picture, then the contents as a grid
    expect(
      texts(`<table><tr><td><img src="../Images/spine.jpg" alt="Spine"/></td><td><div class="center"><table>
        <tr><td>I.</td><td>Down the Rabbit-hole</td><td><a href="#p1">1</a></td></tr>
        <tr><td>II.</td><td>The Pool of Tears</td><td><a href="#p2">10</a></td></tr></table></div></td></tr></table>`),
    ).toEqual(['image', 'cell:I.', 'cell:Down the Rabbit-hole', 'cell:1', 'cell:II.', 'cell:The Pool of Tears', 'cell:10']);
    // a single cell of paragraphs, and a table that says it is for layout
    expect(texts(`<table><tr><td><p>One.</p><p>Two.</p></td></tr></table>`)).toEqual(['One.', 'Two.']);
    expect(texts(`<table role="presentation"><tr><td>a</td><td>b</td></tr></table>`)).toEqual(['a', 'b']);
    // prose set in a table
    const long = 'All in the golden afternoon. '.repeat(20);
    expect(texts(`<table><tr><td><p>${long}</p></td><td>side</td></tr></table>`)).toEqual([long.trim(), 'side']);
  });

  it('sets a paragraph apart from a preceding div or heading', () => {
    const { blocks } = htmlToBlocks(wrap(`<div>Lead text</div><p>Next paragraph</p><h2>Title</h2><p>Body</p>`), {
      href: HREF,
      paragraphSpacing: 0.5,
    });
    expect(blocks[0].marginBottom).toBe(0); // the div has no spacing of its own
    expect(blocks[1].marginTop).toBe(0.5); // so the paragraph's top margin is what separates them
    expect(blocks[3].marginTop).toBeGreaterThanOrEqual(0.5);
  });

  it('does not double the spacing between consecutive paragraphs', () => {
    const { blocks } = htmlToBlocks(wrap(`<p>a</p><p>b</p>`), { href: HREF, paragraphSpacing: 0.5 });
    expect([blocks[0].marginBottom, blocks[1].marginTop]).toEqual([0.5, 0.5]); // collapsed: gap = max(0.5, 0.5)
  });

  it('drops empty paragraphs but keeps their spacing', () => {
    const { blocks } = htmlToBlocks(wrap(`<p>a</p><p>&#160;</p><p>b</p>`), { href: HREF });
    expect(blocks).toHaveLength(2);
    expect(blocks[1].marginTop).toBeGreaterThan(0);
  });

  it('maps text positions to CFIs and back', () => {
    const doc = wrap(`<p>zero</p><p id="p1">Hello   <em>big</em> world</p>`);
    const content = htmlToBlocks(doc, { href: HREF });
    const b = content.blocks[1] as TextBlock;
    // 'Hello big world' — index 10 is 'w' of world; whitespace collapsing must not shift the offset
    const cfi = cfiAt(b, 10, '/6/2[ch1]')!;
    expect(cfi).toBe('epubcfi(/6/2[ch1]!/4/4[p1]/3:1)');
    const hit = new EpubCFI(cfi).resolve(doc)!;
    expect(locateDomPosition(content, hit.node, hit.offset)).toEqual({ block: 1, index: 10 });
    // offset inside collapsed whitespace "Hello   " → next visible char
    const t0 = cfiAt(b, 5, '/6/2[ch1]')!;
    expect(t0).toBe('epubcfi(/6/2[ch1]!/4/4[p1]/1:5)');
  });
});

describe('parseInlineStyle', () => {
  it('parses common declarations', () => {
    const s = parseInlineStyle('font-size: 24px; font-style: italic; margin: 1em 0 2em 1.5em; color: #333; text-decoration: underline');
    expect(s.run.fontScale).toBeCloseTo(1.5);
    expect(s.run.italic).toBe(true);
    expect(s.run.color).toBe('#333');
    expect(s.run.underline).toBe(true);
    expect(s.block.marginTop).toBe(1);
    expect(s.block.marginBottom).toBe(2);
    expect(s.block.marginLeft).toBe(1.5);
  });
});

describe('book stylesheets', () => {
  const GUTENBERG = `
    body { margin-left: 10%; margin-right: 10%; text-align: justify; color: black; font-family: Georgia, serif }
    h1, h2, h3 { text-align: center; font-weight: normal; line-height: 1.5 }
    h2 { font-size: 150%; margin-top: 2em; margin-bottom: 1em }
    p { text-indent: 1em; margin-top: 0.25em; margin-bottom: 0.25em }
    p.noindent { text-indent: 0 }
    .poem { margin-left: 30%; text-align: left }
    .smcap { font-variant: small-caps }
    .hidden { display: none }
    code { font-family: Courier, monospace }
  `;
  const styles = new StyleResolver([parseStyleSheet(GUTENBERG)]);
  const convert = (body: string) => htmlToBlocks(wrap(body), { href: HREF, styles }).blocks as TextBlock[];

  it('floats a picture, a box holding just a picture, or one with a short caption after it', () => {
    const sheet = new StyleResolver([parseStyleSheet('.figleft { float: left } .figright { float: right; width: 30% } .box { float: left }')]);
    const long = 'A long caption. '.repeat(30);
    const { blocks } = htmlToBlocks(
      wrap(
        `<div class="figleft" style="width: 75px;"><img alt="A" src="a.png"/></div><div>LICE was beginning</div>` +
          `<img class="figright" src="b.png" alt=""/><p>Text.</p>` +
          `<div class="box"><img src="c.png" alt=""/><span class="caption">A caption</span></div><p>Beside it.</p>` +
          `<div class="box"><span>Above</span><img src="d.png" alt=""/></div>` +
          `<div class="box"><img src="e.png" alt=""/><p>${long}</p></div>`,
      ),
      { href: HREF, styles: sheet },
    );
    const images = blocks.filter((b): b is ImageBlock => b.kind === 'image');
    expect(images[0].float).toEqual({ side: 'left', width: { em: 75 / 16 } });
    expect(images[1].float).toEqual({ side: 'right', width: { pct: 30 } });
    // a short caption after the picture goes with it
    expect(images[2].float).toEqual({ side: 'left' });
    const texts = blocks.filter((b): b is TextBlock => b.kind === 'text');
    const caption = texts.find((t) => blockText(t) === 'A caption')!;
    expect(caption.floatCaption).toBe(true);
    expect(caption.index).toBe(images[2].index + 1);
    expect(texts.find((t) => blockText(t) === 'Beside it.')!.floatCaption).toBeUndefined();
    // text before the picture, or a long text, keeps the box in the flow
    expect(images[3].float).toBeUndefined();
    expect(images[4].float).toBeUndefined();
    expect(texts.some((t) => t.floatCaption && blockText(t) !== 'A caption')).toBe(false);
  });

  it('makes a floated first letter a drop cap, from ::first-letter or a floated span', () => {
    const sheet = new StyleResolver([
      parseStyleSheet('p.first::first-letter { float: left; font-size: 3.2em; color: red } span.dropcap { float: left; font-size: 3em } p.big::first-letter { font-size: 2em }'),
    ]);
    const [a, b, c, d] = htmlToBlocks(
      wrap(
        `<p class="first">\u201cIt was <em>dark</em>.</p><p><span class="dropcap">T</span>he rest.</p>` +
          `<p class="big">Not floated.</p><p class="first"><span>W</span>ithin a span.</p>`,
      ),
      { href: HREF, styles: sheet },
    ).blocks as TextBlock[];
    expect(blockText(a)).toBe('\u201cIt was dark.');
    expect(a.dropCap).toBe(2); // the opening quote goes with the letter
    expect(a.runs[0].text).toBe('\u201cI');
    expect(a.runs[0].style.fontScale).toBeCloseTo(3.2);
    expect(a.runs[0].style.color).toBeUndefined(); // the reader's colours stay
    expect(a.runs[1].style.fontScale).toBe(1);
    expect(b.dropCap).toBe(1);
    expect(blockText(b)).toBe('The rest.');
    expect(c.dropCap).toBeUndefined();
    expect(d.dropCap).toBe(1);
    expect(blockText(d)).toBe('Within a span.');
  });

  it('applies heading and paragraph rules over the built-in defaults', () => {
    const [h, p, q] = convert(`<h2>CHAPTER I</h2><p>First.</p><p class="noindent">Second.</p>`);
    expect(h.align).toBe('center');
    expect(h.runs[0].style.bold).toBe(false);
    expect(h.runs[0].style.fontScale).toBeCloseTo(1.5);
    expect(h.marginTop).toBe(2);
    expect(p.indent).toBe(1);
    expect(p.marginTop).toBe(0.25);
    expect(q.indent).toBe(0);
  });

  it('keeps what the reader controls: colour, font family, page margins, justification', () => {
    const [p] = convert(`<p>Text</p>`);
    expect(p.runs[0].style.color).toBeUndefined();
    expect(p.runs[0].style.families).toBeUndefined();
    expect(p.marginLeft).toBe(0); // body margin-left: 10% is not applied
    expect(p.align).not.toBe('justify'); // the theme's textAlign decides
    const [c] = convert(`<p><code>x = 1</code></p>`);
    expect(c.runs[0].style.family).toBe('monospace');
  });

  it('applies class rules and lets inline style win', () => {
    const [poem, styled] = convert(`<div class="poem">Verse</div><p class="noindent" style="text-indent: 2em">x</p>`);
    expect(poem.marginLeft).toBe(3);
    expect(poem.align).toBe('left');
    expect(styled.indent).toBe(2);
    const [sc] = convert(`<p><span class="smcap">Curiouser</span></p>`);
    expect(sc.runs[0].style.smallCaps).toBe(true);
  });

  it('hides display:none content and works without stylesheets', () => {
    expect(convert(`<p>a</p><p class="hidden">secret</p>`).map(blockText)).toEqual(['a']);
    const plain = htmlToBlocks(wrap(`<h2>T</h2><p>x</p>`), { href: HREF }).blocks as TextBlock[];
    expect(plain[0].runs[0].style.bold).toBe(true); // built-in defaults unchanged
  });

  it('filters reader-controlled declarations', () => {
    expect(readerDeclarations('color: red; text-align: justify; font-weight: bold', 'p')).toBe('font-weight: bold');
    expect(readerDeclarations('margin-left: 10%; font-size: 12px; font-size: 1.1em', 'body')).toBe('font-size: 1.1em');
  });

  it('keeps inline SVG drawings as SVG images, and SVG picture frames as their images', () => {
    const content = htmlToBlocks(
      wrap(`<p>Before.</p>
        <svg xmlns="http://www.w3.org/2000/svg" id="fig1" viewBox="0 0 100 50"><title>A red box</title><rect width="100" height="50" fill="red"/></svg>
        <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 350 500"><image width="350" height="500" xlink:href="../Images/cover.jpg"/></svg>
        <p>After.</p>`),
      { href: HREF },
    );
    const images = content.blocks.filter((b): b is ImageBlock => b.kind === 'image');
    expect(images).toHaveLength(2);
    const [drawing, frame] = images;
    expect(drawing.svg).toMatch(/^<svg[^>]*viewBox="0 0 100 50"/);
    expect(drawing.svg).toContain('<rect width="100" height="50" fill="red"/>');
    expect(drawing).toMatchObject({ src: HREF, alt: 'A red box' });
    expect(content.anchors.get('fig1')).toBeDefined();
    expect(frame.svg).toBeUndefined();
    expect(frame.src).toBe('OEBPS/Images/cover.jpg');

    // the markup survives the content cache
    const restored = deserializeContent(serializeContent(content))!;
    expect((restored.blocks[drawing.index] as ImageBlock).svg).toBe(drawing.svg);
  });
});

describe('side margins around pictures', () => {
  const image = (body: string) => {
    const c = htmlToBlocks(wrap(body), { href: HREF });
    return { image: c.blocks.find((b) => b.kind === 'image') as ImageBlock, blocks: c.blocks };
  };

  it('keeps both margins of a figure, so the picture and its caption stay centred', () => {
    // (Standard Ebooks' figures)
    const { image: img, blocks } = image(
      `<p>Before</p><figure style="margin: 1em 2.5em"><img src="a.jpg" alt="" style="display: block; margin: auto"/><figcaption>Caption</figcaption></figure><p>After</p>`,
    );
    expect(img).toMatchObject({ marginLeft: 2.5, marginRight: 2.5 });
    const caption = blocks[blocks.indexOf(img) + 1];
    expect(caption).toMatchObject({ marginLeft: 2.5, marginRight: 2.5 });
    expect(blocks[blocks.length - 1].marginRight).toBeUndefined();
  });

  it('adds up the margins and padding of the elements around, on both sides', () => {
    const { image: img } = image(`<p>Before</p><div style="margin: 0 1em; padding: 0 0.5em"><div style="margin-left: 2em; margin-right: 3em"><img src="a.jpg" alt=""/></div></div>`);
    expect(img).toMatchObject({ marginLeft: 3.5, marginRight: 4.5 });
  });

  it('counts a margin around a box once', () => {
    const { image: img, blocks } = image(`<p>Before</p><div style="margin: 0 2em; padding: 0 1em; background: #eee"><p>In</p><img src="a.jpg" alt=""/></div>`);
    expect(img).toMatchObject({ marginLeft: 3, marginRight: 3 });
    expect(blocks[1].marginRight).toBe(3);
  });

  it('leaves text and floated pictures as they were', () => {
    const { image: img, blocks } = image(
      `<blockquote style="margin: 1em 2.5em"><p>Quoted</p></blockquote><div style="float: left; margin-right: 1em; width: 30%"><img src="a.jpg" alt=""/></div><p>Beside</p>`,
    );
    expect(blocks[0]).toMatchObject({ marginLeft: 2.5 });
    expect(blocks[0].marginRight).toBeUndefined();
    expect(img.float?.side).toBe('left');
    expect(img.marginRight).toBeUndefined();
  });

  it('survives the content cache', () => {
    const c = htmlToBlocks(wrap(`<p>Before</p><figure style="margin: 0 2em"><img src="a.jpg" alt=""/></figure>`), { href: HREF });
    expect(deserializeContent(serializeContent(c))!.blocks[1].marginRight).toBe(2);
  });
});

describe('boxes (borders and backgrounds)', () => {
  const px = (n: number) => n / 16;

  it('puts a box around the blocks inside, inset by its border and padding', () => {
    const c = htmlToBlocks(
      wrap(`<p>Before</p><div style="border: 2px solid #800; padding: 1em 0.5em; margin: 1.5em 2em 1em 1em; background: #fef"><p>One</p><p>Two</p></div><p>After</p>`),
      { href: HREF },
    );
    const [before, one, two, after] = c.blocks;
    expect(c.boxes).toHaveLength(1);
    const box = c.boxes![0];
    expect(box).toMatchObject({ left: 1, right: 2, first: 1, last: 2, background: '#fef' });
    for (const side of ['top', 'right', 'bottom', 'left'] as const) expect(box.border[side]).toEqual({ width: px(2), style: 'solid', color: '#800' });
    expect([before.boxes, one.boxes, two.boxes, after.boxes]).toEqual([undefined, [0], [0], undefined]);
    // the text inside is inset by the border and padding on both sides
    expect(one.marginLeft).toBeCloseTo(1 + px(2) + 0.5);
    expect(one.marginRight).toBeCloseTo(2 + px(2) + 0.5);
    // the box's margins collapse with the paragraphs around it; inside, the border, padding and
    // the paragraphs' own margins don't
    expect(one.marginTop).toBe(1.5);
    expect(one.insetTop).toBeCloseTo(px(2) + 1 + 0.5);
    expect(box.insetTop).toBeCloseTo(one.insetTop!);
    expect(two.insetTop).toBeUndefined();
    expect(one.insetBottom).toBeUndefined();
    expect(two.insetBottom).toBeCloseTo(0.5 + 1 + px(2));
    expect(box.insetBottom).toBeCloseTo(two.insetBottom!);
    expect(two.marginBottom).toBe(1);
    expect(after.marginLeft).toBe(0);
    expect(after.marginRight).toBeUndefined();
  });

  it('nests boxes, also when they start and end at the same block', () => {
    const c = htmlToBlocks(
      wrap(`<div style="border: 1px solid; margin-top: 1em"><div style="background: #eee; padding: 0.5em; margin-top: 0.25em"><p style="margin: 0">Text</p></div></div>`),
      { href: HREF },
    );
    const [outer, inner] = c.boxes!;
    const [p] = c.blocks;
    expect(p.boxes).toEqual([0, 1]);
    expect(outer.border.top).toEqual({ width: px(1), style: 'solid' });
    expect(inner.border).toEqual({});
    expect(inner.background).toBe('#eee');
    expect(inner.left).toBeCloseTo(px(1));
    expect(p.marginLeft).toBeCloseTo(px(1) + 0.5);
    // each box's top edge: the inner one 0.5em above the text, the outer one its margin and border above that
    expect(inner.insetTop).toBeCloseTo(0.5);
    expect(outer.insetTop).toBeCloseTo(0.5 + 0.25 + px(1));
    expect(p.insetTop).toBeCloseTo(outer.insetTop);
    expect(p.marginTop).toBe(1);
    expect(inner.insetBottom).toBeCloseTo(0.5);
    expect(outer.insetBottom).toBeCloseTo(0.5 + px(1));
    expect(p.insetBottom).toBeCloseTo(outer.insetBottom);
  });

  it('draws a heading’s bottom border and a list item’s background', () => {
    const c = htmlToBlocks(wrap(`<h2 style="border-bottom: 1px solid gray">Title</h2><ul><li style="background-color: #ffd">Item</li></ul>`), { href: HREF });
    const [h, li] = c.boxes!;
    expect(h.border).toEqual({ bottom: { width: px(1), style: 'solid', color: 'gray' } });
    expect([h.first, h.last]).toEqual([0, 0]);
    expect(li).toMatchObject({ background: '#ffd', first: 1, last: 1, border: {} });
    expect(blockText(c.blocks[1] as TextBlock)).toBe('• Item');
  });

  it('drops a box with nothing inside, keeping its margins', () => {
    const c = htmlToBlocks(wrap(`<p style="margin: 0">A</p><div style="border: 1px solid; margin: 2em 0"><span></span></div><p style="margin: 0">B</p>`), { href: HREF });
    expect(c.boxes).toBeUndefined();
    expect(c.blocks).toHaveLength(2);
    expect(c.blocks[1].marginTop).toBe(2);
    expect(c.blocks[1].boxes).toBeUndefined();
  });

  it('keeps padding as space where there is no border or background, and ignores invisible borders', () => {
    const c = htmlToBlocks(
      wrap(`<p style="padding-left: 2em; padding-top: 1em; margin-top: 0.5em">A</p><div style="border: none; background: transparent"><p>B</p></div><p style="border: 0 solid">C</p>`),
      { href: HREF },
    );
    expect(c.boxes).toBeUndefined();
    expect(c.blocks[0]).toMatchObject({ marginLeft: 2, marginTop: 1.5 });
  });

  it('opens a box at the text beside a floated picture in it, not at the picture', () => {
    const c = htmlToBlocks(
      wrap(`<p>Before</p><div style="border: 1px solid; padding: 1em"><div style="float: left; width: 5em"><img src="p.png" alt=""/></div><p>Beside</p></div>`),
      { href: HREF },
    );
    const [, pic, text] = c.blocks;
    expect(pic).toMatchObject({ kind: 'image', boxes: [0] });
    expect(pic.insetTop).toBeUndefined();
    expect(text.insetTop).toBeCloseTo(1 / 16 + 1 + 0.5);
    expect(c.boxes![0]).toMatchObject({ first: 2, last: 2 });
    // a box holding only a float is no box
    const only = htmlToBlocks(wrap(`<div style="border: 1px solid"><div style="float: left; width: 5em"><img src="p.png" alt=""/></div></div><p>After</p>`), { href: HREF });
    expect(only.boxes).toBeUndefined();
    expect(only.blocks[0].boxes).toBeUndefined();
  });

  it('draws no box around a picture that is the whole chapter (a cover page)', () => {
    const c = htmlToBlocks(wrap(`<div style="background-color: grey; padding: 1em"><img src="../Images/cover.jpg" alt="Cover"/></div>`), { href: HREF });
    expect(c.boxes).toBeUndefined();
    expect(c.blocks[0]).toMatchObject({ kind: 'image', fullPage: true });
    expect(c.blocks[0].boxes).toBeUndefined();
  });

  it('keeps boxes through the content cache', () => {
    const c = htmlToBlocks(wrap(`<div style="border: 1px dashed; background: #eee"><p>In</p></div>`), { href: HREF });
    const back = deserializeContent(serializeContent(c))!;
    expect(back.boxes).toEqual(c.boxes);
    expect(back.blocks[0]).toMatchObject({ boxes: [0], insetTop: c.blocks[0].insetTop, insetBottom: c.blocks[0].insetBottom });
  });
});

describe('border and background CSS', () => {
  it('reads border shorthands, sides and fields in order', () => {
    const css = parseInlineStyle('border: thin dashed rgb(0, 0, 255); border-left: none; border-top-width: 3px; border-right-color: red');
    expect(css.border).toEqual({
      top: { width: 3 / 16, style: 'dashed', color: 'rgb(0, 0, 255)' },
      right: { width: 1 / 16, style: 'dashed', color: 'red' },
      bottom: { width: 1 / 16, style: 'dashed', color: 'rgb(0, 0, 255)' },
      left: { width: undefined, style: 'none', color: undefined },
    });
    expect(parseInlineStyle('border-style: solid double; border-width: 0.1em').border).toEqual({
      top: { style: 'solid', width: 0.1 },
      right: { style: 'double', width: 0.1 },
      bottom: { style: 'solid', width: 0.1 },
      left: { style: 'double', width: 0.1 },
    });
    // other border properties aren't borders
    expect(parseInlineStyle('border-collapse: collapse; border-radius: 0.5em').border).toBeUndefined();
    expect(parseInlineStyle('border-radius: 8px 4px').radius).toBe(0.5);
  });

  it('reads the colour of a background', () => {
    expect(parseInlineStyle('background-color: #abc').background).toBe('#abc');
    expect(parseInlineStyle('background: url(x.png) no-repeat center / cover #fafafa').background).toBe('#fafafa');
    expect(parseInlineStyle('background: hsl(40, 50%, 90%)').background).toBe('hsl(40, 50%, 90%)');
    expect(parseInlineStyle('background: none').background).toBeNull();
    expect(parseInlineStyle('background: url(x.png)').background).toBeUndefined();
  });

  it('keeps borders and backgrounds from book CSS, but not on the page itself', () => {
    expect(readerDeclarations('border: 1px solid; background: #eee; color: blue', 'div')).toBe('border: 1px solid;background: #eee');
    expect(readerDeclarations('border: 1px solid; background: #eee', 'body')).toBe('');
  });
});

describe('vertical writing', () => {
  const doc = (htmlAttrs: string, body: string) =>
    parseXml(
      `<html xmlns="http://www.w3.org/1999/xhtml" ${htmlAttrs}><head><title>x</title></head><body>${body}</body></html>`,
      'application/xhtml+xml',
    );

  it('marks a chapter vertical from writing-mode on html or body, in book CSS or inline', () => {
    const styles = new StyleResolver([parseStyleSheet('.vrtl { -epub-writing-mode: vertical-rl; writing-mode: vertical-rl }')]);
    expect(htmlToBlocks(doc('class="vrtl"', '<p>吾輩は猫である。</p>'), { href: HREF, styles }).vertical).toBe(true);
    expect(htmlToBlocks(doc('', '<p>吾輩は猫である。</p>'), { href: HREF, styles }).vertical).toBeUndefined();
    // inline, and the older -webkit- / tb-rl spelling
    expect(htmlToBlocks(doc('style="writing-mode: vertical-rl"', '<p>x</p>'), { href: HREF }).vertical).toBe(true);
    expect(htmlToBlocks(doc('style="-webkit-writing-mode: tb-rl"', '<p>x</p>'), { href: HREF }).vertical).toBe(true);
    // body wins over html
    const bodyOverride = parseXml(
      `<html xmlns="http://www.w3.org/1999/xhtml" style="writing-mode: vertical-rl"><head><title>x</title></head><body style="writing-mode: horizontal-tb"><p>x</p></body></html>`,
      'application/xhtml+xml',
    );
    expect(htmlToBlocks(bodyOverride, { href: HREF }).vertical).toBeUndefined();
    // vertical-lr (Mongolian) stays horizontal
    expect(htmlToBlocks(doc('style="writing-mode: vertical-lr"', '<p>x</p>'), { href: HREF }).vertical).toBeUndefined();
  });

  it('keeps the vertical mark through the content cache', () => {
    const c = htmlToBlocks(doc('style="writing-mode: vertical-rl"', '<p>吾輩は猫である。</p>'), { href: HREF });
    expect(deserializeContent(serializeContent(c))!.vertical).toBe(true);
  });
});

describe('ruby', () => {
  it('keeps readings out of the text, as annotations of their base', () => {
    const c = htmlToBlocks(
      wrap(`<p>吾輩は<ruby>猫<rt>ねこ</rt></ruby>である。<ruby>名<rp>（</rp><rt>な</rt><rp>）</rp>前<rt>まえ</rt></ruby>はまだ<ruby><rb>無</rb><rt> な </rt></ruby>い。</p>`),
      { href: HREF },
    );
    const b = c.blocks[0] as TextBlock;
    expect(blockText(b)).toBe('吾輩は猫である。名前はまだ無い。');
    expect(b.ruby).toEqual([
      { start: 3, end: 4, text: 'ねこ' },
      { start: 8, end: 9, text: 'な' },
      { start: 9, end: 10, text: 'まえ' },
      { start: 13, end: 14, text: 'な' },
    ]);
    // a ruby that starts the paragraph, and an empty reading
    const first = htmlToBlocks(wrap(`<p><ruby>漢字<rt>かんじ</rt></ruby>と<ruby>仮名<rt></rt></ruby></p>`), { href: HREF }).blocks[0] as TextBlock;
    expect(blockText(first)).toBe('漢字と仮名');
    expect(first.ruby).toEqual([{ start: 0, end: 2, text: 'かんじ' }]);
  });

  it('keeps ruby through the content cache', () => {
    const c = htmlToBlocks(wrap(`<p><ruby>猫<rt>ねこ</rt></ruby></p>`), { href: HREF });
    expect((deserializeContent(serializeContent(c))!.blocks[0] as TextBlock).ruby).toEqual([{ start: 0, end: 1, text: 'ねこ' }]);
  });
});
