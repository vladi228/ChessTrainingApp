import { OpeningBook } from '@chess/shared';
import { useEffect, useState } from 'react';

let loading: Promise<OpeningBook> | null = null;

/** The opening data is ~0.75 MB, so it's loaded only when a page needs it. */
export function loadOpeningBook(): Promise<OpeningBook> {
  loading ??= import('@chess/shared/openings-data').then((m) => new OpeningBook(m.default));
  return loading;
}

export function useOpeningBook(): OpeningBook | null {
  const [book, setBook] = useState<OpeningBook | null>(null);
  useEffect(() => {
    let alive = true;
    void loadOpeningBook().then((b) => alive && setBook(b));
    return () => {
      alive = false;
    };
  }, []);
  return book;
}
