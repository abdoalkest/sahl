import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { dictionary, type DictionaryKey } from './dictionary';

export type Locale = 'ar' | 'en';
export type Direction = 'rtl' | 'ltr';

type LocaleContextValue = {
  locale: Locale;
  direction: Direction;
  setLocale: (locale: Locale) => void;
  toggleLocale: () => void;
  t: (key: DictionaryKey) => string;
  /** Picks the Arabic or English value of a database record. */
  pick: (value: { ar?: string | null; en?: string | null }) => string;
};

const LocaleContext = createContext<LocaleContextValue | null>(null);

const STORAGE_KEY = 'sahl.locale';

function readStoredLocale(): Locale {
  if (typeof window === 'undefined') return 'ar';
  const stored = window.localStorage.getItem(STORAGE_KEY);
  return stored === 'en' || stored === 'ar' ? stored : 'ar';
}

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(readStoredLocale);
  const direction: Direction = locale === 'ar' ? 'rtl' : 'ltr';

  // The document element carries the language and direction, so every logical
  // property in CSS resolves for the whole tree at once.
  useEffect(() => {
    const root = document.documentElement;
    root.lang = locale;
    root.dir = direction;
    window.localStorage.setItem(STORAGE_KEY, locale);
  }, [locale, direction]);

  const setLocale = useCallback((next: Locale) => setLocaleState(next), []);
  const toggleLocale = useCallback(
    () => setLocaleState((current) => (current === 'ar' ? 'en' : 'ar')),
    [],
  );

  const value = useMemo<LocaleContextValue>(
    () => ({
      locale,
      direction,
      setLocale,
      toggleLocale,
      t: (key) => dictionary[key][locale],
      pick: (entry) => (locale === 'ar' ? entry.ar ?? entry.en ?? '' : entry.en ?? entry.ar ?? ''),
    }),
    [locale, direction, setLocale, toggleLocale],
  );

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale(): LocaleContextValue {
  const context = useContext(LocaleContext);
  if (!context) throw new Error('useLocale must be used inside LocaleProvider');
  return context;
}
