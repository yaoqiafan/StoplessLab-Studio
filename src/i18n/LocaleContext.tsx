import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { loadUserPrefs, saveUserPrefs } from '../utils/userPrefs';

export type Locale = 'zh' | 'en';

export interface Bilingual {
  zh: string;
  en: string;
}

interface LocaleContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
  pick: (zh: string, en: string) => string;
}

const STORAGE_KEY = 'stoplesslab_locale_v1';

const LocaleContext = createContext<LocaleContextValue | null>(null);

export const LocaleProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [locale, setLocaleState] = useState<Locale>(() => loadUserPrefs().locale);

  useEffect(() => {
    document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
    try {
      window.localStorage.setItem(STORAGE_KEY, locale);
    } catch {
      // ignore storage errors
    }
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    saveUserPrefs({ locale: next });
  }, []);

  const toggleLocale = useCallback(() => {
    setLocaleState((prev) => {
      const next = prev === 'zh' ? 'en' : 'zh';
      saveUserPrefs({ locale: next });
      return next;
    });
  }, []);

  const pick = useCallback(
    (zh: string, en: string) => (locale === 'zh' ? zh : en),
    [locale],
  );

  const value = useMemo(
    () => ({ locale, setLocale, toggleLocale, pick }),
    [locale, setLocale, toggleLocale, pick],
  );

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
};

export function useLocale(): LocaleContextValue {
  const ctx = useContext(LocaleContext);
  if (!ctx) {
    throw new Error('useLocale must be used inside LocaleProvider');
  }
  return ctx;
}
