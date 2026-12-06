/** Port of epub.js `packaging.js`: Open Packaging Format (OPF) parser. */
import { EpubError } from './errors';
import {
  NS,
  cleanText,
  epubType,
  getElementById,
  hasToken,
  indexOfElementNode,
  qs,
  qsa,
  qsp,
  type Document,
  type Element,
} from './utils/xml';

export interface ManifestItem {
  id: string;
  /** href exactly as written in the OPF (relative to the OPF directory). */
  href: string;
  type: string;
  overlay: string;
  properties: string[];
  fallback?: string;
}

export interface SpineItemRef {
  id: string | null;
  idref: string;
  linear: 'yes' | 'no';
  properties: string[];
  index: number;
}

export interface Metadata {
  title: string;
  /** First creator (epub.js compatible). */
  creator: string;
  /** All creators in document order. */
  creators: string[];
  contributors: string[];
  description: string;
  pubdate: string;
  publisher: string;
  identifier: string;
  language: string;
  rights: string;
  subjects: string[];
  modified_date: string;
  layout: string;
  orientation: string;
  flow: string;
  viewport: string;
  media_active_class: string;
  spread: string;
  /** `ltr` | `rtl` | `` from spine@page-progression-direction. */
  direction: string;
  /** EPUB version from package@version (`2.0`, `3.0`, …). */
  version: string;
}

export class Packaging {
  manifest: Record<string, ManifestItem> = {};
  navPath = '';
  ncxPath = '';
  coverPath = '';
  spineNodeIndex = 0;
  spine: SpineItemRef[] = [];
  metadata: Metadata = emptyMetadata();
  uniqueIdentifier = '';

  constructor(packageDocument?: Document) {
    if (packageDocument) this.parse(packageDocument);
  }

  parse(packageDocument: Document): this {
    if (!packageDocument) throw new EpubError('INVALID_PACKAGE', 'Invalid EPUB: package document not found');
    const metadataNode = qs(packageDocument, 'metadata');
    if (!metadataNode) throw new EpubError('INVALID_PACKAGE', 'Invalid EPUB: package document has no <metadata>');
    const manifestNode = qs(packageDocument, 'manifest');
    if (!manifestNode) throw new EpubError('INVALID_PACKAGE', 'Invalid EPUB: package document has no <manifest>');
    const spineNode = qs(packageDocument, 'spine');
    if (!spineNode) throw new EpubError('INVALID_PACKAGE', 'Invalid EPUB: package document has no <spine>');

    this.manifest = this.parseManifest(manifestNode);
    this.navPath = this.findNavPath(manifestNode);
    this.ncxPath = this.findNcxPath(manifestNode, spineNode);
    this.coverPath = this.findCoverPath(packageDocument, manifestNode);
    this.spineNodeIndex = indexOfElementNode(spineNode);
    this.spine = this.parseSpine(spineNode);
    this.uniqueIdentifier = this.findUniqueIdentifier(packageDocument);
    this.metadata = this.parseMetadata(metadataNode);
    this.metadata.direction = spineNode.getAttribute('page-progression-direction') || '';
    this.metadata.version = packageDocument.documentElement?.getAttribute('version') || '';
    return this;
  }

  parseMetadata(xml: Element): Metadata {
    const m = emptyMetadata();
    m.title = this.getElementText(xml, 'title');
    m.creators = this.getElementTexts(xml, 'creator');
    m.creator = m.creators[0] ?? '';
    m.contributors = this.getElementTexts(xml, 'contributor');
    m.description = this.getElementText(xml, 'description');
    m.pubdate = this.getElementText(xml, 'date');
    m.publisher = this.getElementText(xml, 'publisher');
    m.identifier = this.getElementText(xml, 'identifier');
    m.language = this.getElementText(xml, 'language');
    m.rights = this.getElementText(xml, 'rights');
    m.subjects = this.getElementTexts(xml, 'subject');
    m.modified_date = this.getPropertyText(xml, 'dcterms:modified');
    m.layout = this.getPropertyText(xml, 'rendition:layout');
    m.orientation = this.getPropertyText(xml, 'rendition:orientation');
    m.flow = this.getPropertyText(xml, 'rendition:flow');
    m.viewport = this.getPropertyText(xml, 'rendition:viewport');
    m.media_active_class = this.getPropertyText(xml, 'media:active-class');
    m.spread = this.getPropertyText(xml, 'rendition:spread');
    return m;
  }

  parseManifest(manifestXml: Element): Record<string, ManifestItem> {
    const manifest: Record<string, ManifestItem> = {};
    for (const item of qsa(manifestXml, 'item')) {
      const id = item.getAttribute('id') || '';
      const properties = item.getAttribute('properties') || '';
      manifest[id] = {
        id,
        href: item.getAttribute('href') || '',
        type: item.getAttribute('media-type') || '',
        overlay: item.getAttribute('media-overlay') || '',
        properties: properties.trim() ? properties.trim().split(/\s+/) : [],
        fallback: item.getAttribute('fallback') || undefined,
      };
    }
    return manifest;
  }

