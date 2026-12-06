/**
 * Footnote / endnote text for popups: given the element a note reference points at,
 * find the note around it and return its text without the link back to the reference.
 */
import { ELEMENT_NODE, TEXT_NODE, epubType, getElementById, localName, type Document, type Element, type Node } from '../core/utils/xml';

/** Elements that can hold a whole note. */
const NOTE_CONTAINERS = new Set(['aside', 'li', 'p', 'div', 'section', 'dd', 'dt', 'td', 'blockquote', 'footer', 'note', 'span']);
/** Never return these as "the note" (they hold the whole chapter or several notes). */
const TOO_BIG = new Set(['body', 'html', 'ol', 'ul', 'dl', 'table', 'tbody', 'main', 'article']);
const SKIP = new Set(['script', 'style', 'head', 'title']);
/** Text of a link back to the reference: an arrow or the note's own number. */
const BACKLINK_TEXT = /^[\s[(]*(↩︎?|↩|↑|⬆|\^|return|back|\d{1,4}|[*†‡§¶]{1,3}|[a-z])[\s\])\].:]*$/i;

/** Paragraph boundary inside a note (source newlines are just whitespace). */
const BREAK = '\u2029';

const isEl = (n: Node | null | undefined): n is Element => !!n && n.nodeType === ELEMENT_NODE;

/**
 * The note an id points at: the element itself when it can hold a note, otherwise its
 * nearest note-like ancestor (a `<p>` around an `<a id="fn1">`, an `<li>` endnote…).
 */
export function noteElement(doc: Document, id: string): Element | undefined {
  let el: Element | null = getElementById(doc, id);
  if (!el) return undefined;
  for (let e: Element | null = el; e; e = isEl(e.parentNode) ? (e.parentNode as Element) : null) {
    const tag = localName(e);
    if (TOO_BIG.has(tag)) break;
    // a <span id> marker inside a paragraph is not the note: keep climbing to the block
    if (NOTE_CONTAINERS.has(tag) && !(tag === 'span' && e === el && hasBlockParent(e))) return e;
  }
  // an id on a big container (e.g. a whole endnotes <section>): use the element itself
  el = getElementById(doc, id);
  return el && !TOO_BIG.has(localName(el)) ? el : undefined;
}

function hasBlockParent(e: Element): boolean {
  const p = e.parentNode;
  return isEl(p) && NOTE_CONTAINERS.has(localName(p)) && localName(p) !== 'span';
}

/** A link back to the note reference (it shouldn't appear in the popup). */
function isBacklink(a: Element): boolean {
  if (/\bbacklink\b/.test(epubType(a)) || /\bdoc-backlink\b/.test(a.getAttribute('role') ?? '')) return true;
  const href = a.getAttribute('href') ?? '';
  return href.includes('#') && BACKLINK_TEXT.test(a.textContent ?? '');
}

/** Plain text of a note, without backlinks, whitespace collapsed; paragraphs on new lines. */
export function noteText(note: Element): string {
  const parts: string[] = [];
  const walk = (n: Node) => {
    for (let c = n.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === TEXT_NODE || c.nodeType === 4) parts.push(c.nodeValue ?? '');
      else if (isEl(c)) {
        const tag = localName(c);
        if (SKIP.has(tag)) continue;
        if (tag === 'a' && isBacklink(c)) continue;
        if (tag === 'br') {
          parts.push(BREAK);
          continue;
        }
        const block = tag === 'p' || tag === 'div' || tag === 'li' || tag === 'blockquote';
        if (block && parts.length) parts.push(BREAK);
        walk(c);
        if (block) parts.push(BREAK);
      }
    }
  };
  walk(note);
  return parts
    .join('')
    .split(BREAK)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
    .replace(/^[.:)\]]\s*/, ''); // "1. Text" with the "1" link removed leaves ". Text"
}
