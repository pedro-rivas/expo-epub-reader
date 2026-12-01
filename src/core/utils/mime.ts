import { extension } from './path';

const TABLE: Record<string, string> = {
  xhtml: 'application/xhtml+xml',
  xht: 'application/xhtml+xml',
  html: 'text/html',
  htm: 'text/html',
  xml: 'application/xml',
  opf: 'application/oebps-package+xml',
  ncx: 'application/x-dtbncx+xml',
  css: 'text/css',
  js: 'application/javascript',
  txt: 'text/plain',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  ttf: 'font/ttf',
  otf: 'font/otf',
  woff: 'font/woff',
  woff2: 'font/woff2',
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
  smil: 'application/smil+xml',
};

export function lookupMime(path: string, fallback = 'application/octet-stream'): string {
  return TABLE[extension(path)] ?? fallback;
}

export function isHtmlMime(mime: string): boolean {
  return mime === 'application/xhtml+xml' || mime === 'text/html';
}

export function isImageMime(mime: string): boolean {
  return mime.startsWith('image/');
}
