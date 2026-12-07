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
