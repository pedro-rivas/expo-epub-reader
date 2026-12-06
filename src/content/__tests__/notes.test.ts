import * as fs from 'fs';
import * as path from 'path';

import { Book } from '../../core/book';
import { parseXml } from '../../core/utils/xml';
import { blockText, htmlToBlocks, type Run, type TextBlock } from '../htmlToBlocks';
import { noteElement, noteText } from '../notes';
import { deserializeContent, serializeContent } from '../serialize';

const SAMPLE = path.resolve(__dirname, '../../../example/assets/samples/footnotes.epub');

const xhtml = (body: string) =>
  parseXml(
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>t</title></head><body>${body}</body></html>`,
    'application/xhtml+xml',
  );

const links = (body: string) => {
  const content = htmlToBlocks(xhtml(body), { href: 'OEBPS/ch.xhtml' });
  return content.blocks
    .filter((b): b is TextBlock => b.kind === 'text')
    .flatMap((b) => b.runs)
    .filter((r: Run) => r.href)
    .map((r) => ({ text: r.text.trim(), noteref: !!r.noteref }));
};

describe('note references', () => {
  it('recognises marked-up and plain superscript note references', () => {
    expect(links('<p>A<a epub:type="noteref" href="#fn1">1</a></p>')).toEqual([{ text: '1', noteref: true }]);
    expect(links('<p>A<a role="doc-noteref" href="notes.xhtml#n2">[2]</a></p>')).toEqual([{ text: '[2]', noteref: true }]);
    expect(links('<p>A<sup><a href="notes.xhtml#x">3</a></sup></p>')).toEqual([{ text: '3', noteref: true }]);
    expect(links('<p>A<a href="notes.xhtml#x"><sup>*</sup></a></p>')).toEqual([{ text: '*', noteref: true }]);
    expect(links('<p>A<a href="notes.xhtml#fn12">12</a></p>')).toEqual([{ text: '12', noteref: true }]);
    expect(links('<p>A<a class="footnote-ref" href="notes.xhtml#x">†</a></p>')).toEqual([{ text: '†', noteref: true }]);
  });

  it('leaves ordinary links alone', () => {
    expect(links('<p><a href="ch2.xhtml#c1">Chapter One</a></p>')).toEqual([{ text: 'Chapter One', noteref: false }]);
    expect(links('<p><a href="ch2.xhtml#c1">12</a></p>')).toEqual([{ text: '12', noteref: false }]); // a page number, not superscript
    expect(links('<p><sup><a href="https://example.com/#1">1</a></sup></p>')).toEqual([{ text: '1', noteref: false }]);
    expect(links('<p><sup><a href="ch2.xhtml">1</a></sup></p>')).toEqual([{ text: '1', noteref: false }]); // no fragment
  });

  it('survives the content cache', () => {
    const content = htmlToBlocks(xhtml('<p>A<a epub:type="noteref" href="#fn1">1</a></p>'), { href: 'ch.xhtml' });
    const restored = deserializeContent(serializeContent(content))!;
    expect((restored.blocks[0] as TextBlock).runs.find((r) => r.href)?.noteref).toBe(true);
  });

  it('hides footnote asides only when asked', () => {
    const doc = xhtml('<p>Text<a epub:type="noteref" href="#fn1">1</a></p><aside epub:type="footnote" id="fn1"><p>The note.</p></aside><aside><p>A sidebar.</p></aside>');
    const text = (hide: boolean) =>
      htmlToBlocks(doc, { href: 'ch.xhtml', hideFootnotes: hide })
        .blocks.filter((b): b is TextBlock => b.kind === 'text')
        .map(blockText);
    expect(text(false)).toEqual(['Text1', 'The note.', 'A sidebar.']);
    expect(text(true)).toEqual(['Text1', 'A sidebar.']);
  });
});

describe('note text', () => {
  it('finds the note around an id and drops links back', () => {
    const doc = xhtml(`
      <aside epub:type="footnote" id="fn1"><p>First <i>note</i>.</p></aside>
      <ol><li epub:type="endnote" id="n2"><p>Second note. <a epub:type="backlink" href="ch.xhtml#r2">↩</a></p></li></ol>
      <p id="fn3"><a href="ch.xhtml#r3">3</a>. Third note.</p>
      <p><span id="fn4"></span><a href="ch.xhtml#r4">[4]</a> Fourth note,
         on two lines.</p>
      <div id="fn5"><p>Fifth, part one.</p><p>Part two.</p></div>`);
    const note = (id: string) => noteText(noteElement(doc, id)!);
    expect(note('fn1')).toBe('First note.');
    expect(note('n2')).toBe('Second note.');
    expect(note('fn3')).toBe('Third note.');
    expect(note('fn4')).toBe('Fourth note, on two lines.');
    expect(note('fn5')).toBe('Fifth, part one.\nPart two.');
    expect(noteElement(doc, 'missing')).toBeUndefined();
  });
});

(fs.existsSync(SAMPLE) ? describe : describe.skip)('footnote sample book', () => {
  it('has all three note styles, each resolvable to its note', async () => {
    const book = await Book.open(new Uint8Array(fs.readFileSync(SAMPLE)));
    const refs: { href: string; label: string }[] = [];
    for (const s of book.spine.spineItems) {
      const content = htmlToBlocks(await s.load(), { href: s.href, hideFootnotes: true });
      for (const b of content.blocks) {
        if (b.kind !== 'text') continue;
        for (const r of b.runs) if (r.noteref) refs.push({ href: r.href!, label: r.text.trim() });
        expect(blockText(b)).not.toContain('She started the notebook'); // the aside is hidden
      }
    }
    expect(refs.map((r) => r.label)).toEqual(['1', '2', '3']);
    const texts = [];
    for (const r of refs) {
      const [p, id] = r.href.split('#');
      texts.push(noteText(noteElement(await book.spine.get(p)!.load(), id)!));
    }
    expect(texts[0]).toMatch(/^She started the notebook at nine years old/);
    expect(texts[1]).toBe('The customs house closed in 1911. Its ledgers record every cargo landed in the town for sixty years.');
    expect(texts[2]).toMatch(/^Green cloth was used/);
  });
});
