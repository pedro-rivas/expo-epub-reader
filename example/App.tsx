import { Asset } from 'expo-asset';
import * as DocumentPicker from 'expo-document-picker';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import BenchmarkScreen, { DEFAULT_CONFIG, parseBenchUrl, type BenchConfig } from './bench/BenchmarkScreen';
import ShotsScreen from './bench/ShotsScreen';
import { VARIANTS } from './bench/variants';
import { Canvas, Image as SkiaImage, Skia, type SkImage } from 'react-native-skia';
import {
  Book,
  EpubReader,
  darkTheme,
  lightTheme,
  readFileBytes,
  sepiaTheme,
  useEpub,
  type EpubReaderRef,
  type EpubSource,
  type Highlight,
  type NavItem,
  type ReaderLocation,
  type ReaderSelection,
  type ReaderTheme,
  type SearchHit,
} from 'expo-epub-reader';

const BUNDLED = [
  { id: 'alice', module: require('./assets/books/alice-illustrated.epub') },
  { id: 'wuthering', module: require('./assets/books/wuthering-heights-epub2.epub') },
  { id: 'crime', module: require('./assets/books/crime-and-punishment.epub') },
];

interface LibraryEntry {
  id: string;
  uri: string;
  title: string;
  author: string;
  version: string;
  cover: SkImage | null;
}

export default function App() {
  const [open, setOpen] = useState<{ source: EpubSource; title: string } | null>(null);
  const [bench, setBench] = useState<BenchConfig | null>(null);
  const [shots, setShots] = useState<string | null>(null);
  // epubbench://run?variants=…&iterations=…&phases=… starts the benchmark (used by scripts/bench.mjs)
  useEffect(() => {
    const handle = (url: string | null | undefined) => {
      // epubbench://shots?variant=… renders fixed pages for screenshots (scripts/shots.mjs)
      const shotsMatch = url?.match(/^epubbench:\/\/shots\?(?:.*&)?variant=([^&]+)/);
      if (shotsMatch) {
        setShots(decodeURIComponent(shotsMatch[1]));
        return;
      }
      const cfg = url ? parseBenchUrl(url) : null;
      if (cfg) setBench(cfg);
    };
    Linking.getInitialURL().then(handle);
    const sub = Linking.addEventListener('url', (e) => handle(e.url));
    return () => sub.remove();
  }, []);
  return (
    <SafeAreaProvider>
      {shots ? (
        <ShotsScreen key={shots} variant={shots} onClose={() => setShots(null)} />
      ) : bench ? (
        <BenchmarkScreen key={JSON.stringify(bench)} config={bench} onClose={() => setBench(null)} />
      ) : open ? (
        <ReaderScreen source={open.source} onClose={() => setOpen(null)} />
      ) : (
        <LibraryScreen onOpen={(source, title) => setOpen({ source, title })} onBenchmark={(mode) =>
            setBench(mode === 'full' ? DEFAULT_CONFIG : { ...DEFAULT_CONFIG, variants: Object.keys(VARIANTS), iterations: 2 })
          }
        />
      )}
    </SafeAreaProvider>
  );
}

// ------------------------------------------------------------------ library --

