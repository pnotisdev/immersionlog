"use client";

import type { ReactNode } from "react";
import { TranslatorContext } from "./client";
import { createTranslator } from "./index";
import { ja } from "./ja";

const japanese = createTranslator("ja", ja);

export default function JapaneseProvider({ children }: { children: ReactNode }) {
  return <TranslatorContext t={japanese}>{children}</TranslatorContext>;
}
