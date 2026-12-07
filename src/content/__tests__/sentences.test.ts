import { parseXml } from '../../core/utils/xml';
import { blockText, htmlToBlocks, type ChapterContent, type TextBlock } from '../htmlToBlocks';
import { alignSpokenWord, sentenceIndexAt, sentencesOf, sentenceSubrange } from '../sentences';

const chapter = (body: string): ChapterContent =>
  htmlToBlocks(parseXml(`<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>t</title></head><body>${body}</body></html>`, 'application/xhtml+xml'), {
    href: 'ch1.xhtml',
  });

const texts = (body: string) => sentencesOf(chapter(body)).map((s) => s.text);

describe('sentencesOf', () => {
  it('splits paragraphs into sentences and keeps headings separate', () => {
    expect(texts('<h1>Chapter One</h1><p>It was late. She ran home! Did anyone see?</p><p>No.</p>')).toEqual([
      'Chapter One',
      'It was late.',
      'She ran home!',
      'Did anyone see?',
      'No.',
    ]);
    expect(sentencesOf(chapter('<h1>Chapter One</h1><p>Text.</p>')).map((s) => s.heading)).toEqual([true, false]);
  });

  it('keeps abbreviations, initials, numbers and ellipses inside sentences', () => {
    expect(texts('<p>Mr. Darcy met Dr. J. R. Watson at 3.15 p.m. on Baker St. in the U.S. He was late.</p>')).toEqual([
      'Mr. Darcy met Dr. J. R. Watson at 3.15 p.m. on Baker St. in the U.S.',
      'He was late.',
    ]);
    expect(texts('<p>Wait… what was that? Nothing...</p>')).toEqual(['Wait… what was that?', 'Nothing...']);
  });

  it('keeps closing quotes with their sentence and dialogue tags with the quote', () => {
    expect(texts('<p>“Where are you going?” she asked. “Home!” He left.</p>')).toEqual([
      '“Where are you going?” she asked.',
      '“Home!”',
      'He left.',
    ]);
  });

  it('splits CJK text at full stops without spaces', () => {
    expect(texts('<p>今日は晴れです。明日は雨？はい。</p>')).toEqual(['今日は晴れです。', '明日は雨？', 'はい。']);
  });

  it('skips lines without words and leaves note markers out of the spoken text', () => {
    const content = chapter('<p>* * *</p><p>The treaty<a epub:type="noteref" href="#n1">1</a> was signed. Then peace.</p>');
    const s = sentencesOf(content);
    expect(s.map((x) => x.text)).toEqual(['The treaty was signed.', 'Then peace.']);
    // the range still covers the marker, and offsets skip it
    const p = content.blocks[s[0].range.start.block] as TextBlock;
    expect(blockText(p).slice(s[0].range.start.index, s[0].range.end.index)).toBe('The treaty1 was signed.');
    expect(s[0].offsets[10]).toBe(11); // the space after "treaty" sits after the "1"
  });

  it('splits sentences longer than maxLength at clause and word breaks', () => {
    const long = Array.from({ length: 40 }, (_, i) => `clause number ${i} goes on`).join(', ') + '.';
    const s = sentencesOf(chapter(`<p>${long}</p>`), { maxLength: 120 });
    expect(s.length).toBeGreaterThan(5);
    expect(s.every((x) => x.text.length <= 120)).toBe(true);
    expect(s.map((x) => x.text).join(' ')).toBe(long);
    expect(s.slice(0, -1).every((x) => x.text.endsWith(','))).toBe(true);
  });

  it('maps positions to sentences and spoken words back to content', () => {
    const content = chapter('<p>One two. Three <em>four</em> five.</p><p>Six.</p>');
    const s = sentencesOf(content);
    const p = s[1].range.start.block;
    expect(sentenceIndexAt(s, { block: p, index: 0 })).toBe(0);
    expect(sentenceIndexAt(s, { block: p, index: 8 })).toBe(1); // the space between sentences
    expect(sentenceIndexAt(s, { block: p, index: 12 })).toBe(1);
    expect(sentenceIndexAt(s, { block: p + 1, index: 3 })).toBe(2);
    expect(sentenceIndexAt(s, { block: p + 1, index: 4 })).toBe(-1);
    // "four" as reported by a speech engine (spoken chars 6..10 of "Three four five.")
    const word = sentenceSubrange(s[1], 6, 10)!;
    expect(blockText(content.blocks[p] as TextBlock).slice(word.start.index, word.end.index)).toBe('four');
    expect(sentenceSubrange(s[1], 30, 40)).toBeUndefined();
  });

  it('snaps drifting word positions reported by a speech engine to real words', () => {
    const text = 'Team at https://www.pgdp.net (This file was made available by the University.';
    const available = text.indexOf('available');
    expect(alignSpokenWord(text, available, 9)).toBe(available); // exact
    expect(alignSpokenWord(text, available + 4, 9)).toBe(available); // iOS after a URL: 4 ahead
    expect(alignSpokenWord(text, available - 3, 9)).toBe(available); // behind
    // drifted onto the start of another word ("by"), which is too short for 9 characters
    expect(alignSpokenWord(text, text.indexOf('by'), 9)).toBe(available);
    const date = 'Release date: May';
    expect(alignSpokenWord(date, 9, 5)).toBe(8); // length includes the colon
    // nothing of that length nearby: the word containing the position
    expect(alignSpokenWord(text, available + 4, 30)).toBe(available);
  });
});
