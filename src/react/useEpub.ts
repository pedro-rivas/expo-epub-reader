import { useEffect, useState } from 'react';

import type { Book } from '../core/book';
import { openEpub, type EpubSource } from '../loaders';

export interface UseEpubResult {
  book: Book | null;
  loading: boolean;
  error: Error | null;
}

interface State {
  source: EpubSource | null | undefined;
  book: Book | null;
  error: Error | null;
}

/**
 * Open a book from bytes, a local uri or a url. The book is destroyed when the source
 * changes or the component unmounts. Pass a memoized/stable `source`.
 */
export function useEpub(source: EpubSource | null | undefined): UseEpubResult {
  const [state, setState] = useState<State>({ source: undefined, book: null, error: null });

  useEffect(() => {
    if (!source) return;
    let cancelled = false;
    let opened: Book | null = null;
    openEpub(source)
      .then((book) => {
        if (cancelled) {
          book.destroy();
          return;
        }
        opened = book;
        setState({ source, book, error: null });
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ source, book: null, error: error instanceof Error ? error : new Error(String(error)) });
      });
    return () => {
      cancelled = true;
      opened?.destroy();
    };
  }, [source]);

  // Results for a previous source are never exposed.
  const current = !!source && state.source === source;
  return {
    book: current ? state.book : null,
    loading: !!source && !current,
    error: current ? state.error : null,
  };
}
