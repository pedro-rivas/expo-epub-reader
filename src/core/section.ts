/**
 * Port of epub.js `section.js`: one spine item (chapter). Rendering hooks and browser
 * `Range` usage are dropped; search works on xmldom text nodes.
 */
import { EpubCFI } from './epubcfi';
import { bodyOf, isText, type Document, type Node } from './utils/xml';

export interface SectionInit {
  idref: string;
  /** Resolved archive path. */
  href: string;
  /** Manifest href as written in the OPF. */
  manifestHref: string;
  mediaType: string;
  index: number;
  linear: boolean;
  properties: string[];
  cfiBase: string;
}

export interface SearchResult {
  cfi: string;
  excerpt: string;
}

export type DocumentLoader = (section: Section) => Promise<Document>;

export class Section implements SectionInit {
  idref: string;
  href: string;
  manifestHref: string;
  mediaType: string;
  index: number;
  linear: boolean;
  properties: string[];
  cfiBase: string;
  /** Linked by Spine for linear navigation. */
  next: () => Section | undefined = () => undefined;
  prev: () => Section | undefined = () => undefined;

  document?: Document;
  private loading?: Promise<Document>;

  constructor(init: SectionInit, private readonly loader: DocumentLoader) {
    this.idref = init.idref;
    this.href = init.href;
    this.manifestHref = init.manifestHref;
    this.mediaType = init.mediaType;
    this.index = init.index;
    this.linear = init.linear;
    this.properties = init.properties;
    this.cfiBase = init.cfiBase;
  }

  /** Load and parse the chapter document (cached). */
  load(): Promise<Document> {
    if (this.document) return Promise.resolve(this.document);
    if (!this.loading) {
      this.loading = this.loader(this).then(
        (doc) => {
          this.document = doc;
          return doc;
        },
        (err) => {
          this.loading = undefined;
          throw err;
        },
      );
    }
    return this.loading;
  }

  unload(): void {
    this.document = undefined;
    this.loading = undefined;
  }

  /** Build a CFI for a node (+offset) in this section's document. */
  cfiFromNode(node: Node, offset?: number): string {
    return EpubCFI.fromNode(node, this.cfiBase, offset).toString();
  }

  /** CFI string pointing at the start of this section. */
  cfiStart(): string {
    return `epubcfi(${this.cfiBase}!/4/2)`;
  }

  /**
   * Case-insensitive search for `query` in this section's text nodes.
   * Like epub.js `find()`: matches inside one text node only.
   */
  async find(query: string, excerptLimit = 150): Promise<SearchResult[]> {
    const doc = await this.load();
    const results: SearchResult[] = [];
    const q = query.toLowerCase();
    if (!q) return results;
    const walk = (node: Node) => {
      const kids = node.childNodes;
      for (let i = 0; i < kids.length; i++) {
        const k = kids[i];
        if (isText(k)) {
          const text = k.nodeValue ?? '';
          const lower = text.toLowerCase();
          let pos = lower.indexOf(q);
          while (pos !== -1) {
            const cfi = EpubCFI.fromRange(
              { startContainer: k, startOffset: pos, endContainer: k, endOffset: pos + q.length },
              this.cfiBase,
            ).toString();
            const half = Math.floor(excerptLimit / 2);
            const start = Math.max(0, pos - half);
            const excerpt =
              (start > 0 ? '…' : '') +
              text.slice(start, pos + q.length + half).trim() +
              (pos + q.length + half < text.length ? '…' : '');
            results.push({ cfi, excerpt });
            pos = lower.indexOf(q, pos + q.length);
          }
        } else if (k.childNodes && k.childNodes.length) {
          walk(k);
        }
      }
    };
    const body = bodyOf(doc);
    if (body) walk(body);
    return results;
  }
}
