/** Port of epub.js `pagelist.js`: print page-list from nav (EPUB3) or NCX pageList (EPUB2). */
import { EpubCFI } from './epubcfi';
import { resolveFrom } from './utils/path';
import { cleanText, firstChild, qs, qsa, querySelectorByType, type Document, type Element } from './utils/xml';

export interface PageListItem {
  href: string;
  /** Page label as printed (may be roman numerals). */
  label: string;
  /** Numeric page or NaN. */
  page: number;
  cfi?: string;
}

export class PageList {
  items: PageListItem[] = [];
  pages: number[] = [];
  locations: string[] = [];
  firstPage = 0;
  lastPage = 0;
  totalPages = 0;

  constructor(doc?: Document, path = '') {
    if (doc) this.items = this.parse(doc, path);
    if (this.items.length) this.process();
  }

  parse(doc: Document, path: string): PageListItem[] {
    if (qs(doc, 'html')) return this.parseNav(doc, path);
    if (qs(doc, 'ncx')) return this.parseNcx(doc, path);
    return [];
  }

  parseNav(doc: Document, path: string): PageListItem[] {
    const nav = querySelectorByType(doc, 'nav', 'page-list');
    if (!nav) return [];
    return qsa(nav, 'li')
      .map((li) => firstChild(li, 'a'))
      .filter((a): a is Element => !!a)
      .map((a) => {
        const raw = a.getAttribute('href') || '';
        const label = cleanText(a);
        const item: PageListItem = { href: resolveFrom(path, raw), label, page: parseInt(label, 10) };
        if (raw.includes('epubcfi')) item.cfi = raw.split('#')[1];
        return item;
      });
  }

  parseNcx(doc: Document, path: string): PageListItem[] {
    const pageList = qs(doc, 'pageList');
    if (!pageList) return [];
    return qsa(pageList, 'pageTarget').map((pt) => {
      const label = cleanText(qs(pt, 'navLabel')) || pt.getAttribute('value') || '';
      const src = qs(pt, 'content')?.getAttribute('src') || '';
      return { href: resolveFrom(path, src), label, page: parseInt(label || pt.getAttribute('value') || '', 10) };
    });
  }

  private process(): void {
    for (const item of this.items) {
      this.pages.push(item.page);
      if (item.cfi) this.locations.push(item.cfi);
    }
    const numeric = this.pages.filter((p) => !isNaN(p));
    this.firstPage = numeric[0] ?? 0;
    this.lastPage = numeric[numeric.length - 1] ?? 0;
    this.totalPages = this.lastPage - this.firstPage;
  }

  /** Page whose CFI is the last one <= `cfi`, or -1. */
  pageFromCfi(cfi: string): number {
    if (!this.locations.length) return -1;
    let found = -1;
    for (let i = 0; i < this.locations.length; i++) {
      if (EpubCFI.compare(this.locations[i], cfi) <= 0) found = i;
      else break;
    }
    return found === -1 ? this.pages[0] : this.pages[found];
  }

  cfiFromPage(page: number | string): string | -1 {
    const pg = typeof page === 'number' ? page : parseInt(page, 10);
    const idx = this.pages.indexOf(pg);
    return idx !== -1 && this.locations[idx] ? this.locations[idx] : -1;
  }

  pageFromPercentage(percent: number): number {
    return Math.round(this.totalPages * percent);
  }

  percentageFromPage(page: number): number {
    if (!this.totalPages) return 0;
    return Math.round(((page - this.firstPage) / this.totalPages) * 1000) / 1000;
  }

  percentageFromCfi(cfi: string): number {
    return this.percentageFromPage(this.pageFromCfi(cfi));
  }
}
