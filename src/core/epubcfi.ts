/**
 * EPUB Canonical Fragment Identifier – TypeScript port of epub.js `epubcfi.js`.
 *
 * The string half (parse / toString / compare) is a direct port. The DOM half works on
 * plain node-like objects (xmldom), not on browser `Range`s: use `EpubCFI.fromNode`,
 * `EpubCFI.fromRange({startContainer, startOffset, endContainer, endOffset})`, and
 * `cfi.resolve(document)` to go back to a `{ node, offset }`.
 *
 * Step numbering follows epub.js exactly (element steps = position among element
 * children, text steps = position among text-node children) so that CFIs are
 * interchangeable with locations saved by epub.js-based readers.
 */
import {
  DOCUMENT_NODE,
  ELEMENT_NODE,
  elementChildren,
  getElementById,
  isText,
  textNodes,
  type Document,
  type Element,
  type Node,
} from './utils/xml';

export interface CfiStep {
  type: 'element' | 'text';
  index: number;
  id?: string | null;
  tagName?: string;
}

export interface CfiTerminal {
  offset: number | null;
  assertion: string | null;
}

export interface CfiComponent {
  steps: CfiStep[];
  terminal: CfiTerminal;
}

export interface CfiRangeLike {
  startContainer: Node;
  startOffset: number;
  endContainer: Node;
  endOffset: number;
}

const emptyComponent = (): CfiComponent => ({ steps: [], terminal: { offset: null, assertion: null } });

export class EpubCFI {
  str = '';
  base: CfiComponent = emptyComponent();
  spinePos = -1;
  range = false;
  path: CfiComponent = emptyComponent();
  start: CfiComponent | null = null;
  end: CfiComponent | null = null;

  /**
   * @param cfi   a CFI string (`epubcfi(/6/4[ch1]!/4/2/1:10)`) or nothing
   * @param base  chapter component (`/6/4[ch1]`) – used by fromNode/fromRange
   */
  constructor(cfi?: string, base?: string | CfiComponent) {
    if (typeof base === 'string') this.base = EpubCFI.parseComponent(base);
    else if (base) this.base = base;
    if (typeof cfi === 'string' && cfi) {
      if (!EpubCFI.isCfiString(cfi)) throw new TypeError(`Not a valid CFI: ${cfi}`);
      this.str = cfi;
      Object.assign(this, EpubCFI.parse(cfi));
    }
  }

  // ---------------------------------------------------------------- parsing --

  static isCfiString(str: unknown): boolean {
    return typeof str === 'string' && str.indexOf('epubcfi(') === 0 && str[str.length - 1] === ')';
  }

  static parse(cfiStr: string): Pick<EpubCFI, 'spinePos' | 'range' | 'base' | 'path' | 'start' | 'end'> {
    const out = {
      spinePos: -1,
      range: false,
      base: emptyComponent(),
      path: emptyComponent(),
      start: null as CfiComponent | null,
      end: null as CfiComponent | null,
    };
    let str = cfiStr;
    if (str.indexOf('epubcfi(') === 0 && str[str.length - 1] === ')') str = str.slice(8, -1);

    const baseComponent = str.split('!')[0];
    if (!baseComponent) return out;
    out.base = EpubCFI.parseComponent(baseComponent);

    const indirection = str.split('!')[1];
    if (indirection) out.path = EpubCFI.parseComponent(indirection.split(',')[0]);

    const ranges = str.split(',');
    if (ranges.length === 3) {
      out.range = true;
      out.start = EpubCFI.parseComponent(ranges[1]);
      out.end = EpubCFI.parseComponent(ranges[2]);
    }
    out.spinePos = out.base.steps[1]?.index ?? -1;
    return out;
  }

  static parseComponent(componentStr: string): CfiComponent {
    const component = emptyComponent();
    const parts = componentStr.split(':');
    const steps = parts[0].split('/');
    if (parts.length > 1) component.terminal = EpubCFI.parseTerminal(parts.slice(1).join(':'));
    if (steps[0] === '') steps.shift();
    component.steps = steps.map((s) => EpubCFI.parseStep(s)).filter((s): s is CfiStep => !!s);
    return component;
  }

  static parseStep(stepStr: string): CfiStep | undefined {
    const brackets = stepStr.match(/\[(.*)\]/);
    const id = brackets && brackets[1] ? brackets[1] : null;
    const num = parseInt(stepStr, 10);
    if (isNaN(num)) return undefined;
    if (num % 2 === 0) return { type: 'element', index: num / 2 - 1, id };
    return { type: 'text', index: (num - 1) / 2, id };
  }

  static parseTerminal(terminalStr: string): CfiTerminal {
    const assertion = terminalStr.match(/\[(.*)\]/);
    let offset: number;
    let textAssertion: string | null = null;
    if (assertion && assertion[1]) {
      offset = parseInt(terminalStr.split('[')[0], 10);
      textAssertion = assertion[1];
    } else {
      offset = parseInt(terminalStr, 10);
    }
    return { offset: isNaN(offset) ? null : offset, assertion: textAssertion };
  }

