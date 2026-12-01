/** Port of epub.js `container.js`: finds the OPF package path in META-INF/container.xml. */
import { normalize, safeDecode } from './utils/path';
import { qs, type Document } from './utils/xml';

export const CONTAINER_PATH = 'META-INF/container.xml';

export class Container {
  packagePath = '';
  directory = '';
  encoding = '';

  constructor(containerDocument?: Document) {
    if (containerDocument) this.parse(containerDocument);
  }

  parse(containerDocument: Document): void {
    const rootfile = qs(containerDocument, 'rootfile');
    if (!rootfile) throw new Error('No RootFile Found in container.xml');
    const fullPath = rootfile.getAttribute('full-path');
    if (!fullPath) throw new Error('container.xml rootfile has no full-path');
    this.packagePath = normalize(safeDecode(fullPath)).replace(/^\/+/, '');
    const idx = this.packagePath.lastIndexOf('/');
    this.directory = idx === -1 ? '' : this.packagePath.slice(0, idx);
    this.encoding = (containerDocument as unknown as { xmlEncoding?: string }).xmlEncoding ?? '';
  }
}
