declare module '*.epub' {
  const value: number;
  export default value;
}

declare module 'hyphen/en-us' {
  /** Inserts soft hyphens (U+00AD) at English (US) hyphenation points. */
  export function hyphenateSync(text: string, options?: { minWordLength?: number }): string;
}
