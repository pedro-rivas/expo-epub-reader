/**
 * Read aloud: speaks a book sentence by sentence with the system voice, from any
 * position, across chapters. Reports the sentence and word being spoken so the reader
 * can highlight them and keep them on screen.
 *
 * Speech goes through `expo-speech` (an optional peer dependency) or any object with the
 * same `speak` / `stop` shape. Pausing stops the voice and resumes from the word it had
 * reached, which works the same on iOS and Android (Android has no native pause).
 */
import type { ReaderEngine } from './engine';
import type { ChapterContent } from '../content/htmlToBlocks';
import { cfiForRange, type ContentRange } from '../content/ranges';
import { alignSpokenWord, sentenceIndexAt, sentencesOf, sentenceSubrange, type Sentence } from '../content/sentences';
import { EpubError } from '../core/errors';
import type { PagePosition } from '../layout/paginator';

/** The part of `expo-speech` that read-aloud uses. */
export interface SpeechSynthesizer {
  speak(
    text: string,
    options: {
      language?: string;
      pitch?: number;
      rate?: number;
      voice?: string;
      onStart?: () => void;
      onDone?: () => void;
      onStopped?: () => void;
      onError?: (error: Error) => void;
      onBoundary?: ((event: { charIndex: number; charLength: number }) => void) | null;
    },
  ): void;
  stop(): Promise<void> | void;
  /** Longest text one `speak` call accepts (Android: 4000). */
  maxSpeechInputLength?: number;
}

export interface ReadAloudOptions {
  /** Speaking rate: 1 is normal, 0.5 half speed, 2 double. */
  rate?: number;
  /** Voice pitch: 1 is normal. */
  pitch?: number;
  /** A voice identifier from `Speech.getAvailableVoicesAsync()`. */
  voice?: string;
  /** BCP-47 language (default: the book's language). */
  language?: string;
}

export type ReadAloudStatus = 'idle' | 'loading' | 'playing' | 'paused';

export interface ReadAloudState {
  status: ReadAloudStatus;
  /** The sentence being read (or where reading is paused). */
  sentence?: {
    /** Range CFI of the sentence: highlight it, bookmark it, or `display()` it. */
    cfi: string;
    text: string;
    sectionIndex: number;
  };
}

/** What the reader draws and follows while reading aloud. */
export interface ReadAloudMark {
  sectionIndex: number;
  sentence: ContentRange;
  sentenceCfi: string;
  /** The word being spoken, when the speech engine reports words. */
  word?: ContentRange;
  wordCfi?: string;
}

export interface ReadAloudCallbacks {
  onState(state: ReadAloudState): void;
  onMark(mark: ReadAloudMark | null): void;
  onError(error: unknown): void;
}

/** `expo-speech`, or a MISSING_DEPENDENCY error. */
export function loadSpeech(): SpeechSynthesizer {
  try {
    return require('expo-speech') as SpeechSynthesizer;
  } catch (cause) {
    throw new EpubError('MISSING_DEPENDENCY', 'expo-epub-reader: install expo-speech to read aloud (npx expo install expo-speech)', { cause });
  }
}

/** Spoken offset of the word at `pos` inside `sentence` (0 when pos is at or before its start). */
function wordOffsetAt(sentence: Sentence, pos: PagePosition): number {
  if (pos.block !== sentence.range.start.block || pos.index <= sentence.range.start.index) return 0;
  let i = sentence.offsets.findIndex((o) => o >= pos.index);
  if (i <= 0) return 0;
  while (i > 0 && !/\s/.test(sentence.text[i - 1])) i--; // back to the start of the word
  return i;
}

interface Chapter {
  section: number;
  content: ChapterContent;
  sentences: Sentence[];
}

export class ReadAloud {
  private status: ReadAloudStatus = 'idle';
  private chapter: Chapter | null = null;
  private index = -1;
  /** Spoken characters of the current sentence before the current utterance (resume point). */
  private base = 0;
  /** Start of the last word reported in the current sentence (spoken index). */
  private wordStart = 0;
  /** Bumped whenever an utterance is abandoned, so its late callbacks are ignored. */
  private token = 0;
  private chapters = new Map<number, Promise<Chapter>>();
  private options: ReadAloudOptions = {};
  private disposed = false;

  constructor(
    private readonly engine: ReaderEngine,
    private readonly speech: SpeechSynthesizer,
    private readonly callbacks: ReadAloudCallbacks,
    private readonly defaultLanguage?: string,
  ) {}