function LibraryScreen({
  onOpen,
  onBenchmark,
}: {
  onOpen: (source: EpubSource, title: string) => void;
  onBenchmark: (mode: 'full' | 'ab') => void;
}) {
  const insets = useSafeAreaInsets();
  const [books, setBooks] = useState<LibraryEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [url, setUrl] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const entries: LibraryEntry[] = [];
        for (const b of BUNDLED) {
          const asset = await Asset.fromModule(b.module).downloadAsync();
          const uri = asset.localUri ?? asset.uri;
          const book = await Book.open(await readFileBytes(uri), { skipNavigation: true });
          const coverBytes = await book.coverBytes();
          const cover = coverBytes ? Skia.Image.MakeFromEncoded(Skia.Data.fromBytes(coverBytes)) : null;
          entries.push({
            id: b.id,
            uri,
            title: book.metadata.title.split(/ \/ |:/)[0],
            author: book.metadata.creator,
            version: book.metadata.version,
            cover,
          });
          book.destroy();
        }
        setBooks(entries);
      } catch (e) {
        setError(String(e));
      }
    })();
  }, []);

  const pickFile = useCallback(async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: ['application/epub+zip', '*/*'], copyToCacheDirectory: true });
    if (!res.canceled && res.assets[0]) onOpen({ uri: res.assets[0].uri }, res.assets[0].name);
  }, [onOpen]);

  return (
    <View style={[styles.flex, { paddingTop: insets.top, backgroundColor: '#f6f6f6' }]}>
      <StatusBar style="dark" />
      <Text style={styles.h1}>Library</Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {!books ? (
        <ActivityIndicator style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={books}
          keyExtractor={(b) => b.id}
          contentContainerStyle={{ padding: 16, gap: 12 }}
          renderItem={({ item }) => (
            <Pressable testID={`book-${item.id}`} style={styles.card} onPress={() => onOpen({ uri: item.uri }, item.title)}>
              <Canvas style={styles.cover}>
                {item.cover ? <SkiaImage image={item.cover} x={0} y={0} width={60} height={90} fit="cover" /> : null}
              </Canvas>
              <View style={styles.flex}>
                <Text style={styles.title} numberOfLines={2}>
                  {item.title}
                </Text>
                <Text style={styles.author}>{item.author}</Text>
                <Text style={styles.meta}>EPUB {item.version}</Text>
              </View>
            </Pressable>
          )}
          ListFooterComponent={
            <View style={{ gap: 10, marginTop: 8 }}>
              <View style={styles.row}>
                <Pressable testID="benchmark" style={[styles.button, styles.flex, { backgroundColor: '#444' }]} onPress={() => onBenchmark('full')}>
                  <Text style={styles.buttonText}>Run benchmark</Text>
                </Pressable>
                <Pressable testID="benchmark-ab" style={[styles.button, styles.flex, { backgroundColor: '#666' }]} onPress={() => onBenchmark('ab')}>
                  <Text style={styles.buttonText}>A/B all variants</Text>
                </Pressable>
              </View>
              <Pressable style={styles.button} onPress={pickFile}>
                <Text style={styles.buttonText}>Open file…</Text>
              </Pressable>
              <View style={styles.row}>
                <TextInput
                  style={styles.input}
                  placeholder="https://…/book.epub"
                  autoCapitalize="none"
                  autoCorrect={false}
                  value={url}
                  onChangeText={setUrl}
                />
                <Pressable style={styles.button} onPress={() => url && onOpen({ url }, url)}>
                  <Text style={styles.buttonText}>Open URL</Text>
                </Pressable>
              </View>
            </View>
          }
        />
      )}
    </View>
  );
}

// ------------------------------------------------------------------- reader --

const THEMES: { name: string; theme: ReaderTheme }[] = [
  { name: 'Light', theme: lightTheme },
  { name: 'Sepia', theme: sepiaTheme },
  { name: 'Dark', theme: darkTheme },
];

