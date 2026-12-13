import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import en from "@i18n/en.json";
import fr from "@i18n/fr.json";
import th from "@i18n/th.json";
import zh from "@i18n/zh.json";
import { api } from "@/lib/api";

export type MessagePack = {
  code: string;
  name: string;
  messages: Record<string, string>;
};

export type LanguageInfo = {
  code: string;
  name: string;
  builtin: boolean;
  overridden: boolean;
  translated: number;
  total: number;
};

export type LanguageIndex = {
  default: string;
  rev: string;
  languages: LanguageInfo[];
};

const CHOICE_KEY = "siroc.lang";
const SERVER_KEY = "siroc.lang.server";
const empty: Record<string, string> = {};

export const builtinPacks: Record<string, MessagePack> = {
  en: en as MessagePack,
  th: th as MessagePack,
  zh: zh as MessagePack,
  fr: fr as MessagePack,
};

export function translate(
  messages: Record<string, string> | undefined,
  fallback: Record<string, string>,
  key: string,
  vars?: Record<string, string | number>,
) {
  const raw = (messages && messages[key]) || fallback[key] || key;
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (all, name: string) => (vars[name] == null ? all : String(vars[name])));
}

type I18nValue = {
  t: (key: string, vars?: Record<string, string | number>) => string;
  code: string;
  followsDefault: boolean;
  catalog: LanguageIndex | null;
  setLanguage: (code: string) => void;
  reload: () => Promise<void>;
};

const I18nContext = createContext<I18nValue | null>(null);

function readStorage(key: string) {
  try {
    return localStorage.getItem(key) || "";
  } catch {
    return "";
  }
}

function writeStorage(key: string, value: string) {
  try {
    if (!value) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* private mode */
  }
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [choice, setChoice] = useState(() => readStorage(CHOICE_KEY));
  const [serverDefault, setServerDefault] = useState(() => readStorage(SERVER_KEY) || "en");
  const [catalog, setCatalog] = useState<LanguageIndex | null>(null);
  const [extra, setExtra] = useState<{ code: string; messages: Record<string, string> } | null>(null);

  const reload = useCallback(async () => {
    const index = await api.get<LanguageIndex>("/api/i18n");
    setCatalog(index);
    if (index.default) {
      setServerDefault(index.default);
      writeStorage(SERVER_KEY, index.default);
    }
  }, []);

  useEffect(() => {
    reload().catch(() => undefined);
  }, [reload]);

  useEffect(() => {
    if (!catalog || !choice) return;
    if (!catalog.languages.some((lang) => lang.code === choice)) {
      writeStorage(CHOICE_KEY, "");
      setChoice("");
    }
  }, [catalog, choice]);

  const knownChoice = choice && (!catalog || catalog.languages.some((lang) => lang.code === choice)) ? choice : "";
  const code = knownChoice || catalog?.default || serverDefault || "en";
  const info = catalog?.languages.find((lang) => lang.code === code);
  const overridden = !!info?.overridden;
  const embedded = builtinPacks[code];

  useEffect(() => {
    document.documentElement.lang = code || "en";
  }, [code]);

  useEffect(() => {
    if (embedded && !overridden) return;
    let stop = false;
    const rev = catalog?.rev || "0";
    api
      .get<MessagePack>(`/api/i18n/${encodeURIComponent(code)}?v=${encodeURIComponent(rev)}`)
      .then((pack) => {
        if (!stop) setExtra({ code, messages: pack.messages || {} });
      })
      .catch(() => {
        if (!stop) setExtra(null);
      });
    return () => {
      stop = true;
    };
  }, [code, overridden, catalog?.rev, embedded]);

  const messages = extra?.code === code ? extra.messages : overridden ? empty : embedded?.messages;
  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => translate(messages, builtinPacks.en.messages, key, vars),
    [messages],
  );

  const setLanguage = useCallback((next: string) => {
    writeStorage(CHOICE_KEY, next);
    setChoice(next);
  }, []);

  const value = useMemo(
    () => ({
      t,
      code,
      followsDefault: !knownChoice,
      catalog,
      setLanguage,
      reload,
    }),
    [t, code, knownChoice, catalog, setLanguage, reload],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const value = useContext(I18nContext);
  if (!value) throw new Error("useI18n requires I18nProvider");
  return value;
}