  get state(): ReadAloudState {
    const s = this.current();
    return {
      status: this.status,
      sentence: s && this.chapter ? { cfi: this.cfi(this.chapter, s.range) ?? '', text: s.text, sectionIndex: this.chapter.section } : undefined,
    };
  }

  /** Start reading at `pos` in `sectionIndex` (the sentence containing it, or the next one). */
  async start(sectionIndex: number, pos: PagePosition, options?: ReadAloudOptions): Promise<void> {
    if (options) this.options = { ...options };
    await this.halt();
    const token = this.token;
    this.setStatus('loading');
    try {
      let chapter: Chapter | null = await this.load(sectionIndex);
      let index = sentenceIndexAt(chapter.sentences, pos);
      // a page that starts mid-sentence: start at its first word, not the sentence start
      const offset = index >= 0 ? wordOffsetAt(chapter.sentences[index], pos) : 0;
      while (chapter && index < 0) {
        chapter = await this.nextChapter(chapter.section);
        index = 0;
        if (chapter && !chapter.sentences.length) index = -1;
      }
      if (token !== this.token || this.disposed) return;
      if (!chapter) {
        this.finish();
        return;
      }
      this.chapter = chapter;
      this.index = index;
      this.speakFrom(chapter.section === sectionIndex ? offset : 0);
    } catch (e) {
      if (token !== this.token) return;
      this.finish();
      this.callbacks.onError(e);
    }
  }

  /** Stop the voice, keeping the position; `resume()` goes on from the current word. */
  async pause(): Promise<void> {
    if (this.status !== 'playing') return;
    this.base = this.wordStart;
    await this.halt();
    this.setStatus('paused');
    this.mark();
  }

  resume(): void {
    if (this.status !== 'paused' || !this.current()) return;
    this.speakFrom(this.base);
  }

  /** Stop reading and clear the position. */
  async stop(): Promise<void> {
    await this.halt();
    this.finish();
  }

  /** Jump `count` sentences forward (or back, negative), across chapters. */
  async skip(count: number): Promise<void> {
    if (!this.chapter || this.status === 'idle') return;
    const wasPaused = this.status === 'paused';
    await this.halt();
    const token = this.token;
    let chapter: Chapter | null = this.chapter;
    let index = this.index + count;
    while (chapter && (index < 0 || index >= chapter.sentences.length)) {
      if (index < 0) {
        const prev: Chapter | null = await this.prevChapter(chapter.section);
        if (!prev) {
          index = 0;
          break;
        }
        index += prev.sentences.length;
        chapter = prev;
      } else {
        index -= chapter.sentences.length;
        chapter = await this.nextChapter(chapter.section);
      }
    }
    if (token !== this.token || this.disposed) return;
    if (!chapter || !chapter.sentences.length) {
      this.finish();
      return;
    }
    this.chapter = chapter;
    this.index = index;
    this.base = 0;
    this.wordStart = 0;
    if (wasPaused) {
      this.setStatus('paused');
      this.mark();
    } else this.speakFrom(0);
  }

  /** Change rate, pitch, voice or language; a playing sentence restarts from its current word. */
  setOptions(options: ReadAloudOptions): void {
    const same =
      options.rate === this.options.rate &&
      options.pitch === this.options.pitch &&
      options.voice === this.options.voice &&
      options.language === this.options.language;
    this.options = { ...options };
    if (same || this.status !== 'playing') return;
    const from = this.wordStart;
    const halted = this.halt();
    const token = this.token; // a pause or stop before the old voice stops wins
    halted.then(() => {
      if (token === this.token && !this.disposed) this.speakFrom(from);
    });
  }

  /** Content changed (new layout options): forget the parsed sentences. */
  reset(): void {
    this.chapters.clear();
  }

  dispose(): void {
    this.disposed = true;
    this.token++;
    if (this.status === 'playing') this.stopSpeech();
    this.chapters.clear();
  }

  // ---------------------------------------------------------------------------------

  private current(): Sentence | undefined {
    return this.chapter && this.index >= 0 ? this.chapter.sentences[this.index] : undefined;
  }