function ReaderScreen({ source, onClose }: { source: EpubSource; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { book, loading, error } = useEpub(source);
  const reader = useRef<EpubReaderRef>(null);
  const [chrome, setChrome] = useState(true);
  const [tocOpen, setTocOpen] = useState(false);
  const [themeIndex, setThemeIndex] = useState(0);
  const [fontSize, setFontSize] = useState(18);
  const [flow, setFlow] = useState<'paginated' | 'scrolled'>('paginated');
  const [location, setLocation] = useState<ReaderLocation | null>(null);
  const [readerError, setReaderError] = useState<string | null>(null);
  const search = useBookSearch(reader);
  const [selection, setSelection] = useState<ReaderSelection | null>(null);
  /** Highlights made from selections (kept for this session only in the example). */
  const [marks, setMarks] = useState<Highlight[]>([]);
  const highlights = useMemo(() => [...marks, ...search.highlights], [marks, search.highlights]);

  const base = THEMES[themeIndex].theme;
  const theme = useMemo<Partial<ReaderTheme>>(() => ({ ...base, fontSize }), [base, fontSize]);
  const toc = useMemo(() => book?.navigation.flatten() ?? [], [book]);
  const currentToc = useMemo(() => {
    if (!location || !book) return undefined;
    let found: NavItem | undefined;
    for (const item of toc) {
      const s = book.spine.get(item.href);
      if (s && s.index <= location.sectionIndex) found = item;
    }
    return found;
  }, [toc, location, book]);

  const fg = base.textColor;
  const bg = base.backgroundColor;

  return (
    <View style={[styles.flex, { backgroundColor: bg }]}>
      <StatusBar style={themeIndex === 2 ? 'light' : 'dark'} hidden={!chrome} />
      <View style={[styles.flex, { paddingTop: insets.top + 36, paddingBottom: insets.bottom + 28 }]}>
        {loading ? <ActivityIndicator style={{ marginTop: 40 }} /> : null}
        {error ? <Text style={styles.error}>{error.message}</Text> : null}
        {readerError ? <Text style={styles.error}>{readerError}</Text> : null}
        {book ? (
          <EpubReader
            ref={reader}
            book={book}
            flow={flow}
            theme={theme}
            highlights={highlights}
            onSelectionChange={setSelection}
            onLocationChange={setLocation}
            onPress={() => setChrome((c) => !c)}
            onError={(e) => setReaderError(e.message)}
          />
        ) : null}
      </View>

      {/* header */}
      <View style={[styles.header, { top: insets.top, opacity: chrome ? 1 : 0 }]} pointerEvents={chrome ? 'auto' : 'none'}>
        <Pressable testID="close" onPress={onClose} hitSlop={10}>
          <Text style={[styles.headerButton, { color: fg }]}>‹ Library</Text>
        </Pressable>
        <Text style={[styles.headerTitle, { color: fg }]} numberOfLines={1}>
          {currentToc?.label ?? book?.metadata.title ?? ''}
        </Text>
        <View style={styles.row}>
          <Pressable testID="font-smaller" onPress={() => setFontSize((s) => Math.max(12, s - 2))} hitSlop={6}>
            <Text style={[styles.headerButton, { color: fg, fontSize: 14 }]}>A−</Text>
          </Pressable>
          <Pressable testID="font-larger" onPress={() => setFontSize((s) => Math.min(34, s + 2))} hitSlop={6}>
            <Text style={[styles.headerButton, { color: fg, fontSize: 18 }]}>A+</Text>
          </Pressable>
          <Pressable
            testID="flow"
            onPress={() => setFlow((f) => (f === 'paginated' ? 'scrolled' : 'paginated'))}
            hitSlop={6}
          >
            <Text style={[styles.headerButton, { color: fg }]}>{flow === 'paginated' ? '⇅' : '⇆'}</Text>
          </Pressable>
          <Pressable testID="theme" onPress={() => setThemeIndex((i) => (i + 1) % THEMES.length)} hitSlop={6}>
            <Text style={[styles.headerButton, { color: fg }]}>◐</Text>
          </Pressable>
          <Pressable testID="search" onPress={() => search.setOpen(true)} hitSlop={6}>
            <Text style={[styles.headerButton, { color: fg }]}>⌕</Text>
          </Pressable>
          <Pressable testID="toc" onPress={() => setTocOpen(true)} hitSlop={6}>
            <Text style={[styles.headerButton, { color: fg }]}>☰</Text>
          </Pressable>
        </View>
      </View>

      {/* selection actions */}
      {selection ? (
        <View style={[styles.selectionBar, { bottom: insets.bottom + 34 }]}>
          <Text style={styles.selectionText} numberOfLines={1}>
            {selection.text}
          </Text>
          <Pressable
            testID="selection-highlight"
            hitSlop={6}
            onPress={() => {
              setMarks((m) => [...m, { cfiRange: selection.cfiRange, color: MARK_COLOR, id: `mark-${m.length}` }]);
              reader.current?.clearSelection();
            }}
          >
            <Text style={styles.selectionButton}>Highlight</Text>
          </Pressable>
          <Pressable testID="selection-share" hitSlop={6} onPress={() => Share.share({ message: selection.text })}>
            <Text style={styles.selectionButton}>Share</Text>
          </Pressable>
        </View>
      ) : null}

      {/* footer */}
      <View style={[styles.footer, { bottom: insets.bottom + 4 }]} pointerEvents="none">
        <Text style={[styles.footerText, { color: base.mutedColor }]}>
          {location
            ? `${location.page + 1} / ${location.totalPagesInSection} · ${Math.round(location.progress * 100)}%`
            : ''}
        </Text>
      </View>

      <SearchSheet search={search} />

      <Modal visible={tocOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setTocOpen(false)}>
        <View style={[styles.flex, { backgroundColor: '#fff' }]}>
          <View style={styles.modalHeader}>
            <Text style={styles.h2}>Contents</Text>
            <Pressable onPress={() => setTocOpen(false)} hitSlop={10}>
              <Text style={styles.headerButton}>Done</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
            {toc.map((item, i) => (
              <Pressable
                key={`${item.id}-${i}`}
                testID={`toc-${i}`}
                style={[styles.tocItem, { paddingLeft: 20 + item.depth * 16 }, currentToc === item && styles.tocCurrent]}
                onPress={() => {
                  setTocOpen(false);
                  reader.current?.display(item.href);
                }}
              >
                <Text style={styles.tocText}>{item.label}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

// ---- search -------------------------------------------------------------------------------

const MARK_COLOR = 'rgba(255, 214, 10, 0.45)';
const HIT_COLOR = 'rgba(255, 196, 0, 0.30)';
const CURRENT_HIT_COLOR = 'rgba(255, 140, 0, 0.55)';
const MAX_HITS = 500;

/** Search state for a reader: runs `reader.search()`, keeps hits and their highlights. */
function useBookSearch(reader: React.RefObject<EpubReaderRef | null>) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [running, setRunning] = useState(false);
  const [current, setCurrent] = useState<number | null>(null);
  /** The query whose results are shown (for "No results"). */
  const [searched, setSearched] = useState('');
  const abort = useRef<AbortController | null>(null);

  const run = useCallback(
    async (q: string) => {
      abort.current?.abort();
      setHits([]);
      setCurrent(null);
      setSearched(q.trim());
      if (!q.trim() || !reader.current) return;
      const controller = new AbortController();
      abort.current = controller;
      setRunning(true);
      const found: SearchHit[] = [];
      let flushed = 0;
      try {
        for await (const hit of reader.current.search(q, { signal: controller.signal })) {
          found.push(hit);
          // publish in batches so long result lists don't re-render on every hit
          if (found.length - flushed >= 25) {
            flushed = found.length;
            setHits(found.slice());
          }
          if (found.length >= MAX_HITS) break;
        }
      } finally {
        if (abort.current === controller) {
          setHits(found.slice());
          setRunning(false);
        }
      }
    },
    [reader],
  );

  const go = useCallback(
    (i: number) => {
      setCurrent(i);
      setOpen(false);
      const hit = hits[i];
      if (hit) reader.current?.display(hit.cfi);
    },
    [hits, reader],
  );

  const clear = useCallback(() => {
    abort.current?.abort();
    setQuery('');
    setSearched('');
    setHits([]);
    setCurrent(null);
    setRunning(false);
  }, []);

  useEffect(() => () => abort.current?.abort(), []);

  const highlights = useMemo<Highlight[]>(
    () => hits.map((h, i) => ({ cfiRange: h.cfi, color: i === current ? CURRENT_HIT_COLOR : HIT_COLOR, id: String(i) })),
    [hits, current],
  );

  return { open, setOpen, query, setQuery, hits, running, current, searched, run, go, clear, highlights };
}

function SearchSheet({ search }: { search: ReturnType<typeof useBookSearch> }) {
  const { open, setOpen, query, setQuery, hits, running, current, searched, run, go, clear } = search;
  return (
    <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setOpen(false)}>
      <View style={[styles.flex, { backgroundColor: '#fff' }]}>
        <View style={styles.modalHeader}>
          <Text style={styles.h2}>Search</Text>
          <View style={styles.row}>
            {query || hits.length ? (
              <Pressable testID="search-clear" onPress={clear} hitSlop={10}>
                <Text style={[styles.headerButton, { color: '#666' }]}>Clear</Text>
              </Pressable>
            ) : null}
            <Pressable onPress={() => setOpen(false)} hitSlop={10}>
              <Text style={styles.headerButton}>Done</Text>
            </Pressable>
          </View>
        </View>
        <View style={[styles.row, { paddingHorizontal: 16, paddingBottom: 8 }]}>
          <TextInput
            testID="search-input"
            style={styles.input}
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => run(query)}
            placeholder="Search this book"
            returnKeyType="search"
            autoFocus
            autoCorrect={false}
            autoCapitalize="none"
          />
          <Pressable testID="search-go" style={styles.button} onPress={() => run(query)}>
            <Text style={styles.buttonText}>Search</Text>
          </Pressable>
        </View>
        <Text style={styles.searchStatus}>
          {running
            ? `Searching… ${hits.length} found`
            : hits.length
              ? `${hits.length}${hits.length >= MAX_HITS ? '+' : ''} results`
              : searched
                ? `No results for “${searched}”`
                : ''}
        </Text>
        <FlatList
          data={hits}
          keyExtractor={(h, i) => `${i}-${h.cfi}`}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: 40 }}
          renderItem={({ item, index }) => (
            <Pressable
              testID={`search-hit-${index}`}
              style={[styles.tocItem, { paddingLeft: 16 }, current === index && styles.tocCurrent]}
              onPress={() => go(index)}
            >
              <Text style={styles.searchExcerpt}>
                {item.excerpt.slice(0, item.excerptMatch.start)}
                <Text style={styles.searchMatch}>{item.excerpt.slice(item.excerptMatch.start, item.excerptMatch.end)}</Text>
                {item.excerpt.slice(item.excerptMatch.end)}
              </Text>
            </Pressable>
          )}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  h1: { fontSize: 32, fontWeight: '700', paddingHorizontal: 16, paddingTop: 12 },
  h2: { fontSize: 22, fontWeight: '700' },
  error: { color: '#c00', padding: 16 },
  card: { flexDirection: 'row', gap: 14, padding: 12, borderRadius: 12, backgroundColor: '#fff', alignItems: 'center' },
  cover: { width: 60, height: 90, borderRadius: 4, backgroundColor: '#ddd' },
  title: { fontSize: 17, fontWeight: '600' },
  author: { fontSize: 14, color: '#555', marginTop: 2 },
  meta: { fontSize: 12, color: '#999', marginTop: 4 },
  button: { backgroundColor: '#1a5fb4', paddingVertical: 10, paddingHorizontal: 14, borderRadius: 8, alignItems: 'center' },
  buttonText: { color: '#fff', fontWeight: '600' },
  input: { flex: 1, borderWidth: 1, borderColor: '#ccc', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 9, backgroundColor: '#fff' },
  header: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 36,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerButton: { fontSize: 16, fontWeight: '600', color: '#1a5fb4', paddingHorizontal: 4 },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 13, opacity: 0.7 },
  footer: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  footerText: { fontSize: 12 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 20 },
  tocItem: { paddingVertical: 12, paddingRight: 20, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#ddd' },
  tocCurrent: { backgroundColor: '#eef4ff' },
  tocText: { fontSize: 16 },
  selectionBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#222',
  },
  selectionText: { flex: 1, color: '#ddd', fontSize: 13 },
  selectionButton: { color: '#fff', fontWeight: '700', fontSize: 15 },
  searchStatus: { fontSize: 13, color: '#777', paddingHorizontal: 16, paddingBottom: 6 },
  searchExcerpt: { fontSize: 15, lineHeight: 21, color: '#333' },
  searchMatch: { fontWeight: '700', backgroundColor: 'rgba(255, 196, 0, 0.35)', color: '#000' },
});
