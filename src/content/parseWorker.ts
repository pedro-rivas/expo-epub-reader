/**
 * Off-thread chapter parsing (experiment `parseThread: 'worklet'`): turn a chapter's
 * XHTML text into serialized content (see serialize.ts) in a background worklet runtime,
 * so XML parsing, CSS matching and block building don't run on the JS thread.
 *
 * Requires react-native-worklets in *bundle mode* (modules usable inside worklets). The
 * JS side passes plain strings in and gets a JSON string back.
 */

/** Linked stylesheet hrefs in a chapter's source text (cheap scan, no DOM). */
export function linkedStylesheets(text: string): string[] {
  const out: string[] = [];
  const re = /<link\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const tag = m[0];
    const rel = /\brel\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1]?.toLowerCase().split(/\s+/) ?? [];
    const href = /\bhref\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1];
    if (href && rel.includes('stylesheet') && !rel.includes('alternate')) out.push(href);
  }
  return out;
}

export interface ParseJob {
  text: string;
  mime: 'application/xhtml+xml' | 'text/html';
  href: string;
  paragraphSpacing: number;
  hideFootnotes?: boolean;
  /** Embedded font families to keep (lower-case). */
  embeddedFonts?: string[];
  /** Archive path → stylesheet text, for linked sheets (null: publisher styles off). */
  css: Record<string, string> | null;
}

/**
 * Runs on the background runtime: chapter text → serialized ChapterContent. Modules are
 * `require`d inside the worklet: in bundle mode the worklets Babel plugin forwards those
 * (relative) requires to the worker runtime, while captured imports would stay remote
 * functions of the JS runtime.
 */
export function parseChapterJob(job: ParseJob): string {
  'worklet';
  const { parseXml: parse } = require('../core/utils/xml') as typeof import('../core/utils/xml');
  const css = require('./css') as typeof import('./css');
  const { htmlToBlocks: toBlocks } = require('./htmlToBlocks') as typeof import('./htmlToBlocks');
  const { serializeContent: serialize } = require('./serialize') as typeof import('./serialize');
  const { resolveFrom: resolve } = require('../core/utils/path') as typeof import('../core/utils/path');
  const doc = parse(job.text, job.mime);
  let styles: InstanceType<typeof css.StyleResolver> | null = null;
  if (job.css) {
    const sheets: ReturnType<typeof css.parseStyleSheet>[] = [];
    for (const r of css.stylesheetRefs(doc)) {
      if ('text' in r) sheets.push(css.parseStyleSheet(r.text));
      else {
        const t = job.css[resolve(job.href, r.href.split('#')[0])];
        if (t) sheets.push(css.parseStyleSheet(t));
      }
    }
    styles = sheets.length ? new css.StyleResolver(sheets) : null;
  }
  return serialize(
    toBlocks(doc, {
      href: job.href,
      paragraphSpacing: job.paragraphSpacing,
      styles,
      hideFootnotes: job.hideFootnotes,
      embeddedFonts: job.embeddedFonts ? new Set(job.embeddedFonts) : undefined,
    }),
  );
}
