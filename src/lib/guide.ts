/**
 * The guide's index. Drives navigation, metadata, and the sitemap.
 */

export const GUIDE_UPDATED = "2026-12-15";

export const A_YEAR_TO_LEARN_JAPANESE = "https://docs.google.com/document/d/10bRzVblKVOsQJjTc2PIi1Gbj_LrsJCkMkh0SutXCZdI/edit";
export const MORG = "https://morg.systems";
export const REFOLD_ROADMAP = "https://refold.la/roadmap";

export interface GuideChapter {
  /** "" for /guide. */
  slug: string;
  /** Short label for navigation. */
  nav: string;
  /** Tight, keyword-aligned HTML <title> override (defaults to `title`). */
  seoTitle?: string;
  title: string;
  description: string;
  minutes: number;
  sections: { id: string; label: string }[];
}

export const GUIDE_CHAPTERS: GuideChapter[] = [
  {
    slug: "",
    nav: "Immersion guide",
    seoTitle: "Japanese Immersion Guide: Learn with Anime, Manga & Books",
    title: "Japanese immersion guide: how to learn with native media",
    description:
      "How Japanese immersion works from week one: kana, Anki FSRS, Yomitan setup, best beginner anime and Japanese graded readers ranked by Jiten.moe difficulty, and daily hour goals.",
    minutes: 5,
    sections: [
      { id: "start", label: "How to start" },
      { id: "guides", label: "Community guides" },
      { id: "tools", label: "Essential tools" },
      { id: "find", label: "Media & graded readers" },
      { id: "realistic-goals", label: "Hours & goals" },
      { id: "how-it-fits", label: "Tracking immersion" },
    ],
  },
  {
    slug: "how-many-hours",
    nav: "How many hours?",
    seoTitle: "How Many Hours to Learn Japanese? JLPT, FSI & Immersion Data",
    title: "How many hours does it take to learn Japanese?",
    description:
      "Honest hour estimates for JLPT N5 to N1, FSI's 2,200-hour benchmark, reading speed milestones in characters per hour, and how daily immersion hours add up.",
    minutes: 6,
    sections: [
      { id: "summary", label: "Quick answer" },
      { id: "jlpt-hours", label: "JLPT & FSI hours" },
      { id: "reading-speed", label: "Reading speed & volume" },
      { id: "daily-pace", label: "Calendar time by pace" },
      { id: "measuring", label: "Measuring hours" },
    ],
  },
];

export function guidePath(slug: string): string {
  return slug ? `/guide/${slug}` : "/guide";
}

export function guideChapter(slug: string): GuideChapter {
  const c = GUIDE_CHAPTERS.find((x) => x.slug === slug);
  if (!c) throw new Error(`Unknown guide chapter: ${slug}`);
  return c;
}

export function adjacentChapters(slug: string): { prev: GuideChapter | null; next: GuideChapter | null } {
  const i = GUIDE_CHAPTERS.findIndex((x) => x.slug === slug);
  return { prev: GUIDE_CHAPTERS[i - 1] ?? null, next: GUIDE_CHAPTERS[i + 1] ?? null };
}
