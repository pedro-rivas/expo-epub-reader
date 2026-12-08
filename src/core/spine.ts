/** Port of epub.js `spine.js`: ordered list of Sections with lookup helpers. */
import { EpubCFI } from './epubcfi';
import type { Packaging } from './packaging';
import { Section, type DocumentLoader } from './section';
import { lookupMime } from './utils/mime';
import { resolve, safeDecode, stripFragment } from './utils/path';

export class Spine {
  spineItems: Section[] = [];
  private byHref = new Map<string, number>();
  private byIdref = new Map<string, number>();
  /**
   * Section index by CFI spine position: a CFI's spine step is the itemref's place in the
   * OPF spine, which differs from the section index once a broken entry is skipped.
   */
  private byCfiPos = new Map<number, number>();

  get length(): number {
    return this.spineItems.length;
  }

  /**
   * @param packaging parsed OPF
   * @param opfDir    directory of the OPF (manifest hrefs are relative to it)
   * @param loader    loads a section's document
   */
  unpack(packaging: Packaging, opfDir: string, loader: DocumentLoader): void {
    packaging.spine.forEach((ref, index) => {
      const item = packaging.manifest[ref.idref];
      if (!item) return; // broken spine entry; epub.js also skips these
      const href = resolve(opfDir, item.href);
      const section = new Section(
        {
          idref: ref.idref,
          href,
          manifestHref: item.href,
          mediaType: item.type || lookupMime(href),
          index: this.spineItems.length,
          linear: ref.linear === 'yes',
          properties: [...ref.properties, ...item.properties],
          cfiBase: EpubCFI.generateChapterComponent(packaging.spineNodeIndex, index, ref.idref),
        },
        loader,
      );
      this.byCfiPos.set(index, this.spineItems.length);
      this.append(section);
    });

    // Link linear navigation (skips linear="no" items, as epub.js does)
    this.spineItems.forEach((section, i) => {
      section.prev = () => {
        for (let j = i - 1; j >= 0; j--) if (this.spineItems[j].linear) return this.spineItems[j];
        return undefined;
      };
      section.next = () => {
        for (let j = i + 1; j < this.spineItems.length; j++) if (this.spineItems[j].linear) return this.spineItems[j];
        return undefined;
      };
    });
  }

  private append(section: Section): void {
    const idx = this.spineItems.length;
    this.spineItems.push(section);
    const keys = [section.href, section.manifestHref, encodeURI(section.href), safeDecode(section.href)];
    for (const k of keys) if (!this.byHref.has(k)) this.byHref.set(k, idx);
    this.byIdref.set(section.idref, idx);
  }

  /**
   * Get a section by spine index, href (fragment ignored, encoded or decoded),
   * `#idref`, or a CFI string. With no argument returns the first linear section.
   */
  get(target?: number | string): Section | undefined {
    if (target === undefined || target === null) return this.first();
    if (typeof target === 'number') return this.spineItems[target];
    if (EpubCFI.isCfiString(target)) {
      return this.atCfiPosition(new EpubCFI(target).spinePos);
    }
    if (target.startsWith('#')) {
      const idx = this.byIdref.get(target.slice(1));
      return idx === undefined ? undefined : this.spineItems[idx];
    }
    const href = stripFragment(target);
    const idx = this.byHref.get(href) ?? this.byHref.get(safeDecode(href)) ?? this.byHref.get(encodeURI(href));
    if (idx !== undefined) return this.spineItems[idx];
    // last resort: numeric strings
    if (/^\d+$/.test(target)) return this.spineItems[parseInt(target, 10)];
    return undefined;
  }

  /** The section a CFI's spine position (`EpubCFI.spinePos`) points at. */
  atCfiPosition(spinePos: number): Section | undefined {
    const idx = this.byCfiPos.get(spinePos);
    return idx === undefined ? undefined : this.spineItems[idx];
  }

  first(): Section | undefined {
    return this.spineItems.find((s) => s.linear) ?? this.spineItems[0];
  }

  last(): Section | undefined {
    for (let i = this.spineItems.length - 1; i >= 0; i--) if (this.spineItems[i].linear) return this.spineItems[i];
    return this.spineItems[this.spineItems.length - 1];
  }

  each(fn: (section: Section, index: number) => void): void {
    this.spineItems.forEach(fn);
  }
}
