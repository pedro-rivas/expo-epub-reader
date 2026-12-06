import { EpubCFI } from '../../core/epubcfi';
import { parseXml } from '../../core/utils/xml';
import { PathMemo } from '../cfiPath';
import { blockText, cfiAt, htmlToBlocks, locateStepPosition, type TextBlock } from '../htmlToBlocks';
import { deserializeContent, serializeContent } from '../serialize';

const XHTML = `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body>
  <!-- a comment -->
  <h2 id="c1">Chapter <em>One</em></h2>
  <div class="x"><![CDATA[cdata text]]><p>First <b>bold</b> and <i id="it">italic</i> text.</p></div>
  <p hidden="hidden">hidden</p>
  <script>var x = 1;</script>
  <p>Second<br/>line <span>with <a href="#c1">a link</a></span>.</p>
  <img src="pic.png" alt="pic"/>
</body></html>`;

const BASE = '/6/4[ch1]';

describe('PathMemo', () => {
  it('matches EpubCFI.pathTo for every node', () => {
    const doc = parseXml(XHTML, 'application/xhtml+xml');
    const memo = new PathMemo();
    const walk = (n: Node) => {
      if (n.nodeType === 1 || n.nodeType === 3 || n.nodeType === 4) {
        expect(memo.path(n)).toEqual(EpubCFI.pathTo(n).steps.map((s) => ({ type: s.type, index: s.index, ...(s.id ? { id: s.id } : {}) })));
      }
      for (let c = n.firstChild; c; c = c.nextSibling) walk(c);
    };
    walk(doc.documentElement as unknown as Node);
  });
});

describe('DOM-free positions', () => {
  const doc = parseXml(XHTML, 'application/xhtml+xml');
  const content = htmlToBlocks(doc, { href: 'ch1.xhtml' });

  it('builds the same CFIs from steps as from DOM nodes', () => {
    for (const block of content.blocks) {
      const len = block.kind === 'text' ? blockText(block as TextBlock).length : 1;
      for (let i = 0; i < len; i++) {
        const viaSteps = cfiAt(block, i, BASE);
        const stripped = block.kind === 'text' ? { ...block, runs: block.runs.map((r) => ({ ...r, steps: undefined })) } : { ...block, steps: undefined };
        expect(viaSteps).toBe(cfiAt(stripped as typeof block, i, BASE));
      }
    }
  });

  it('locates CFIs from steps, including element and id targets', () => {
    const p = content.blocks.find((b) => b.kind === 'text' && blockText(b).startsWith('First')) as TextBlock;
    const at = blockText(p).indexOf('italic');
    const cfi = new EpubCFI(cfiAt(p, at, BASE)!);
    expect(locateStepPosition(content, cfi.path.steps, cfi.path.terminal.offset ?? 0)).toEqual({ block: p.index, index: at });
    const heading = EpubCFI.pathTo(doc.getElementsByTagName('h2')[0] as unknown as Node).steps;
    expect(locateStepPosition(content, heading)).toEqual({ block: 0, index: 0 });
  });

  it('survives serialization', () => {
    const restored = deserializeContent(serializeContent(content))!;
    for (const block of content.blocks) {
      const r = restored.blocks[block.index];
      expect(cfiAt(r, 0, BASE)).toBe(cfiAt(block, 0, BASE));
    }
    expect(deserializeContent('{"v":999}')).toBeUndefined();
    expect(deserializeContent('not json')).toBeUndefined();
  });
});
