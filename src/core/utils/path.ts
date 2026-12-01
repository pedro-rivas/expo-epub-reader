/**
 * POSIX-style path helpers for paths inside an EPUB container.
 *
 * Replaces epub.js' `utils/path.js` + `utils/url.js` (which relied on `path-webpack`
 * and `window.location`). All archive paths are root-relative WITHOUT a leading slash
 * and URI-decoded, e.g. `OEBPS/Text/chapter 1.xhtml`.
 */

const ABSOLUTE_URL = /^[a-z][a-z0-9+.-]*:/i;

/** True for `http://…`, `data:…`, `mailto:…` etc. */
export function isAbsoluteUrl(href: string): boolean {
  return ABSOLUTE_URL.test(href);
}

/** decodeURIComponent that never throws on malformed input. */
export function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Collapse `.`, `..` and duplicate slashes. Keeps a leading `/` if present. */
export function normalize(path: string): string {
  const isAbs = path.startsWith('/');
  const out: string[] = [];
  for (const part of path.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (out.length && out[out.length - 1] !== '..') out.pop();
      else if (!isAbs) out.push('..');
      continue;
    }
    out.push(part);
  }
  const joined = out.join('/');
  return isAbs ? `/${joined}` : joined;
}

/** Directory portion of a path (`a/b/c.xhtml` -> `a/b`, `c.xhtml` -> ``). */
export function dirname(path: string): string {
  const clean = stripFragment(stripQuery(path));
  const idx = clean.lastIndexOf('/');
  return idx === -1 ? '' : clean.slice(0, idx);
}

/** Last path segment. */
export function basename(path: string): string {
  const clean = stripFragment(stripQuery(path));
  const idx = clean.lastIndexOf('/');
  return idx === -1 ? clean : clean.slice(idx + 1);
}

/** Lower-cased extension without the dot (`Chapter.XHTML` -> `xhtml`). */
export function extension(path: string): string {
  const base = basename(path);
  const idx = base.lastIndexOf('.');
  return idx === -1 ? '' : base.slice(idx + 1).toLowerCase();
}

export function join(...parts: string[]): string {
  return normalize(parts.filter(Boolean).join('/'));
}

export function stripQuery(href: string): string {
  const idx = href.indexOf('?');
  return idx === -1 ? href : href.slice(0, idx);
}

export function stripFragment(href: string): string {
  const idx = href.indexOf('#');
  return idx === -1 ? href : href.slice(0, idx);
}

/** Split `a/b.xhtml#frag` into `['a/b.xhtml', 'frag']`. */
export function splitFragment(href: string): [string, string | undefined] {
  const idx = href.indexOf('#');
  if (idx === -1) return [href, undefined];
  return [href.slice(0, idx), href.slice(idx + 1)];
}

/**
 * Resolve `href` (as written inside a file located in `baseDir`) to an archive path.
 * - absolute URLs (http:, data:, …) are returned untouched
 * - `/x/y` is treated as container-root relative
 * - the path part is URI-decoded, the fragment is preserved
 */
export function resolve(baseDir: string, href: string): string {
  if (!href) return normalize(baseDir);
  if (isAbsoluteUrl(href)) return href;
  const [rawPath, fragment] = splitFragment(href);
  const pathOnly = safeDecode(stripQuery(rawPath));
  let resolved: string;
  if (!pathOnly) {
    // a pure fragment ("#note1") – caller should combine with the current file
    resolved = normalize(baseDir);
  } else if (pathOnly.startsWith('/')) {
    resolved = normalize(pathOnly).slice(1);
  } else {
    resolved = normalize(join(baseDir, pathOnly));
  }
  resolved = resolved.replace(/^\/+/, '');
  return fragment !== undefined ? `${resolved}#${fragment}` : resolved;
}

/** Resolve an href found in `fromFile` (a file path, not a directory). */
export function resolveFrom(fromFile: string, href: string): string {
  if (href.startsWith('#')) return `${stripFragment(fromFile)}${href}`;
  return resolve(dirname(fromFile), href);
}

/** Relative path from directory `fromDir` to `to`. */
export function relative(fromDir: string, to: string): string {
  const a = normalize(fromDir).split('/').filter(Boolean);
  const b = normalize(to).split('/').filter(Boolean);
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/');
}
