export interface ReaderMargins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface ReaderTheme {
  /** Base font size in dp. */
  fontSize: number;
  /** Line height as a multiple of the font size. */
  lineHeight: number;
  /** Body font families, in preference order (system font fallback always applies). */
  fontFamilies: string[];
  /** Heading font families; defaults to `fontFamilies`. */
  headingFontFamilies?: string[];
  sansSerifFamilies: string[];
  monospaceFamilies: string[];
  textColor: string;
  backgroundColor: string;
  linkColor: string;
  /** Color of `<hr>` rules and image placeholders. */
  mutedColor: string;
  margins: ReaderMargins;
  /** Space above and below paragraphs, in em (collapsed between paragraphs, as in CSS). */
  paragraphSpacing: number;
  /** Alignment for body paragraphs that don't specify one. */
  textAlign: 'start' | 'justify';
}

const SERIF = ['Georgia', 'Iowan Old Style', 'Noto Serif', 'serif', 'Times New Roman'];

export const lightTheme: ReaderTheme = {
  fontSize: 18,
  lineHeight: 1.5,
  fontFamilies: SERIF,
  sansSerifFamilies: ['Helvetica Neue', 'Roboto', 'sans-serif', 'Arial'],
  monospaceFamilies: ['Menlo', 'Courier New', 'monospace', 'Roboto Mono'],
  textColor: '#1d1d1f',
  backgroundColor: '#ffffff',
  linkColor: '#1a5fb4',
  mutedColor: '#9a9a9a',
  margins: { top: 28, right: 22, bottom: 28, left: 22 },
  paragraphSpacing: 0.5,
  textAlign: 'justify',
};

export const sepiaTheme: ReaderTheme = {
  ...lightTheme,
  textColor: '#433422',
  backgroundColor: '#f4ecd8',
  linkColor: '#8a4b0f',
  mutedColor: '#a89880',
};

export const darkTheme: ReaderTheme = {
  ...lightTheme,
  textColor: '#d8d8d8',
  backgroundColor: '#121212',
  linkColor: '#7fb2ff',
  mutedColor: '#666666',
};

export function mergeTheme(theme?: Partial<ReaderTheme>): ReaderTheme {
  return {
    ...lightTheme,
    ...theme,
    margins: { ...lightTheme.margins, ...(theme?.margins ?? {}) },
  };
}

/** Fields that require a re-layout when they change. */
export function layoutKey(t: ReaderTheme, width: number, height: number): string {
  return [
    width,
    height,
    t.fontSize,
    t.lineHeight,
    t.fontFamilies.join(','),
    (t.headingFontFamilies ?? []).join(','),
    t.sansSerifFamilies.join(','),
    t.monospaceFamilies.join(','),
    t.margins.top,
    t.margins.right,
    t.margins.bottom,
    t.margins.left,
    t.paragraphSpacing,
    t.textAlign,
    // colors are baked into paragraphs too (and boxes are filled relative to the background)
    t.textColor,
    t.backgroundColor,
    t.linkColor,
    t.mutedColor,
  ].join('|');
}
