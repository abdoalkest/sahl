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

/* A new key on purpose: the old one was written on every visit, so an English
   default from before the switch looked like a choice the reader had made and
   kept them on English for good (owner, 23 Dec 2026). */
const STORAGE_KEY = 'sahl.locale.v2';

/* The site opens in English: the owner reads it in English and finds it the
   better-looking of the two (22 Dec 2026). A visitor who switches to Arabic
   keeps it — the choice is stored — and Arabic stays a full language, not a
   translation of the screen. */
function readStoredLocale(): Locale {
  /* No window means the page is being drawn before it reaches a browser: the
     language of that first draw is Arabic too, or the visitor meets an English
     page and switches it back by hand (owner, 25 Dec 2026). */
  if (typeof window === 'undefined') return 'ar';
  const stored = window.localStorage.getItem(STORAGE_KEY);
  /* The site speaks Arabic until the reader chooses otherwise. A visitor whose
     browser is in English used to land on an English site and had to switch
     back; the saved choice still wins (owner, 23 Dec 2026). */
  return stored === 'en' || stored === 'ar' ? stored : 'ar';
}

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(readStoredLocale);
  const direction: Direction = locale === 'ar' ? 'rtl' : 'ltr';

  // The document element carries the language and direction, so every logical
  // property in CSS resolves for the whole tree at once.
  /* The document element carries the language and direction, so every logical
     property in CSS resolves for the whole tree at once. Nothing is written to
     storage here: a visit is not a choice. */
  useEffect(() => {
    const root = document.documentElement;
    root.lang = locale;
    root.dir = direction;
  }, [locale, direction]);

  const remember = useCallback((next: Locale) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Private mode: the choice lasts for the visit.
    }
  }, []);

  const setLocale = useCallback(
    (next: Locale) => {
      remember(next);
      setLocaleState(next);
    },
    [remember],
  );
  const toggleLocale = useCallback(
    () =>
      setLocaleState((current) => {
        const next = current === 'ar' ? 'en' : 'ar';
        remember(next);
        return next;
      }),
    [remember],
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
