/**
 * Port of epub.js `navigation.js`: table of contents from an EPUB3 nav document
 * (`<nav epub:type="toc">`) or an EPUB2 NCX, plus landmarks.
 *
 * Difference from epub.js: hrefs are resolved against the nav/NCX file, so `href` is a
 * full archive path (`OEBPS/Text/ch1.xhtml#s2`) that can be passed to `Spine.get()`.
 */
import { resolveFrom } from './utils/path';
import {
  cleanText,
  epubType,
  filterChildren,
  firstChild,
  localName,
  qs,
  qsa,
  querySelectorByType,
  type Document,
  type Element,
} from './utils/xml';

export interface NavItem {
  id: string;
  /** Resolved archive path including the fragment. */
  href: string;
  label: string;
  subitems: NavItem[];
  parent?: string;
  /** Depth in the tree, 0 for top-level items. */
  depth: number;
}

export interface Landmark {
  href: string;
  label: string;
  type?: string;
}

export class Navigation {
  toc: NavItem[] = [];
  landmarks: Landmark[] = [];
  length = 0;
  private tocByHref = new Map<string, NavItem>();
  private tocById = new Map<string, NavItem>();
  private landmarksByType = new Map<string, Landmark>();

  /**
   * @param doc   nav XHTML or NCX document
   * @param path  archive path of that document, used to resolve hrefs
   */
  constructor(doc?: Document, path = '') {
    if (doc) this.parse(doc, path);
  }

  parse(doc: Document, path = ''): void {
    const html = qs(doc, 'html');
    const ncx = qs(doc, 'ncx');
    if (html) {
      this.toc = this.parseNav(doc, path);
      this.landmarks = this.parseLandmarks(doc, path);
    } else if (ncx) {
      this.toc = this.parseNcx(doc, path);
    }
    this.length = 0;
    this.tocByHref.clear();
    this.tocById.clear();
    this.unpack(this.toc);
  }

  private unpack(items: NavItem[]): void {
    for (const item of items) {
      if (item.href && !this.tocByHref.has(item.href)) this.tocByHref.set(item.href, item);
      if (item.id && !this.tocById.has(item.id)) this.tocById.set(item.id, item);
      this.length++;
      if (item.subitems.length) this.unpack(item.subitems);
    }
  }

  /** `get()` returns the toc, `get('#id')` by id, `get(href)` by resolved href. */
  get(): NavItem[];
  get(target: string): NavItem | undefined;
  get(target?: string): NavItem[] | NavItem | undefined {
    if (!target) return this.toc;
    if (target.startsWith('#')) return this.tocById.get(target.slice(1));
    return this.tocByHref.get(target) ?? this.tocById.get(target);
  }

  landmark(type: string): Landmark | undefined {
    return this.landmarksByType.get(type);
  }

  /** Depth-first flattened toc. */
  flatten(): NavItem[] {
    const out: NavItem[] = [];
    const walk = (items: NavItem[]) => {
      for (const i of items) {
        out.push(i);
        walk(i.subitems);
      }
    };
    walk(this.toc);
    return out;
  }

  forEach(fn: (item: NavItem, index: number) => void): void {
    this.toc.forEach(fn);
  }

  // ---- EPUB3 nav -------------------------------------------------------------

  parseNav(navHtml: Document, path: string): NavItem[] {
    // Prefer epub:type="toc"; some books only have a bare <nav> or role="doc-toc".
    const navElement =
      querySelectorByType(navHtml, 'nav', 'toc') ??
      qsa(navHtml, 'nav').find((n) => n.getAttribute('role') === 'doc-toc') ??
      qs(navHtml, 'nav');
    if (!navElement) return [];
    const list = firstChild(navElement, 'ol') ?? qs(navElement, 'ol');
    if (!list) return [];
    return this.parseNavList(list, path, undefined, 0);
  }

  private parseNavList(list: Element, path: string, parent: string | undefined, depth: number): NavItem[] {
    const out: NavItem[] = [];
    for (const li of filterChildren(list, 'li')) {
      const item = this.navItem(li, path, parent, depth);
      if (item) out.push(item);
    }
    return out;
  }

  private navItem(li: Element, path: string, parent: string | undefined, depth: number): NavItem | undefined {
    const content = firstChild(li, 'a') ?? firstChild(li, 'span');
    if (!content) return undefined;
    const rawHref = content.getAttribute('href') || '';
    const href = rawHref ? resolveFrom(path, rawHref) : '';
    const id = li.getAttribute('id') || href || cleanText(content);
    const nested = firstChild(li, 'ol');
    return {
      id,
      href,
      label: cleanText(content),
      subitems: nested ? this.parseNavList(nested, path, id, depth + 1) : [],
      parent,
      depth,
    };
  }

  parseLandmarks(navHtml: Document, path: string): Landmark[] {
    const navElement = querySelectorByType(navHtml, 'nav', 'landmarks');
    if (!navElement) return [];
    const list: Landmark[] = [];
    for (const li of qsa(navElement, 'li')) {
      const a = firstChild(li, 'a');
      if (!a) continue;
      const lm: Landmark = {
        href: resolveFrom(path, a.getAttribute('href') || ''),
        label: cleanText(a),
        type: epubType(a) || undefined,
      };
      list.push(lm);
      if (lm.type) for (const t of lm.type.split(/\s+/)) this.landmarksByType.set(t, lm);
    }
    return list;
  }

  // ---- EPUB2 NCX -------------------------------------------------------------

  parseNcx(tocXml: Document, path: string): NavItem[] {
    const navMap = qs(tocXml, 'navMap');
    if (!navMap) return [];
    const walk = (parentEl: Element, parent: string | undefined, depth: number): NavItem[] =>
      filterChildren(parentEl, 'navPoint').map((np, i) => {
        const content = qs(np, 'content');
        const src = content?.getAttribute('src') || '';
        const href = src ? resolveFrom(path, src) : '';
        const label = cleanText(qs(np, 'navLabel'));
        const id = np.getAttribute('id') || `${parent ?? 'np'}-${i}`;
        return { id, href, label, parent, depth, subitems: walk(np, id, depth + 1) };
      });
    return walk(navMap, undefined, 0);
  }
}

/** Helper used by pagelist / tests. */
export function isNavPoint(el: Element): boolean {
  return localName(el) === 'navpoint';
}
