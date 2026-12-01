/** Port of epub.js `displayoptions.js` (META-INF/com.apple.ibooks.display-options.xml). */
import { cleanText, qs, qsa, type Document } from './utils/xml';

export const DISPLAY_OPTIONS_PATH = 'META-INF/com.apple.ibooks.display-options.xml';

export class DisplayOptions {
  interactive = '';
  fixedLayout = '';
  openToSpread = '';
  orientationLock = '';

  constructor(doc?: Document) {
    if (doc) this.parse(doc);
  }

  parse(doc: Document): this {
    const root = qs(doc, 'display_options');
    if (!root) return this;
    for (const el of qsa(root, 'option')) {
      const value = cleanText(el);
      switch (el.getAttribute('name')) {
        case 'interactive':
          this.interactive = value;
          break;
        case 'fixed-layout':
          this.fixedLayout = value;
          break;
        case 'open-to-spread':
          this.openToSpread = value;
          break;
        case 'orientation-lock':
          this.orientationLock = value;
          break;
      }
    }
    return this;
  }
}
