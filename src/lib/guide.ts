/**
 * The guide's index. Drives navigation, metadata, and the sitemap.
 */

export const GUIDE_UPDATED = "2026-12-12";

export const A_YEAR_TO_LEARN_JAPANESE = "https://docs.google.com/document/d/10bRzVblKVOsQJjTc2PIi1Gbj_LrsJCkMkh0SutXCZdI/edit";
export const MORG = "https://morg.systems";
export const REFOLD_ROADMAP = "https://refold.la/roadmap";

export interface GuideChapter {
  /** "" for /guide. */
  slug: string;
  /** Short label for navigation. */
  nav: string;
  title: string;
  description: string;
  minutes: number;
  sections: { id: string; label: string }[];
}

export const GUIDE_CHAPTERS: GuideChapter[] = [
  {
    slug: "",
    nav: "Guide",
    title: "Japanese immersion quickstart & resources",
    description:
      "A short getting-started overview, links to the community guides worth reading in full, the core lookup and mining tools, goal sizing, and a difficulty-ranked media finder.",
    minutes: 5,
    sections: [
      { id: "start", label: "Quickstart" },
      { id: "guides", label: "Full community guides" },
      { id: "tools", label: "Core tools" },
      { id: "find", label: "What to watch and read" },
      { id: "realistic-goals", label: "Sizing goals" },
      { id: "how-it-fits", label: "Using immersionlog" },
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
