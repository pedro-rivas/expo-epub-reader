/**
 * Parser coverage: is every piece of text and every image in the EPUB source present in
 * the reader's blocks? Platform-independent (no Skia), so it runs in Node:
 *
 *   npx jest --roots qa        (from the repo root)
 *
 * Text is compared without whitespace and case-insensitively, in chunks of a few words,
 * so inline-tag spacing and block reordering (sidenotes, captions) don't count as missing.
 * Writes example/qa-results/2026-12-01/parser-coverage.json and logs a summary. Report only: it
 * doesn't fail on findings.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';

import { StyleResolver, parseStyleSheet, stylesheetRefs } from '../src/content/css';
import { blockText, htmlToBlocks } from '../src/content/htmlToBlocks';
import { Book } from '../src/core';
import { resolveFrom } from '../src/core/utils/path';

const BOOKS = ['alice-illustrated', 'wuthering-heights-epub2', 'crime-and-punishment'];
const ROOT = join(__dirname, '..', 'example');

/** Content the reader skips on purpose (metadata, scripts). */
const SKIP = new Set(['head', 'script', 'style', 'title', 'noscript', 'template', 'meta', 'link']);
/** Content the reader doesn't render (v1): reported separately, not as missing text. */
const UNSUPPORTED = new Set(['object', 'audio', 'video', 'math', 'iframe', 'button', 'input', 'select', 'textarea', 'svg']);

const SOFT_HYPHEN = new RegExp(String.fromCharCode(0xad), 'g');
const strip = (s: string) => s.normalize('NFC').replace(SOFT_HYPHEN, '').replace(/\s+/g, '').toLowerCase();

function source(doc: Document) {
  const words: string[] = [];
  let images = 0;
  const unsupported: Record<string, number> = {};
  const walk = (n: Node) => {
    if (n.nodeType === 3 || n.nodeType === 4) {
      words.push(...(n.nodeValue ?? '').split(/\s+/).filter(Boolean));
      return;
    }
    if (n.nodeType !== 1) return;
    const name = ((n as Element).localName ?? n.nodeName).toLowerCase();
    if (SKIP.has(name)) return;
    if (name === 'img') images++;
    if (UNSUPPORTED.has(name)) {
      unsupported[name] = (unsupported[name] ?? 0) + 1;
      if (name === 'svg') images += (n as Element).getElementsByTagName('image').length;
      return;
    }
    for (let c = n.firstChild; c; c = c.nextSibling) walk(c);
  };
  const body = doc.getElementsByTagName('body')[0];
  if (body) walk(body);
  return { words, images, unsupported };
}

interface Missing {
  book: string;
  chapter: string;
  after: string;
  text: string;
}

test('parser coverage of the example books', async () => {
  const report: Record<string, unknown> = {};
  const missing: Missing[] = [];
  for (const id of BOOKS) {
    const book = await Book.open(new Uint8Array(readFileSync(join(ROOT, 'assets/books', `${id}.epub`))));
    let sourceChars = 0;
    let missingChars = 0;
    let sourceImages = 0;
    let imageBlocks = 0;
    const unsupported: Record<string, number> = {};
    for (const section of book.spine.spineItems) {
      const doc = await section.load();
      const src = source(doc as unknown as Document);
      // the book's stylesheets, loaded like ReaderEngine does (display:none may hide text)
      const sheets = [];
      for (const r of stylesheetRefs(doc as never)) {
        if ('text' in r) sheets.push(parseStyleSheet(r.text));
        else {
          const path = resolveFrom(section.href, r.href);
          if (book.has(path)) sheets.push(parseStyleSheet(await book.getText(path)));
        }
      }
      const styles = sheets.length ? new StyleResolver(sheets) : null;
      const content = htmlToBlocks(doc, { href: section.href, paragraphSpacing: 1, styles });
      const got = strip(content.blocks.map((b) => (b.kind === 'text' ? blockText(b) : '')).join(''));
      sourceImages += src.images;
      imageBlocks += content.blocks.filter((b) => b.kind === 'image').length;
      for (const [k, v] of Object.entries(src.unsupported)) unsupported[k] = (unsupported[k] ?? 0) + v;
      let ptr = 0;
      let run: Missing | null = null;
      const CHUNK = 5;
      for (let i = 0; i < src.words.length; i += CHUNK) {
        const raw = src.words.slice(i, i + CHUNK);
        const chunk = strip(raw.join(''));
        if (!chunk) continue;
        sourceChars += chunk.length;
        let at = got.indexOf(chunk, ptr);
        if (at < 0) at = got.indexOf(chunk); // reordered (sidenote, caption)
        if (at >= 0) {
          if (at >= ptr) ptr = at + chunk.length;
          run = null;
          continue;
        }
        missingChars += chunk.length;
        if (!run) {
          run = { book: id, chapter: section.href, after: src.words.slice(Math.max(0, i - 6), i).join(' '), text: '' };
          missing.push(run);
        }
        run.text += (run.text ? ' ' : '') + raw.join(' ');
      }
      section.unload();
    }
    report[id] = { sourceChars, missingChars, sourceImages, imageBlocks, unsupported };
    book.destroy();
  }
  const out = join(ROOT, 'qa-results', '2026-12-01');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'parser-coverage.json'), JSON.stringify({ report, missing }, null, 2));
   
  console.log(JSON.stringify(report, null, 2), `\n${missing.length} missing runs`, missing.slice(0, 15));
});
