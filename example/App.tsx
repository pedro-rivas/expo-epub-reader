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
  type NavItem,
  type ReaderLocation,
  type ReaderTheme,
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
          <Pressable testID="toc" onPress={() => setTocOpen(true)} hitSlop={6}>
            <Text style={[styles.headerButton, { color: fg }]}>☰</Text>
          </Pressable>
        </View>
      </View>

      {/* footer */}
      <View style={[styles.footer, { bottom: insets.bottom + 4 }]} pointerEvents="none">
        <Text style={[styles.footerText, { color: base.mutedColor }]}>
          {location
            ? `${location.page + 1} / ${location.totalPagesInSection} · ${Math.round(location.progress * 100)}%`
            : ''}
        </Text>
      </View>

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
});