  // -------------------------------------------------------------- stringify --

  static joinSteps(steps: CfiStep[] | undefined): string {
    if (!steps) return '';
    return steps
      .map((part) => {
        let seg = '';
        if (part.type === 'element') seg += (part.index + 1) * 2;
        if (part.type === 'text') seg += 1 + 2 * part.index;
        if (part.id) seg += `[${part.id}]`;
        return seg;
      })
      .join('/');
  }

  static segmentString(segment: CfiComponent): string {
    let s = '/' + EpubCFI.joinSteps(segment.steps);
    if (segment.terminal && segment.terminal.offset != null) s += ':' + segment.terminal.offset;
    if (segment.terminal && segment.terminal.assertion != null) s += '[' + segment.terminal.assertion + ']';
    return s;
  }

  toString(): string {
    let s = 'epubcfi(' + EpubCFI.segmentString(this.base) + '!' + EpubCFI.segmentString(this.path);
    if (this.range && this.start) s += ',' + EpubCFI.segmentString(this.start);
    if (this.range && this.end) s += ',' + EpubCFI.segmentString(this.end);
    return s + ')';
  }

  /** Chapter component for a spine item: `/6/{(index+1)*2}[idref]`. */
  static generateChapterComponent(spineNodeIndex: number, index: number, id?: string): string {
    const pos = (spineNodeIndex + 1) * 2;
    const sid = (index + 1) * 2;
    return `/${pos}/${sid}${id ? `[${id}]` : ''}`;
  }

  /** Collapse a range CFI to its start (or end) point. */
  collapse(toStart = true): this {
    if (!this.range) return this;
    const edge = toStart ? this.start : this.end;
    if (edge) {
      this.path = { steps: [...this.path.steps, ...edge.steps], terminal: edge.terminal };
    }
    this.range = false;
    this.start = null;
    this.end = null;
    return this;
  }

  // -------------------------------------------------------------- compare ----

  /** -1 if a < b, 1 if a > b, 0 if equal (document order). */
  static compare(a: string | EpubCFI, b: string | EpubCFI): -1 | 0 | 1 {
    const one = typeof a === 'string' ? new EpubCFI(a) : a;
    const two = typeof b === 'string' ? new EpubCFI(b) : b;
    if (one.spinePos > two.spinePos) return 1;
    if (one.spinePos < two.spinePos) return -1;

    const stepsA = one.range && one.start ? one.path.steps.concat(one.start.steps) : one.path.steps;
    const termA = one.range && one.start ? one.start.terminal : one.path.terminal;
    const stepsB = two.range && two.start ? two.path.steps.concat(two.start.steps) : two.path.steps;
    const termB = two.range && two.start ? two.start.terminal : two.path.terminal;

    for (let i = 0; i < stepsA.length; i++) {
      if (!stepsA[i]) return -1;
      if (!stepsB[i]) return 1;
      if (stepsA[i].index > stepsB[i].index) return 1;
      if (stepsA[i].index < stepsB[i].index) return -1;
    }
    if (stepsA.length < stepsB.length) return -1;
    const oa = termA?.offset ?? 0;
    const ob = termB?.offset ?? 0;
    if (oa > ob) return 1;
    if (oa < ob) return -1;
    return 0;
  }

  compare(a: string | EpubCFI, b: string | EpubCFI): -1 | 0 | 1 {
    return EpubCFI.compare(a, b);
  }

  // ------------------------------------------------------------ DOM → CFI ----

  static step(node: Node): CfiStep {
    const text = isText(node);
    const el = node as Element;
    return {
      id: text ? null : el.getAttribute?.('id') || null,
      tagName: text ? undefined : el.tagName,
      type: text ? 'text' : 'element',
      index: EpubCFI.position(node),
    };
  }

  static position(node: Node): number {
    const parent = node.parentNode;
    if (!parent) return -1;
    if (node.nodeType === ELEMENT_NODE) return elementChildren(parent).indexOf(node as Element);
    return textNodes(parent).indexOf(node);
  }

  /** Path from the document element down to `node` (+ optional character offset). */
  static pathTo(node: Node, offset?: number | null): CfiComponent {
    const segment = emptyComponent();
    let current: Node | null = node;
    while (current && current.parentNode && current.parentNode.nodeType !== DOCUMENT_NODE) {
      segment.steps.unshift(EpubCFI.step(current));
      current = current.parentNode;
    }
    if (offset != null && offset >= 0) {
      segment.terminal.offset = offset;
      const last = segment.steps[segment.steps.length - 1];
      if (!last || last.type !== 'text') segment.steps.push({ type: 'text', index: 0 });
    }
    return segment;
  }