  parseSpine(spineXml: Element): SpineItemRef[] {
    return qsa(spineXml, 'itemref').map((item, index) => {
      const props = (item.getAttribute('properties') || '').trim();
      return {
        id: item.getAttribute('id'),
        idref: item.getAttribute('idref') || '',
        linear: item.getAttribute('linear') === 'no' ? 'no' : 'yes',
        properties: props ? props.split(/\s+/) : [],
        index,
      };
    });
  }

  findUniqueIdentifier(packageXml: Document): string {
    const id = packageXml.documentElement?.getAttribute('unique-identifier');
    if (!id) return '';
    const el = getElementById(packageXml, id);
    if (!el) return '';
    const name = (el.localName || el.nodeName).replace(/^.*:/, '');
    if (name === 'identifier' && (el.namespaceURI === NS.DC || el.nodeName.startsWith('dc:'))) {
      return cleanText(el);
    }
    return '';
  }

  /** EPUB3: manifest item with the `nav` property. */
  findNavPath(manifestNode: Element): string {
    const node = qsp(manifestNode, 'item', { properties: 'nav' });
    return node?.getAttribute('href') || '';
  }

  /** EPUB2: NCX by media type, falling back to spine@toc (OPF 2.0.1 §2.4.1.2). */
  findNcxPath(manifestNode: Element, spineNode: Element): string {
    let node = qsp(manifestNode, 'item', { 'media-type': 'application/x-dtbncx+xml' });
    if (!node) {
      const tocId = spineNode.getAttribute('toc');
      if (tocId) node = qsa(manifestNode, 'item').find((i) => i.getAttribute('id') === tocId) ?? null;
    }
    return node?.getAttribute('href') || '';
  }

  /**
   * EPUB3 `properties="cover-image"`, then EPUB2 `<meta name="cover" content="id">`,
   * then a last-resort heuristic on manifest ids/hrefs containing "cover".
   */
  findCoverPath(packageXml: Document, manifestNode: Element): string {
    const epub3 = qsp(manifestNode, 'item', { properties: 'cover-image' });
    if (epub3) return epub3.getAttribute('href') || '';

    const metaCover = qsp(packageXml, 'meta', { name: 'cover' });
    if (metaCover) {
      const coverId = metaCover.getAttribute('content') || '';
      const cover = qsa(manifestNode, 'item').find((i) => i.getAttribute('id') === coverId);
      if (cover) return cover.getAttribute('href') || '';
      // Some books put the href itself in content
      if (/\.(jpe?g|png|gif|webp|svg)$/i.test(coverId)) return coverId;
    }

    const guess = qsa(manifestNode, 'item').find((i) => {
      const type = i.getAttribute('media-type') || '';
      const tag = `${i.getAttribute('id')} ${i.getAttribute('href')}`.toLowerCase();
      return type.startsWith('image/') && tag.includes('cover');
    });
    return guess?.getAttribute('href') || '';
  }

  /** Manifest item lookup by property token (e.g. `nav`, `cover-image`, `mathml`). */
  itemsWithProperty(property: string): ManifestItem[] {
    return Object.values(this.manifest).filter((i) => i.properties.includes(property));
  }

  private dcElements(xml: Element, tag: string): Element[] {
    const found = xml.getElementsByTagNameNS(NS.DC, tag);
    const out: Element[] = [];
    for (let i = 0; i < found.length; i++) out.push(found[i]);
    if (out.length) return out;
    // Books that forget to declare the dc namespace
    return qsa(xml, tag).filter((e) => e.nodeName.includes(':') || e.nodeName === tag);
  }

  getElementText(xml: Element, tag: string): string {
    const el = this.dcElements(xml, tag)[0];
    return el ? cleanText(el) : '';
  }

  getElementTexts(xml: Element, tag: string): string[] {
    return this.dcElements(xml, tag)
      .map((e) => cleanText(e))
      .filter(Boolean);
  }

  getPropertyText(xml: Element, property: string): string {
    const el = qsa(xml, 'meta').find((m) => m.getAttribute('property') === property);
    return el ? cleanText(el) : '';
  }
}

export function emptyMetadata(): Metadata {
  return {
    title: '',
    creator: '',
    creators: [],
    contributors: [],
    description: '',
    pubdate: '',
    publisher: '',
    identifier: '',
    language: '',
    rights: '',
    subjects: [],
    modified_date: '',
    layout: '',
    orientation: '',
    flow: '',
    viewport: '',
    media_active_class: '',
    spread: '',
    direction: '',
    version: '',
  };
}

// re-export for consumers that inspect epub:type on nav docs
export { epubType, hasToken };
