import { layoutKey, lightTheme, type ReaderTheme } from '../theme';

describe('layoutKey', () => {
  const key = (t: Partial<ReaderTheme>) => layoutKey({ ...lightTheme, ...t }, 320, 480);

  it('changes with everything the typesetter reads from the theme', () => {
    const base = key({});
    for (const change of [
      { fontSize: 20 },
      { lineHeight: 1.7 },
      { fontFamilies: ['Palatino'] },
      { headingFontFamilies: ['Avenir'] },
      { sansSerifFamilies: ['Avenir'] },
      { monospaceFamilies: ['Courier'] },
      { textColor: '#000' },
      { backgroundColor: '#eee' },
      { linkColor: '#00f' },
      { mutedColor: '#888' },
      { margins: { ...lightTheme.margins, left: 40 } },
      { paragraphSpacing: 1 },
      { textAlign: 'start' as const },
    ]) {
      expect([change, key(change)]).not.toEqual([change, base]);
    }
  });
});
