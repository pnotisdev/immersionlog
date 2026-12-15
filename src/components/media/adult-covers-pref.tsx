"use client";

import { useEffect } from "react";
import type { NsfwMode } from "@/lib/nsfw";

/**
 * Mirrors the viewer's adult-content setting onto <html>, so the blur rule in globals.css
 * (data-adult-covers) and the reveal buttons (data-nsfw-mode, see adult-reveal.tsx) also
 * work inside dialogs and menus: those render in portals outside the layout wrapper that
 * carries the same attributes for first paint.
 */
export function AdultCoversPref({ mode }: { mode: NsfwMode }) {
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.nsfwMode = mode;
    if (mode === "show") root.dataset.adultCovers = "show";
    else delete root.dataset.adultCovers;
    return () => {
      delete root.dataset.adultCovers;
      delete root.dataset.nsfwMode;
    };
  }, [mode]);
  return null;
}
