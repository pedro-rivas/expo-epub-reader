/**
 * XML helpers built on @xmldom/xmldom.
 *
 * Port of the parsing/query helpers from epub.js `utils/core.js` (`parse`, `qs`, `qsa`,
 * `qsp`, `querySelectorByType`, `filterChildren`, `indexOfElementNode`). Unlike the
 * browser, xmldom has no `querySelector`, so everything is done by tag/attribute walks.
 *
 * Fixes vs. epub.js under xmldom:
 *  - `qsp` matches `properties` as a space separated token list (`nav scripted`).
 *  - element lookups by id use `getElementById` instead of `querySelector('#id')`.
 */
import { DOMImplementation, DOMParser } from '@xmldom/xmldom';
import type { Document, Element, Node } from '@xmldom/xmldom';
import { Parser as HtmlParser } from 'htmlparser2';

export type { Document, Element, Node };

export const NS = {
  XHTML: 'http://www.w3.org/1999/xhtml',
  OPS: 'http://www.idpf.org/2007/ops',
  DC: 'http://purl.org/dc/elements/1.1/',
  OPF: 'http://www.idpf.org/2007/opf',
  XML: 'http://www.w3.org/XML/1998/namespace',
} as const;

export const ELEMENT_NODE = 1;
export const TEXT_NODE = 3;
export const CDATA_SECTION_NODE = 4;
export const COMMENT_NODE = 8;
export const DOCUMENT_NODE = 9;

export type XmlMime = 'text/xml' | 'application/xml' | 'application/xhtml+xml' | 'text/html';

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/**
 * Parse markup. XHTML is parsed as XML first; if that fails (malformed books are
 * common) we retry with xmldom's lenient HTML mode.
 */
export function parseXml(text: string, mime: XmlMime = 'application/xml'): Document {
  const source = stripBom(text);
  const quiet = (level: 'warning' | 'error' | 'fatalError', message: string) => {
    if (level === 'fatalError') throw new Error(message);
  };
  if (mime === 'text/html') return parseHtmlLenient(source);
  try {
    return new DOMParser({ onError: quiet }).parseFromString(source, mime);
  } catch (e) {
    if (mime === 'application/xhtml+xml') return parseHtmlLenient(source);
    throw e;
  }
}

const VOID_ELEMENTS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr',
]);

/**
 * Tag-soup tolerant HTML parsing: htmlparser2 handles implicit closing, void
 * elements and HTML entities; we build an xmldom Document from its SAX events so the
 * rest of the code sees the same DOM API regardless of how the chapter was parsed.
 */
export function parseHtmlLenient(source: string): Document {
  const doc = new DOMImplementation().createDocument(NS.XHTML, 'html', null);
  const root = doc.documentElement!;
  let current: Element = root;
  const stack: Element[] = [];
  let sawHtml = false;
  const parser = new HtmlParser(
    {
      onopentag(name, attribs) {
        const tag = name.toLowerCase();
        if (tag === 'html' && !sawHtml) {
          sawHtml = true;
          for (const [k, v] of Object.entries(attribs)) setAttr(root, k, v);
          stack.push(root);
          return;
        }
        const el = doc.createElementNS(NS.XHTML, tag);
        for (const [k, v] of Object.entries(attribs)) setAttr(el, k, v);
        current.appendChild(el);
        if (!VOID_ELEMENTS.has(tag)) {
          stack.push(current);
          current = el;
        }
      },
      ontext(text) {
        current.appendChild(doc.createTextNode(text));
      },
      onclosetag(name) {
        const tag = name.toLowerCase();
        if (VOID_ELEMENTS.has(tag)) return;
        if (tag === 'html') return;
        current = stack.pop() ?? root;
      },
    },
    { decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: false, recognizeSelfClosing: true },
  );
  parser.write(source);
  parser.end();
  return doc;
}

function setAttr(el: Element, name: string, value: string): void {
  try {
    if (name.startsWith('xmlns')) return;
    if (name === 'epub:type') el.setAttributeNS(NS.OPS, name, value);
    else if (name.startsWith('xml:')) el.setAttributeNS(NS.XML, name, value);
    else el.setAttribute(name, value);
  } catch {
    // invalid attribute names in tag soup – drop them
  }
}

/** Local (un-prefixed, lower-cased) element name. */
export function localName(node: Node): string {
  const n = (node as Element).localName || node.nodeName || '';
  const idx = n.indexOf(':');
  return (idx === -1 ? n : n.slice(idx + 1)).toLowerCase();
}

export function isElement(node: Node | null | undefined): node is Element {
  return !!node && node.nodeType === ELEMENT_NODE;
}

export function isText(node: Node | null | undefined): boolean {
  return !!node && (node.nodeType === TEXT_NODE || node.nodeType === CDATA_SECTION_NODE);
}

