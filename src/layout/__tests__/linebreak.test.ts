import { cjkJoins, hasCjk, joinedLetters } from '../linebreak';

describe('cjkJoins', () => {
  it('keeps closing marks, small kana and the long vowel mark off the start of a line', () => {
    const text = '「猫である。」ニャー';
    const joins = cjkJoins(text);
    const before = (ch: string) => joins.includes(text.indexOf(ch));
    expect(before('。')).toBe(true);
    expect(before('」')).toBe(true);
    expect(before('ャ')).toBe(true);
    expect(before('ー')).toBe(true);
    expect(joins).toContain(1); // after the opening 「
    expect(before('で')).toBe(false); // between two kana a line may break
  });

  it('keeps doubled marks together and leaves Latin text to ICU', () => {
    expect(cjkJoins('待って……そして')).toContain(4);
    expect(cjkJoins('Wait... (and then), "yes."')).toEqual([]);
    expect(hasCjk('plain text')).toBe(false);
  });

  it("doesn't break Korean words with keep-all, only between them", () => {
    const text = '나는 고양이로소이다.';
    expect(cjkJoins(text)).toEqual([text.indexOf('.')]); // breaks allowed between syllables
    const keep = cjkJoins(text, true);
    expect(keep).toContain(1); // 나|는
    expect(keep).toContain(4); // 고|양
    expect(keep).not.toContain(3); // the space
  });
});

describe('joinedLetters', () => {
  it('finds the letters fonts draw as one shape, where a word must not be hyphenated', () => {
    // af-ter, of-fice, leaf-less, dif-ficult
    for (const [a, b] of ['ft', 'ff', 'fl', 'fi', 'fj', 'fb', 'fh', 'fk']) expect(joinedLetters(a, b)).toBe(true);
    // the breaks next to them stay: diffi-cult, soft-ly, half-way
    for (const [a, b] of ['ic', 'tl', 'fw', 'fs', 'tt', 'if', 'nf']) expect(joinedLetters(a, b)).toBe(false);
    expect(joinedLetters('f', undefined)).toBe(false);
    expect(joinedLetters(undefined, 'f')).toBe(false);
  });
});
