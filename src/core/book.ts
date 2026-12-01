/**
 * Port of epub.js `book.js`, minus rendition/storage. Opening is a single awaited step:
 *
 * ```ts
 * const book = await Book.open(bytes);
 * book.metadata.title;
 * book.navigation.toc;
 * const doc = await book.spine.get(0)!.load();
 * ```
 */
import { Archive, type ResourceProvider } from './archive';
import { CONTAINER_PATH, Container } from './container';
import { DISPLAY_OPTIONS_PATH, DisplayOptions } from './displayoptions';
import { EpubCFI } from './epubcfi';
import { Navigation } from './navigation';
import { Packaging, type ManifestItem, type Metadata } from './packaging';
import { PageList } from './pagelist';
import type { Section } from './section';
import { Spine } from './spine';
import { lookupMime } from './utils/mime';
import { resolve, resolveFrom } from './utils/path';
import { parseXml, type Document, type XmlMime } from './utils/xml';

export interface BookOpenOptions {
  /** Skip loading the nav/NCX (faster when only metadata is needed). */
  skipNavigation?: boolean;
}

export class Book {
  readonly container = new Container();
  readonly packaging = new Packaging();
  readonly spine = new Spine();
  navigation = new Navigation();
  pageList = new PageList();
  displayOptions = new DisplayOptions();
  /** Archive path of the OPF. */
  packagePath = '';
  /** Directory containing the OPF; manifest hrefs are relative to it. */
  packageDir = '';
  /** Resolved archive path of the cover image, or ''. */
  cover = '';
  isOpen = false;

  private constructor(readonly resources: ResourceProvider) {}

  /** Open a zipped .epub from bytes. */
  static async open(
    input: Uint8Array | ArrayBuffer | ResourceProvider,
    options: BookOpenOptions = {},
  ): Promise<Book> {
    const provider = isProvider(input) ? input : new Archive(input);
    const book = new Book(provider);
    await book.unpack(options);
    return book;
  }

  get metadata(): Metadata {
    return this.packaging.metadata;
  }

  get manifest(): Record<string, ManifestItem> {
    return this.packaging.manifest;
  }

  private async unpack(options: BookOpenOptions): Promise<void> {
    if (!this.resources.has(CONTAINER_PATH)) {
      // Not a valid OCF container – try to find an OPF anywhere (some broken zips).
      const opf = this.resources.list().find((p) => p.toLowerCase().endsWith('.opf'));
      if (!opf) throw new Error('Invalid EPUB: META-INF/container.xml not found');
      this.packagePath = opf;
    } else {
      this.container.parse(await this.loadXml(CONTAINER_PATH, 'application/xml'));
      this.packagePath = this.container.packagePath;
    }
    const slash = this.packagePath.lastIndexOf('/');
    this.packageDir = slash === -1 ? '' : this.packagePath.slice(0, slash);

    this.packaging.parse(await this.loadXml(this.packagePath, 'application/xml'));
    this.spine.unpack(this.packaging, this.packageDir, (section) => this.loadSection(section));
    this.cover = this.packaging.coverPath ? this.resolve(this.packaging.coverPath) : '';

    if (!options.skipNavigation) await this.loadNavigation();

    if (!this.metadata.layout && this.resources.has(DISPLAY_OPTIONS_PATH)) {
      try {
        this.displayOptions = new DisplayOptions(await this.loadXml(DISPLAY_OPTIONS_PATH, 'application/xml'));
        if (this.displayOptions.fixedLayout === 'true') this.metadata.layout = 'pre-paginated';
      } catch {
        // optional file – ignore parse errors
      }
    }
    this.isOpen = true;
  }

  private async loadNavigation(): Promise<void> {
    const candidates = [this.packaging.navPath, this.packaging.ncxPath].filter(Boolean);
    for (const rel of candidates) {
      const path = this.resolve(rel);
      if (!this.resources.has(path)) continue;
      try {
        const mime: XmlMime = path.toLowerCase().endsWith('.ncx') ? 'application/xml' : 'application/xhtml+xml';
        const doc = await this.loadXml(path, mime);
        const nav = new Navigation(doc, path);
        if (nav.length === 0 && rel !== candidates[candidates.length - 1]) continue; // empty nav: try NCX
        this.navigation = nav;
        this.pageList = new PageList(doc, path);
        if (!this.pageList.items.length && this.packaging.ncxPath && rel !== this.packaging.ncxPath) {
          // EPUB3 nav without page-list: NCX may still carry one
          const ncxPath = this.resolve(this.packaging.ncxPath);
          if (this.resources.has(ncxPath)) {
            this.pageList = new PageList(await this.loadXml(ncxPath, 'application/xml'), ncxPath);
          }
        }
        return;
      } catch {
        // malformed nav; try the next candidate
      }
    }
  }

  private async loadSection(section: Section): Promise<Document> {
    const text = await this.resources.getText(section.href);
    const mime = section.mediaType === 'text/html' ? 'text/html' : 'application/xhtml+xml';
    return parseXml(text, mime);
  }

  /** Resolve a manifest-relative href (relative to the OPF) to an archive path. */
  resolve(href: string): string {
    return resolve(this.packageDir, href);
  }

  /** Resolve an href that appears inside the file `fromPath`. */
  resolveFrom(fromPath: string, href: string): string {
    return resolveFrom(fromPath, href);
  }

  async loadXml(path: string, mime: XmlMime = 'application/xml'): Promise<Document> {
    return parseXml(await this.resources.getText(path), mime);
  }

  getText(path: string): Promise<string> {
    return this.resources.getText(path);
  }

  getBytes(path: string): Promise<Uint8Array> {
    return this.resources.getBytes(path);
  }

  has(path: string): boolean {
    return this.resources.has(path);
  }

  /** MIME type of an archive path, from the manifest when possible. */
  mimeOf(path: string): string {
    const item = Object.values(this.manifest).find((m) => this.resolve(m.href) === path);
    return item?.type || lookupMime(path);
  }

  /** Cover image bytes, or null when the book has none. */
  async coverBytes(): Promise<Uint8Array | null> {
    if (!this.cover || !this.has(this.cover)) return null;
    return this.getBytes(this.cover);
  }

  /** Section by index, href, `#idref` or CFI. */
  section(target?: number | string): Section | undefined {
    return this.spine.get(target);
  }

  /** Stable key for persisting reading state. */
  key(): string {
    const id = this.packaging.uniqueIdentifier || this.metadata.identifier || this.metadata.title;
    return `epub:${id}`;
  }

  /** Approximate progress through the book for a CFI (by spine position). */
  percentageFromCfi(cfi: string, withinSection = 0): number {
    const parsed = new EpubCFI(cfi);
    if (!this.spine.length) return 0;
    return Math.min(1, Math.max(0, (parsed.spinePos + withinSection) / this.spine.length));
  }

  destroy(): void {
    this.spine.each((s) => s.unload());
    this.resources.destroy?.();
    this.isOpen = false;
  }
}

function isProvider(input: unknown): input is ResourceProvider {
  return !!input && typeof (input as ResourceProvider).getBytes === 'function';
}

/** epub.js-style factory. */
export function openBook(input: Uint8Array | ArrayBuffer | ResourceProvider, options?: BookOpenOptions) {
  return Book.open(input, options);
}
