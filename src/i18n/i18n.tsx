import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Lang } from '../domain/schema';
import { pickLang, translate, type Table, type Translate } from './core';

type Files = Record<string, () => Promise<Table>>;
/** A new folder with a `ui.json` is a new language. */
const ui = import.meta.glob('/locales/*/ui.json', { import: 'default' }) as Files;
const anatomy = import.meta.glob('/locales/*/anatomy.json', { import: 'default' }) as Files;
/** Other names people type into the search. A language may lack them. */
const synonyms = import.meta.glob('/locales/*/search.json', { import: 'default' }) as Files;
/** `@locales` is `locales/`, or the fixture folder in `--mode fixture`. Files may still be missing. */
const guidance = import.meta.glob('@locales/*/content-*.json', { import: 'default' }) as Files;

const langOf = (path: string) => path.split('/').at(-2) as Lang;
export const LANGUAGES: readonly Lang[] = Object.keys(ui).map(langOf).sort();

/** The language's own name for itself: English, 한국어, 日本語. */
export function nativeName(lang: Lang): string {
  try { return new Intl.DisplayNames([lang], { type: 'language' }).of(lang) ?? lang; } catch { return lang; }
}

async function loadTable(lang: Lang): Promise<Table> {
  const loaders = [ui, anatomy, synonyms, guidance].flatMap((files) => Object.entries(files)).filter(([p]) => langOf(p) === lang).map(([, load]) => load());
  return Object.assign({}, ...(await Promise.all(loaders)));
}

const KEY = 'massage-guide.lang';
const readSaved = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const save = (lang: Lang) => { try { localStorage.setItem(KEY, lang); } catch { /* storage is optional */ } };

export const initialLang = (): Lang => pickLang(LANGUAGES, navigator.languages ?? [navigator.language], readSaved());

interface I18n { lang: Lang; t: Translate; has: (key: string) => boolean; setLang: (lang: Lang) => void }
const Context = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ lang: Lang; table: Table } | null>(null);
  const wanted = useRef<Lang>(initialLang());

  const load = useCallback(async (lang: Lang) => {
    wanted.current = lang;
    const table = await loadTable(lang);
    if (wanted.current === lang) setState({ lang, table });
  }, []);
  useEffect(() => { void load(wanted.current); }, [load]);

  const value = useMemo<I18n | null>(() => state && {
    lang: state.lang,
    t: (key, vars) => translate(state.table, key, vars),
    has: (key) => key in state.table,
    setLang: (lang) => { save(lang); void load(lang); },
  }, [state, load]);

  useEffect(() => {
    if (!value) return;
    document.documentElement.lang = value.lang;
    document.title = value.t('app.title');
  }, [value]);

  return value && <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useI18n(): I18n {
  const v = useContext(Context);
  if (!v) throw new Error('useI18n outside I18nProvider');
  return v;
}
