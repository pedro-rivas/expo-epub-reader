/**
 * Read aloud over a real ReaderEngine with a fake speech engine: sentence order across
 * chapters, word marks, pause/resume from the current word, skipping and stopping.
 *
 * @jest-environment ./internal/jest/skia-env.js
 */

import { strToU8, unzipSync, zipSync } from 'fflate';

import { chapterXhtml, makeEpub } from '../../core/__fixtures__/makeEpub';
import { Book } from '../../core/book';
import { EpubCFI } from '../../core/epubcfi';
import { lightTheme } from '../../layout/theme';
import { memoryContentStore } from '../contentStore';
import type { ReaderEngine as Engine } from '../engine';
import type { ReadAloud as ReadAloudT, ReadAloudMark, ReadAloudState, SpeechSynthesizer } from '../readAloud';

jest.mock('react-native', () => ({
  View: () => null,
  PixelRatio: { get: () => 1 },
  Platform: { OS: 'web', select: (o: Record<string, unknown>) => o.default },
}));
jest.mock('react-native-web/dist/exports/PixelRatio', () => ({ __esModule: true, default: { get: () => 1 } }), { virtual: true });
require('react-native-skia/jestSetup.js');

const { ReaderEngine } = require('../engine') as typeof import('../engine');
const { ReadAloud } = require('../readAloud') as typeof import('../readAloud');

type SpeakOptions = Parameters<SpeechSynthesizer['speak']>[1];

/** Records utterances; the test plays the engine's part (boundaries, done). */
class FakeSpeech implements SpeechSynthesizer {
  spoken: { text: string; options: SpeakOptions }[] = [];
  stops = 0;
  speak(text: string, options: SpeakOptions) {
    this.spoken.push({ text, options });
  }
  stop() {
    this.stops++;
  }
  get last() {
    return this.spoken[this.spoken.length - 1];
  }
  /** Finish the current utterance. */
  done() {
    this.last.options.onDone?.();
  }
  word(word: string) {
    const i = this.last.text.indexOf(word);
    this.last.options.onBoundary?.({ charIndex: i, charLength: word.length });
  }
}

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
};

async function book(): Promise<Book> {
  const files = unzipSync(makeEpub({ version: '3.0', withNav: true }));
  files['OEBPS/Text/ch1.xhtml'] = strToU8(chapterXhtml('One', '<h1>One</h1><p>First sentence here. Second one follows.</p>'));
  files['OEBPS/Text/ch2.xhtml'] = strToU8(chapterXhtml('Two', '<p>Third, in chapter two.</p>'));
  return Book.open(zipSync(files));
}

