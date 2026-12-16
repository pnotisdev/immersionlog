"use client";

import dynamic from "next/dynamic";
import { createContext, useContext, useEffect, type ReactNode } from "react";
import { createTranslator, type Locale, type Translate } from "./index";

const english = createTranslator("en");
const I18nContext = createContext(english);

/** Its own chunk: only members who use the app in Japanese download the phrases. */
const JapaneseProvider = dynamic(() => import("./ja-provider"));

/** Mounted by the app shell. Anything outside it (the logged-out pages) stays English. */
export function I18nProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return locale === "ja" ? <JapaneseProvider>{children}</JapaneseProvider> : children;
}

export function TranslatorContext({ t, children }: { t: Translate; children: ReactNode }) {
  // Dialogs and menus render outside the shell, straight in <body>.
  useEffect(() => {
    document.documentElement.lang = t.locale;
    return () => {
      document.documentElement.lang = "en";
    };
  }, [t]);
  return <I18nContext value={t}>{children}</I18nContext>;
}

export const useT = () => useContext(I18nContext);
