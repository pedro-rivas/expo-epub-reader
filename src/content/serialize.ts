/**
 * Chapter content ⇄ JSON, for the persistent content cache. DOM nodes are dropped (runs
 * and images keep their CFI steps, see cfiPath.ts), run styles are interned in a table
 * (restored as shared objects so the typesetter's per-style caches still hit), and
 * per-character source offsets are run-length encoded.
 */
import type { Block, Box, ChapterContent, Run } from './htmlToBlocks';
import type { RunStyle } from './styles';
import type { CfiStep } from '../core/epubcfi';

/** Bump when the content model or htmlToBlocks output changes. */
export const CONTENT_FORMAT = 11;

type SSteps = (string | number)[]; // [type+index('e3'/'t0'), id?]…, compact

interface SRun {
  t: string;
  s: number;
  h?: string;
  /** Note reference link. */
  n?: 1;
  p?: SSteps;
  /** Offsets as [start, length] pairs: offsets start, start+1, … */
  o?: number[];
}

interface SerializedContent {
  v: number;
  href: string;
  styles: RunStyle[];
  blocks: (Omit<Block, 'node' | 'steps' | 'runs'> & { p?: SSteps; runs?: SRun[] })[];
  anchors: [string, { block: number; index: number }][];
  boxes?: Box[];
  vertical?: 1;
}

function packSteps(steps: CfiStep[]): SSteps {
  const out: SSteps = [];
  for (const s of steps) out.push(`${s.type === 'text' ? 't' : 'e'}${s.index}${s.id ? `#${s.id}` : ''}`);
  return out;
}

function unpackSteps(p: SSteps): CfiStep[] {
  return p.map((x) => {
    const str = String(x);
    const hash = str.indexOf('#');
    const head = hash === -1 ? str : str.slice(0, hash);
    const step: CfiStep = { type: head[0] === 't' ? 'text' : 'element', index: Number(head.slice(1)) };
    if (hash !== -1) step.id = str.slice(hash + 1);
    return step;
  });
}

function packOffsets(o: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < o.length; ) {
    let j = i + 1;
    while (j < o.length && o[j] === o[j - 1] + 1) j++;
    out.push(o[i], j - i);
    i = j;
  }
  return out;
}

function unpackOffsets(p: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < p.length; i += 2) for (let k = 0; k < p[i + 1]; k++) out.push(p[i] + k);
  return out;
}

export function serializeContent(content: ChapterContent): string {
  const styles: RunStyle[] = [];
  const styleIndex = new Map<RunStyle, number>();
  const intern = (s: RunStyle) => {
    let i = styleIndex.get(s);
    if (i === undefined) {
      i = styles.length;
      styles.push(s);
      styleIndex.set(s, i);
    }
    return i;
  };
  const blocks = content.blocks.map((b) => {
    if (b.kind === 'text') {
      const { runs, ...rest } = b;
      return {
        ...rest,
        runs: runs.map((r: Run) => {
          const sr: SRun = { t: r.text, s: intern(r.style) };
          if (r.href) sr.h = r.href;
          if (r.noteref) sr.n = 1;
          if (r.steps) sr.p = packSteps(r.steps);
          if (r.offsets) sr.o = packOffsets(r.offsets);
          return sr;
        }),
      };
    }
    if (b.kind === 'image') {
      const { node: _node, steps, ...rest } = b;
      return steps ? { ...rest, p: packSteps(steps) } : rest;
    }
    return b;
  });
  const doc: SerializedContent = { v: CONTENT_FORMAT, href: content.href, styles, blocks, anchors: [...content.anchors] };
  if (content.boxes?.length) doc.boxes = content.boxes;
  if (content.vertical) doc.vertical = 1;
  return JSON.stringify(doc);
}

/** Restore content; returns undefined for another format version or malformed data. */
export function deserializeContent(json: string): ChapterContent | undefined {
  let doc: SerializedContent;
  try {
    doc = JSON.parse(json);
  } catch {
    return undefined;
  }
  if (!doc || doc.v !== CONTENT_FORMAT || !Array.isArray(doc.blocks)) return undefined;
  const styles = doc.styles;
  const blocks = doc.blocks.map((b) => {
    if (b.kind === 'text') {
      const { runs, ...rest } = b as typeof b & { runs: SRun[] };
      return {
        ...rest,
        runs: runs.map((r) => {
          const run: Run = { text: r.t, style: styles[r.s] };
          if (r.h) run.href = r.h;
          if (r.n) run.noteref = true;
          if (r.p) run.steps = unpackSteps(r.p);
          if (r.o) run.offsets = unpackOffsets(r.o);
          return run;
        }),
      };
    }
    if (b.kind === 'image') {
      const { p, ...rest } = b as typeof b & { p?: SSteps };
      return p ? { ...rest, steps: unpackSteps(p) } : rest;
    }
    return b;
  }) as Block[];
  const content: ChapterContent = { href: doc.href, blocks, anchors: new Map(doc.anchors) };
  if (doc.boxes?.length) content.boxes = doc.boxes;
  if (doc.vertical) content.vertical = true;
  return content;
}