/** Element children (xmldom 0.9 has `children`, but older parsers may not). */
export function elementChildren(node: Node): Element[] {
  const out: Element[] = [];
  const kids = node.childNodes;
  for (let i = 0; i < kids.length; i++) {
    const k = kids[i];
    if (k.nodeType === ELEMENT_NODE) out.push(k as Element);
  }
  return out;
}

/** All descendant elements whose local name equals `name` (namespace agnostic). */
export function qsa(root: Node, name: string): Element[] {
  const target = name.toLowerCase();
  const out: Element[] = [];
  const walk = (node: Node) => {
    const kids = node.childNodes;
    if (!kids) return;
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i];
      if (k.nodeType !== ELEMENT_NODE) continue;
      if (localName(k) === target) out.push(k as Element);
      walk(k);
    }
  };
  walk(root);
  return out;
}

/** First descendant element by local name. */
export function qs(root: Node, name: string): Element | null {
  const target = name.toLowerCase();
  let found: Element | null = null;
  const walk = (node: Node): boolean => {
    const kids = node.childNodes;
    if (!kids) return false;
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i];
      if (k.nodeType !== ELEMENT_NODE) continue;
      if (localName(k) === target) {
        found = k as Element;
        return true;
      }
      if (walk(k)) return true;
    }
    return false;
  };
  walk(root);
  return found;
}

const TOKEN_ATTRS = new Set(['properties', 'rel', 'class', 'epub:type']);

/**
 * First element matching tag + attribute values. Token-list attributes
 * (`properties`, `rel`, `class`) match if the value is one of the tokens.
 */
export function qsp(root: Node, name: string, props: Record<string, string>): Element | null {
  for (const el of qsa(root, name)) {
    let ok = true;
    for (const [attr, value] of Object.entries(props)) {
      const actual = el.getAttribute(attr);
      if (actual == null) {
        ok = false;
        break;
      }
      if (TOKEN_ATTRS.has(attr)) {
        if (!hasToken(actual, value)) {
          ok = false;
          break;
        }
      } else if (actual !== value) {
        ok = false;
        break;
      }
    }
    if (ok) return el;
  }
  return null;
}

export function hasToken(list: string | null | undefined, token: string): boolean {
  if (!list) return false;
  return list.split(/\s+/).includes(token);
}

/** `epub:type` attribute, regardless of how the namespace was declared. */
export function epubType(el: Element): string {
  return el.getAttributeNS(NS.OPS, 'type') || el.getAttribute('epub:type') || '';
}

/** First `<name epub:type="type">`. */
export function querySelectorByType(root: Node, name: string, type: string): Element | null {
  for (const el of qsa(root, name)) {
    if (hasToken(epubType(el), type)) return el;
  }
  return null;
}

/** Direct children with the given local name. */
export function filterChildren(el: Node, name: string): Element[] {
  const target = name.toLowerCase();
  return elementChildren(el).filter((c) => localName(c) === target);
}

export function firstChild(el: Node, name: string): Element | null {
  return filterChildren(el, name)[0] ?? null;
}

/** Index of an element among its parent's element children. */
export function indexOfElementNode(el: Node): number {
  const parent = el.parentNode;
  if (!parent) return -1;
  return elementChildren(parent).indexOf(el as Element);
}

export function textContent(node: Node | null | undefined): string {
  if (!node) return '';
  return node.textContent ?? '';
}

/** textContent with (ASCII/HTML) whitespace collapsed and trimmed; keeps &nbsp;. */
export function cleanText(node: Node | null | undefined): string {
  return textContent(node)
    .replace(/[ \t\n\r\f]+/g, ' ')
    .replace(/^[ \t\n\r\f]+|[ \t\n\r\f]+$/g, '');
}

/** getElementById that also works on documents parsed without DTD id info. */
export function getElementById(doc: Document | Node, id: string): Element | null {
  const asDoc = doc as Document;
  if (typeof asDoc.getElementById === 'function') {
    const hit = asDoc.getElementById(id);
    if (hit) return hit;
  }
  let found: Element | null = null;
  const walk = (node: Node) => {
    if (found) return;
    for (const el of elementChildren(node)) {
      if (el.getAttribute('id') === id || el.getAttribute('xml:id') === id) {
        found = el;
        return;
      }
      walk(el);
    }
  };
  walk(doc);
  return found;
}

/** Text nodes that are direct children of `parent`. */
export function textNodes(parent: Node): Node[] {
  const out: Node[] = [];
  const kids = parent.childNodes;
  for (let i = 0; i < kids.length; i++) {
    if (isText(kids[i])) out.push(kids[i]);
  }
  return out;
}

/** The `<body>` element of an (X)HTML document, or the document element. */
export function bodyOf(doc: Document): Element | null {
  return qs(doc, 'body') ?? doc.documentElement;
}