describe('ReadAloud', () => {
  let engine: Engine;
  let speech: FakeSpeech;
  let states: ReadAloudState[];
  let marks: (ReadAloudMark | null)[];
  let errors: unknown[];
  let reader: ReadAloudT;

  beforeEach(async () => {
    const b = await book();
    engine = new ReaderEngine(b, { theme: lightTheme, width: 320, height: 480 });
    engine.store = memoryContentStore();
    speech = new FakeSpeech();
    states = [];
    marks = [];
    errors = [];
    reader = new ReadAloud(engine, speech, { onState: (s) => states.push(s), onMark: (m) => marks.push(m), onError: (e) => errors.push(e) }, 'en');
  });
  afterEach(() => {
    reader.dispose();
    engine.dispose();
  });

  const spokenTexts = () => speech.spoken.map((s) => s.text);

  it('reads sentence by sentence across linear chapters, then stops at the end', async () => {
    await reader.start(0, { block: 0, index: 0 }, { rate: 1.25 });
    expect(spokenTexts()).toEqual(['One']);
    expect(speech.last.options).toMatchObject({ rate: 1.25, language: 'en' });
    expect(reader.state.status).toBe('playing');
    expect(reader.state.sentence).toMatchObject({ text: 'One', sectionIndex: 0 });

    for (let i = 0; i < 3; i++) {
      speech.done();
      await flush();
    }
    // the notes chapter of the fixture is linear too; "Third" comes from chapter two
    expect(spokenTexts().slice(0, 4)).toEqual(['One', 'First sentence here.', 'Second one follows.', 'Third, in chapter two.']);
    expect(states.at(-1)!.sentence!.sectionIndex).toBe(1);

    while (reader.state.status === 'playing') {
      speech.done();
      await flush();
    }
    expect(reader.state).toEqual({ status: 'idle' });
    expect(marks.at(-1)).toBeNull();
    expect(errors).toEqual([]);
  });

  it('starts at the sentence containing a position, and marks words as they are spoken', async () => {
    const content = await engine.content(0);
    const p = content.blocks.findIndex((b) => b.kind === 'text' && b.tag === 'p');
    await reader.start(0, { block: p, index: 25 }); // inside "Second one follows."
    expect(speech.last.text).toBe('Second one follows.');

    speech.word('one');
    const m = marks.at(-1)!;
    expect(m.word).toEqual({ start: { block: p, index: 28 }, end: { block: p, index: 31 } });
    expect(new EpubCFI(m.wordCfi!).range).toBe(true);
    expect(new EpubCFI(m.sentenceCfi).range).toBe(true);
  });

  it('starts mid-sentence at the word containing the position (a page that begins mid-sentence)', async () => {
    const content = await engine.content(0);
    const p = content.blocks.findIndex((b) => b.kind === 'text' && b.tag === 'p');
    await reader.start(0, { block: p, index: 30 }); // the "e" of "one"
    expect(speech.last.text).toBe('one follows.');
    expect(reader.state.sentence!.text).toBe('Second one follows.'); // highlighted whole
    speech.word('follows');
    expect(marks.at(-1)!.word!.start).toEqual({ block: p, index: 32 });
  });

  it('keeps word marks on real words when the engine reports drifting positions', async () => {
    await reader.start(0, { block: 1, index: 0 });
    const text = speech.last.text; // 'First sentence here.'
    const report = (word: string, drift: number) =>
      speech.last.options.onBoundary?.({ charIndex: text.indexOf(word) + drift, charLength: word.length });
    const p = marks.at(-1)!.sentence.start.block;
    report('sentence', 3); // 3 ahead, as iOS does after a URL
    expect(marks.at(-1)!.word).toEqual({ start: { block: p, index: 6 }, end: { block: p, index: 14 } });
    report('here', 3); // the drift is carried to the next word
    expect(marks.at(-1)!.word!.start.index).toBe(15);
  });

  it('pauses and resumes from the last spoken word', async () => {
    await reader.start(0, { block: 1, index: 0 });
    expect(speech.last.text).toBe('First sentence here.');
    speech.word('sentence');
    await reader.pause();
    expect(reader.state.status).toBe('paused');
    expect(speech.stops).toBe(1);
    // a late "done" from the stopped utterance is ignored
    speech.done();
    await flush();
    expect(reader.state.status).toBe('paused');

    reader.resume();
    expect(speech.last.text).toBe('sentence here.');
    // boundaries of the resumed utterance map back into the whole sentence
    speech.word('here');
    const word = marks.at(-1)!.word!;
    expect(word.end.index - word.start.index).toBe(4);
    expect(word.start.index).toBe(15);
  });

  it('skips sentences in both directions and across chapters', async () => {
    await reader.start(0, { block: 1, index: 0 });
    await reader.skip(1);
    expect(speech.last.text).toBe('Second one follows.');
    await reader.skip(1);
    expect(speech.last.text).toBe('Third, in chapter two.');
    await reader.skip(-2);
    expect(speech.last.text).toBe('First sentence here.');
    await reader.skip(-5); // clamps at the start of the book
    expect(speech.last.text).toBe('One');
    expect(speech.stops).toBeGreaterThanOrEqual(4);
  });

  it('restarts the current word with new options and stops cleanly', async () => {
    await reader.start(0, { block: 1, index: 0 });
    speech.word('here');
    reader.setOptions({ rate: 0.8 });
    await flush();
    expect(speech.last).toMatchObject({ text: 'here.', options: { rate: 0.8 } });

    await reader.stop();
    expect(reader.state).toEqual({ status: 'idle' });
    expect(marks.at(-1)).toBeNull();
    const count = speech.spoken.length;
    reader.resume(); // nothing to resume
    expect(speech.spoken).toHaveLength(count);
  });

  it('stays paused when paused right after an options change', async () => {
    await reader.start(0, { block: 1, index: 0 });
    speech.word('here');
    const count = speech.spoken.length;
    reader.setOptions({ rate: 0.8 });
    await reader.pause();
    await flush();
    expect(reader.state.status).toBe('paused');
    expect(speech.spoken).toHaveLength(count);
  });

  it('reports speech errors and goes idle', async () => {
    await reader.start(0, { block: 0, index: 0 });
    speech.last.options.onError?.(new Error('no voice'));
    expect(reader.state.status).toBe('idle');
    expect(errors).toEqual([new Error('no voice')]);
  });
});