  private speakFrom(offset: number): void {
    const sentence = this.current();
    const chapter = this.chapter;
    if (!sentence || !chapter || this.disposed) return;
    const token = ++this.token;
    this.base = Math.min(offset, sentence.text.length);
    this.wordStart = this.base;
    const text = sentence.text.slice(this.base);
    this.setStatus('playing');
    this.mark();
    if (!text.trim()) {
      this.advance(token);
      return;
    }
    const { rate, pitch, voice } = this.options;
    /** How far the engine's reported positions are ahead of `text` (see alignSpokenWord). */
    let drift = 0;
    const language = this.options.language ?? this.defaultLanguage;
    try {
      this.speech.speak(text, {
        rate,
        pitch,
        voice,
        language,
        onBoundary: (e) => {
          if (token !== this.token || !e || typeof e.charIndex !== 'number') return;
          // keep the engine's reported positions on real words, carrying any drift forward
          const length = Math.max(1, e.charLength || 1);
          const at = alignSpokenWord(text, e.charIndex - drift, length);
          drift = e.charIndex - at;
          this.wordStart = this.base + at;
          this.mark(this.base + at, this.base + at + length);
        },
        onDone: () => this.advance(token),
        onError: (error) => {
          if (token !== this.token) return;
          this.finish();
          this.callbacks.onError(error);
        },
      });
    } catch (e) {
      this.finish();
      this.callbacks.onError(e);
      return;
    }
    // load the next chapter ahead so reading flows on without a pause
    if (this.index >= chapter.sentences.length - 3) this.nextChapter(chapter.section).catch(() => {});
  }

  private async advance(token: number): Promise<void> {
    if (token !== this.token || !this.chapter) return;
    let chapter: Chapter | null = this.chapter;
    let index = this.index + 1;
    while (chapter && index >= chapter.sentences.length) {
      chapter = await this.nextChapter(chapter.section);
      index = 0;
      if (token !== this.token) return;
    }
    if (token !== this.token || this.disposed) return;
    if (!chapter) {
      this.finish();
      return;
    }
    this.chapter = chapter;
    this.index = index;
    this.speakFrom(0);
  }

  private mark(wordFrom?: number, wordTo?: number): void {
    const sentence = this.current();
    const chapter = this.chapter;
    if (!sentence || !chapter) {
      this.callbacks.onMark(null);
      return;
    }
    const sentenceCfi = this.cfi(chapter, sentence.range);
    if (!sentenceCfi) return;
    const word = wordFrom != null && wordTo != null ? sentenceSubrange(sentence, wordFrom, wordTo) : undefined;
    this.callbacks.onMark({
      sectionIndex: chapter.section,
      sentence: sentence.range,
      sentenceCfi,
      word,
      wordCfi: word ? this.cfi(chapter, word) : undefined,
    });
  }

  private cfi(chapter: Chapter, range: ContentRange): string | undefined {
    const section = this.engine.section(chapter.section);
    return section ? cfiForRange(chapter.content, range, section.cfiBase) : undefined;
  }

  private setStatus(status: ReadAloudStatus): void {
    this.status = status;
    this.callbacks.onState(this.state);
  }

  private finish(): void {
    this.token++;
    this.chapter = null;
    this.index = -1;
    this.base = 0;
    this.wordStart = 0;
    this.status = 'idle';
    this.callbacks.onMark(null);
    this.callbacks.onState({ status: 'idle' });
  }

  /** Abandon the current utterance. */
  private async halt(): Promise<void> {
    const speaking = this.status === 'playing';
    this.token++;
    if (speaking) await this.stopSpeech();
  }

  private async stopSpeech(): Promise<void> {
    try {
      await this.speech.stop();
    } catch {
      // nothing to stop
    }
  }

  private load(section: number): Promise<Chapter> {
    let p = this.chapters.get(section);
    if (!p) {
      const max = this.speech.maxSpeechInputLength;
      p = this.engine.content(section).then((content) => ({
        section,
        content,
        sentences: sentencesOf(content, { maxLength: max && Number.isFinite(max) ? Math.min(1000, max) : 1000 }),
      }));
      p.catch(() => this.chapters.delete(section));
      this.chapters.set(section, p);
      // keep a few chapters around
      if (this.chapters.size > 4) this.chapters.delete(this.chapters.keys().next().value!);
    }
    return p;
  }

  /** The next linear chapter (unreadable chapters are skipped); null at the end. */
  private async nextChapter(section: number): Promise<Chapter | null> {
    for (let s = this.engine.nextLinear(section); s !== undefined; s = this.engine.nextLinear(s)) {
      try {
        return await this.load(s);
      } catch {
        // unreadable chapter
      }
    }
    return null;
  }

  private async prevChapter(section: number): Promise<Chapter | null> {
    for (let s = this.engine.prevLinear(section); s !== undefined; s = this.engine.prevLinear(s)) {
      try {
        const c = await this.load(s);
        if (c.sentences.length) return c;
      } catch {
        // unreadable chapter
      }
    }
    return null;
  }
}