  /** Like `fromNode`, from precomputed steps (see content/cfiPath.ts) — no DOM needed. */
  static fromSteps(steps: CfiStep[], base: string | CfiComponent, offset?: number | null): EpubCFI {
    const cfi = new EpubCFI(undefined, base);
    cfi.spinePos = cfi.base.steps[1]?.index ?? -1;
    const segment = emptyComponent();
    segment.steps = steps.slice();
    if (offset != null && offset >= 0) {
      segment.terminal.offset = offset;
      const last = segment.steps[segment.steps.length - 1];
      if (!last || last.type !== 'text') segment.steps.push({ type: 'text', index: 0 });
    }
    cfi.path = segment;
    return cfi;
  }

  /**
   * Range CFI between two step paths (as `fromRange` does for DOM ranges): the common
   * leading steps become the parent path, the rest the start and end components.
   */
  static fromStepRange(
    start: { steps: CfiStep[]; offset?: number | null },
    end: { steps: CfiStep[]; offset?: number | null },
    base: string | CfiComponent,
  ): EpubCFI {
    const a = EpubCFI.fromSteps(start.steps, base, start.offset).path;
    const b = EpubCFI.fromSteps(end.steps, base, end.offset).path;
    const cfi = new EpubCFI(undefined, base);
    cfi.spinePos = cfi.base.steps[1]?.index ?? -1;
    let common = 0;
    // keep at least one step in each of start and end
    while (common < a.steps.length - 1 && common < b.steps.length - 1 && equalStep(a.steps[common], b.steps[common])) common++;
    const sameEnd =
      a.steps.length === b.steps.length &&
      a.steps.every((s, i) => equalStep(s, b.steps[i])) &&
      a.terminal.offset === b.terminal.offset;
    if (sameEnd) {
      cfi.path = a;
      return cfi;
    }
    cfi.range = true;
    cfi.path = { steps: a.steps.slice(0, common), terminal: { offset: null, assertion: null } };
    cfi.start = { steps: a.steps.slice(common), terminal: a.terminal };
    cfi.end = { steps: b.steps.slice(common), terminal: b.terminal };
    return cfi;
  }

  static fromNode(node: Node, base: string | CfiComponent, offset?: number | null): EpubCFI {
    const cfi = new EpubCFI(undefined, base);
    cfi.spinePos = cfi.base.steps[1]?.index ?? -1;
    cfi.path = EpubCFI.pathTo(node, offset);
    return cfi;
  }

  static fromRange(range: CfiRangeLike, base: string | CfiComponent): EpubCFI {
    const cfi = new EpubCFI(undefined, base);
    cfi.spinePos = cfi.base.steps[1]?.index ?? -1;
    const collapsed = range.startContainer === range.endContainer && range.startOffset === range.endOffset;
    if (collapsed) {
      cfi.path = EpubCFI.pathTo(range.startContainer, range.startOffset);
      return cfi;
    }
    cfi.range = true;
    const start = EpubCFI.pathTo(range.startContainer, range.startOffset);
    const end = EpubCFI.pathTo(range.endContainer, range.endOffset);
    const common: CfiStep[] = [];
    for (let i = 0; i < start.steps.length; i++) {
      if (!equalStep(start.steps[i], end.steps[i])) break;
      if (i === start.steps.length - 1) {
        if (start.terminal.offset === end.terminal.offset) {
          common.push(start.steps[i]);
          cfi.range = false;
        }
      } else {
        common.push(start.steps[i]);
      }
    }
    cfi.path = { steps: common, terminal: cfi.range ? { offset: null, assertion: null } : start.terminal };
    if (cfi.range) {
      start.steps = start.steps.slice(common.length);
      end.steps = end.steps.slice(common.length);
      cfi.start = start;
      cfi.end = end;
    }
    return cfi;
  }

  // ------------------------------------------------------------ CFI → DOM ----

  /**
   * Find the node + character offset this CFI points to inside a chapter document.
   * For ranges, returns the start point. Falls back to `[id]` assertions when the
   * structural path doesn't match (epub.js `fixMiss` behaviour).
   */
  resolve(doc: Document): { node: Node; offset: number } | null {
    const steps = this.range && this.start ? [...this.path.steps, ...this.start.steps] : this.path.steps;
    const terminal = this.range && this.start ? this.start.terminal : this.path.terminal;
    const node = EpubCFI.walkToNode(steps, doc);
    if (!node) return null;
    return { node, offset: terminal.offset ?? 0 };
  }

  static walkToNode(steps: CfiStep[], doc: Document): Node | null {
    let container: Node | null = doc.documentElement;
    for (let i = 0; i < steps.length && container; i++) {
      const step = steps[i];
      if (step.type === 'element') {
        if (step.id) {
          const byId = getElementById(doc, step.id);
          if (byId) {
            container = byId;
            continue;
          }
        }
        container = elementChildren(container)[step.index] ?? null;
      } else {
        container = textNodes(container)[step.index] ?? container;
      }
    }
    return container;
  }
}

function equalStep(a?: CfiStep, b?: CfiStep): boolean {
  if (!a || !b) return false;
  return a.index === b.index && (a.id ?? null) === (b.id ?? null) && a.type === b.type;
}

export default EpubCFI;
