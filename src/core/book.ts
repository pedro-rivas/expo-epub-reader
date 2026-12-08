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
import { EpubError } from './errors';
import { OBFUSCATION_ALGORITHMS, deobfuscateFont, type FontObfuscation } from './fonts';
import { Navigation } from './navigation';
import { Packaging, type ManifestItem, type Metadata } from './packaging';
import { PageList } from './pagelist';
import type { Section } from './section';
import { Spine } from './spine';
import { resolveExperiments, type ExperimentFlags } from '../experiments';
import { now, type MetricListener, type MetricName } from '../perf';
import { lookupMime } from './utils/mime';
import { resolve, resolveFrom } from './utils/path';
import { parseHtmlLenient, parseXml, type Document, type XmlMime } from './utils/xml';

export interface BookOpenOptions {
  /** Skip loading the nav/NCX (faster when only metadata is needed). */
  skipNavigation?: boolean;
  /** Timing metrics for open / read / parse stages. */
  onMetric?: MetricListener;
  /** Performance experiments (archive index, XHTML parser). */
  experiments?: Partial<ExperimentFlags>;
}

const ENCRYPTION_PATH = 'META-INF/encryption.xml';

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
  /** Obfuscated embedded fonts (archive path → scheme), from META-INF/encryption.xml. */
  readonly obfuscatedFonts = new Map<string, FontObfuscation>();
  isOpen = false;

  /** Receives open/read/parse timings (set by Book.open or a ReaderEngine). */
  onMetric?: MetricListener;
  experiments: ExperimentFlags = resolveExperiments();

  private constructor(readonly resources: ResourceProvider) {}

  private emit(name: MetricName, section: number, ms: number, detail?: Record<string, number>): void {
    try {
      this.onMetric?.({ name, section, ms, detail });
    } catch {
      // listener errors must not break parsing
    }
  }

  /** Open a zipped .epub from bytes, or a book from any `ResourceProvider` (e.g. unzipped files). */
  static async open(
    input: Uint8Array | ArrayBuffer | ResourceProvider,
    options: BookOpenOptions = {},
  ): Promise<Book> {
    const flags = resolveExperiments(options.experiments);
    const t0 = now();
    const provider = isProvider(input) ? input : new Archive(input, { index: flags.archiveIndex });
    const book = new Book(provider);
    book.onMetric = options.onMetric;
    book.experiments = flags;
    book.emit('index', -1, now() - t0, { entries: provider.list().length });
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
    const tOpf = now();
    if (!this.resources.has(CONTAINER_PATH)) {
      // Not a valid OCF container – try to find an OPF anywhere (some broken zips).
      const opf = this.resources.list().find((p) => p.toLowerCase().endsWith('.opf'));
      if (!opf) throw new EpubError('INVALID_CONTAINER', 'Invalid EPUB: META-INF/container.xml not found');
      this.packagePath = opf;
    } else {
      this.container.parse(await this.loadRequiredXml(CONTAINER_PATH, 'INVALID_CONTAINER'));
      this.packagePath = this.container.packagePath;
    }
    const drm = await this.detectDrm();
    if (drm) throw new EpubError('DRM_PROTECTED', `This book is protected by ${drm} and can't be opened`);
    const slash = this.packagePath.lastIndexOf('/');
    this.packageDir = slash === -1 ? '' : this.packagePath.slice(0, slash);

    this.packaging.parse(await this.loadRequiredXml(this.packagePath, 'INVALID_PACKAGE'));
    this.spine.unpack(this.packaging, this.packageDir, (section) => this.loadSection(section));
    this.cover = this.packaging.coverPath ? this.resolve(this.packaging.coverPath) : '';
    this.emit('opf', -1, now() - tOpf, { spine: this.spine.length });

    const tNav = now();
    if (!options.skipNavigation) await this.loadNavigation();
    this.emit('nav', -1, now() - tNav, { toc: this.navigation.length });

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

  /** Parse a file the book can't open without; missing or malformed → EpubError(code). */
  private async loadRequiredXml(path: string, code: 'INVALID_CONTAINER' | 'INVALID_PACKAGE'): Promise<Document> {
    if (!this.resources.has(path)) throw new EpubError(code, `Invalid EPUB: ${path} not found`);
    try {
      return await this.loadXml(path, 'application/xml');
    } catch (e) {
      throw new EpubError(code, `Invalid EPUB: ${path} is not well-formed XML`, { cause: e });
    }
  }

  /**
   * Name of the DRM scheme encrypting the book's content, or null. Font obfuscation
   * (IDPF / Adobe) also lives in encryption.xml but isn't DRM: those books open normally.
   */
  private async detectDrm(): Promise<string | null> {
    const scheme = this.resources.has('META-INF/license.lcpl')
      ? 'Readium LCP'
      : this.resources.has('META-INF/rights.xml')
        ? 'Adobe DRM'
        : 'DRM';
    if (!this.resources.has(ENCRYPTION_PATH)) return null; // nothing is encrypted
    let doc: Document;
    try {
      doc = await this.loadXml(ENCRYPTION_PATH, 'application/xml');
    } catch {
      return null; // unreadable encryption.xml: let the content decide
    }
    const items = doc.getElementsByTagNameNS('*', 'EncryptedData');
    let drm = false;
    for (let i = 0; i < items.length; i++) {
      const method = items[i].getElementsByTagNameNS('*', 'EncryptionMethod')[0];
      const algorithm = method?.getAttribute('Algorithm') ?? '';
      const ref = items[i].getElementsByTagNameNS('*', 'CipherReference')[0]?.getAttribute('URI');
      const obfuscation = OBFUSCATION_ALGORITHMS[algorithm];
      if (obfuscation) {
        if (ref) this.obfuscatedFonts.set(resolve('', ref), obfuscation);
      } else drm = true;
    }
    // every EncryptionMethod (also any outside EncryptedData): anything but font obfuscation is DRM
    const methods = doc.getElementsByTagNameNS('*', 'EncryptionMethod');
    for (let i = 0; i < methods.length; i++) {
      if (!OBFUSCATION_ALGORITHMS[methods[i].getAttribute('Algorithm') ?? '']) drm = true;
    }
    return drm ? scheme : null;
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
    const t0 = now();
    const text = await this.resources.getText(section.href);
    const t1 = now();
    this.emit('read', section.index, t1 - t0, { chars: text.length });
    const mime = section.mediaType === 'text/html' ? 'text/html' : 'application/xhtml+xml';
    const doc = this.experiments.xhtmlParser === 'htmlparser2' ? parseHtmlLenient(text) : parseXml(text, mime);
    this.emit('parse', section.index, now() - t1);
    return doc;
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

  /** Bytes of an embedded font, de-obfuscated when encryption.xml says it is obfuscated. */
  async fontBytes(path: string): Promise<Uint8Array> {
    const bytes = await this.getBytes(path);
    const scheme = this.obfuscatedFonts.get(path);
    // the key comes from the package's unique identifier (the first identifier without one)
    return scheme ? deobfuscateFont(bytes, scheme, this.packaging.uniqueIdentifier || this.metadata.identifier) : bytes;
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
    const index = this.spine.atCfiPosition(parsed.spinePos)?.index ?? parsed.spinePos;
    return Math.min(1, Math.max(0, (index + withinSection) / this.spine.length));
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
