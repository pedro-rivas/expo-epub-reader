/**
 * CFI step paths computed once while walking a chapter, so positions can be turned into
 * CFIs (and CFIs back into positions) without the DOM. Numbering matches
 * `EpubCFI.pathTo`: element steps count element siblings, text steps count text/CDATA
 * siblings, `<html>` is not a step, element steps carry their `id`.
 */
import type { CfiStep } from '../core/epubcfi';
import { DOCUMENT_NODE, ELEMENT_NODE, isText, type Element, type Node } from '../core/utils/xml';

export class PathMemo {
  private paths = new Map<Node, CfiStep[]>();
  private indexes = new Map<Node, Map<Node, number>>();

  /** Steps from below `<html>` down to `node` (same as `EpubCFI.pathTo(node).steps`). */
  path(node: Node): CfiStep[] {
    const hit = this.paths.get(node);
    if (hit) return hit;
    const parent = node.parentNode as Node | null;
    let steps: CfiStep[];
    if (!parent || parent.nodeType === DOCUMENT_NODE) steps = [];
    else {
      const text = isText(node);
      const step: CfiStep = { type: text ? 'text' : 'element', index: this.indexOf(parent, node) };
      const id = text ? null : (node as Element).getAttribute?.('id');
      if (id) step.id = id;
      steps = [...this.path(parent), step];
    }
    this.paths.set(node, steps);
    return steps;
  }

  /** Position of `node` among its element siblings (elements) or text siblings (text). */
  private indexOf(parent: Node, node: Node): number {
    let map = this.indexes.get(parent);
    if (!map) {
      map = new Map();
      let el = 0;
      let tx = 0;
      const kids = parent.childNodes;
      for (let i = 0; i < kids.length; i++) {
        const k = kids[i];
        if (k.nodeType === ELEMENT_NODE) map.set(k, el++);
        else if (isText(k)) map.set(k, tx++);
      }
      this.indexes.set(parent, map);
    }
    return map.get(node) ?? -1;
  }
}

export function sameSteps(a: CfiStep[], b: CfiStep[], length = Math.max(a.length, b.length)): boolean {
  if (a.length < length || b.length < length) return false;
  for (let i = 0; i < length; i++) if (a[i].type !== b[i].type || a[i].index !== b[i].index) return false;
  return true;
}
