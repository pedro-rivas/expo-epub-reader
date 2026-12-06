import { strToU8, unzipSync, zipSync } from 'fflate';

import { parseStyleSheet, readerDeclarations } from '../../content/css';
import { makeEpub } from '../__fixtures__/makeEpub';
import { Book } from '../book';
import { deobfuscateFont, sha1 } from '../fonts';

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

describe('font de-obfuscation', () => {
  it('computes SHA-1', () => {
    expect(hex(sha1(strToU8('abc')))).toBe('a9993e364706816aba3e25717850c26c9cd0d89d');
    expect(hex(sha1(strToU8('')))).toBe('da39a3ee5e6b4b0d3255bfef95601890afd80709');
    expect(hex(sha1(strToU8('a'.repeat(1000))))).toBe('291e9a6c66994949b57ba5e650361e98fc36b1ba');
  });

  it('round-trips both schemes and only touches the leading bytes', () => {
    const font = Uint8Array.from({ length: 3000 }, (_, i) => (i * 7) & 255);
    for (const [scheme, n] of [['idpf', 1040], ['adobe', 1024]] as const) {
      const id = 'urn:uuid:5f0c8a1e-1234-4abc-9def-0123456789ab';
      const obf = deobfuscateFont(font, scheme, id);
      expect(obf.slice(n)).toEqual(font.slice(n));
      expect(obf.slice(0, n)).not.toEqual(font.slice(0, n));
      expect(deobfuscateFont(obf, scheme, id)).toEqual(font);
    }
    // IDPF ignores whitespace in the identifier
    expect(deobfuscateFont(font, 'idpf', ' urn:x \n')).toEqual(deobfuscateFont(font, 'idpf', 'urn:x'));
  });

  it('reads obfuscated fonts from encryption.xml and decodes them', async () => {
    const files = unzipSync(makeEpub({ version: '3.0', withNav: true }));
    const font = Uint8Array.from({ length: 2000 }, (_, i) => (i * 13) & 255);
    files['OEBPS/Fonts/a.ttf'] = deobfuscateFont(font, 'idpf', 'urn:uuid:1234');
    files['META-INF/encryption.xml'] = strToU8(`<?xml version="1.0"?>
<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#">
  <enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.idpf.org/2008/embedding"/>
    <enc:CipherData><enc:CipherReference URI="OEBPS/Fonts/a.ttf"/></enc:CipherData></enc:EncryptedData>
</encryption>`);
    const book = await Book.open(zipSync(files));
    expect(book.obfuscatedFonts.get('OEBPS/Fonts/a.ttf')).toBe('idpf');
    expect(await book.fontBytes('OEBPS/Fonts/a.ttf')).toEqual(font);
  });
});

describe('@font-face and publisher fonts', () => {
  it('parses @font-face rules', () => {
    const sheet = parseStyleSheet(`
      @font-face { font-family: "Ledger Serif"; src: url('../Fonts/ledger.woff2') format('woff2'), url(../Fonts/ledger.ttf); font-weight: bold; font-style: italic }
      @font-face { font-family: NoSrc }
      p { font-family: "Ledger Serif", serif }`);
    expect(sheet.fontFaces).toEqual([{ family: 'Ledger Serif', urls: ['../Fonts/ledger.woff2', '../Fonts/ledger.ttf'], weight: 700, italic: true }]);
    expect(sheet.rules).toHaveLength(1);
  });

  it('keeps font-family only for embedded families', () => {
    const embedded = new Set(['ledger serif']);
    expect(readerDeclarations('font-family: "Ledger Serif", serif; font-size: 1em', 'p', embedded)).toBe('font-family: "Ledger Serif";font-size: 1em');
    expect(readerDeclarations('font-family: Georgia, serif', 'p', embedded)).toBe('');
    expect(readerDeclarations('font-family: "Ledger Serif", serif', 'p')).toBe('');
    expect(readerDeclarations('font-family: Menlo, monospace', 'p', embedded)).toBe('font-family: monospace');
  });
});
