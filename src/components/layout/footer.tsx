import Link from "next/link";
import type { ReactNode } from "react";
import { createTranslator, type Translate } from "@/lib/i18n";
import { rich } from "@/lib/i18n/rich";
import { cn } from "@/lib/utils";
import { Wordmark } from "./mark";

const SOURCES = "AniList, VNDB, Jiten.moe, Syosetu, Kakuyomu, MangaDex, Aozora Bunko, BOOTH, DLsite, Bookmeter, TMDB & Google Books";
const english = createTranslator("en");

const GITHUB_URL = "https://github.com/pnotisdev/immersionlog";

function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden className={className}>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8" />
    </svg>
  );
}

/**
 * Unified footer for both logged-out visitors (`variant="marketing"`) and signed-in
 * members (`variant="app"`), sharing warm paper / sumi-ink editorial structure.
 */
export function Footer({
  variant = "marketing",
  action,
  containerClassName,
  className,
  homeHref = "/",
  t = english,
}: {
  variant?: "marketing" | "app";
  action?: ReactNode;
  containerClassName?: string;
  className?: string;
  /** Where the wordmark links — "/dashboard" inside the signed-in app, "/" everywhere else. */
  homeHref?: string;
  /** Only the app variant is translated. */
  t?: Translate;
}) {
  const linkCls = "text-muted-foreground transition-colors hover:text-foreground";
  const colCls = "grid content-start gap-2.5 text-sm";

  if (variant === "app") {
    return (
      <footer className={cn("border-t border-border bg-surface-2/45 dark:bg-surface/40", className)}>
        <div className={cn("mx-auto w-full px-4 py-8", containerClassName ?? "max-w-[1320px] sm:px-6 lg:px-8")}>
          <div className="flex flex-col gap-8 lg:flex-row lg:items-start lg:justify-between">
            <div className="max-w-xs">
              <Link href={homeHref} className="inline-flex text-foreground">
                <Wordmark markSize={15} textClassName="text-sm font-semibold" />
              </Link>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                {t("Personal Japanese immersion diary for anime, books, visual novels, and listening.")}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                <span className="hidden items-center gap-1.5 rounded-sm border border-border bg-surface px-2.5 py-0.5 sm:inline-flex">
                  <span>{rich(t("Press <k>N</k> to track"), { k: (c) => <kbd className="font-mono font-medium text-foreground">{c}</kbd> })}</span>
                </span>
                <a
                  href={GITHUB_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-surface px-2.5 py-0.5 transition-colors hover:border-line-strong hover:text-foreground"
                >
                  <GitHubIcon className="size-3" />
                  <span>GitHub · MIT</span>
                </a>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-x-8 gap-y-6 text-xs sm:gap-x-12">
              <nav aria-label={t("Workspace")} className="grid content-start gap-2">
                <p className="font-medium text-foreground">{t("Workspace")}</p>
                <Link href="/dashboard" className={linkCls}>
                  {t("Journal")}
                </Link>
                <Link href="/discover" className={linkCls}>
                  {t("Discover")}
                </Link>
                <Link href="/discover/youtube" className={linkCls}>
                  YouTube
                </Link>
                <Link href="/clubs" className={linkCls}>
                  {t("Clubs")}
                </Link>
                <Link href="/settings" className={linkCls}>
                  {t("Settings")}
                </Link>
              </nav>
              <nav aria-label={t("Study tools")} className="grid content-start gap-2">
                <p className="font-medium text-foreground">{t("Study")}</p>
                <Link href="/guide" className={linkCls}>
                  {t("Guide")}
                </Link>
                <Link href="/grammar-guide" className={linkCls}>
                  {t("Grammar")}
                </Link>
                <Link href="/tools" className={linkCls}>
                  {t("Tools")}
                </Link>
                <Link href="/texthooker" className={linkCls}>
                  {t("Texthooker")}
                </Link>
              </nav>
              <nav aria-label={t("Project")} className="grid content-start gap-2">
                <p className="font-medium text-foreground">{t("Project")}</p>
                <Link href="/compare" className={linkCls}>
                  {t("Compare")}
                </Link>
                <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" className={linkCls}>
                  GitHub
                </a>
                <Link href="/terms" className={linkCls}>
                  {t("Terms")}
                </Link>
                <Link href="/privacy" className={linkCls}>
                  {t("Privacy")}
                </Link>
              </nav>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-border/70 pt-4 text-[11px] text-dim">
            <p>
              {t("Metadata & covers via {sources}.", { sources: SOURCES })}
            </p>
            <div className="flex items-center gap-4">
              {action}
              <span>{t("MIT License · Open Source")}</span>
            </div>
          </div>
        </div>
      </footer>
    );
  }

  return (
    <footer className={cn("border-t border-border bg-surface-2/45 dark:bg-surface/40", className)}>
      <div className={cn("mx-auto w-full px-5 py-12 sm:px-8", containerClassName ?? "max-w-[1140px]")}>
        <div className="grid grid-cols-2 gap-x-8 gap-y-10 sm:grid-cols-4 lg:grid-cols-[minmax(0,1.7fr)_repeat(3,minmax(0,1fr))]">
          <div className="col-span-2 sm:col-span-4 lg:col-span-1">
            <Link href={homeHref} className="inline-flex text-foreground">
              <Wordmark markSize={16} textClassName="text-[15px] font-semibold" />
            </Link>
            <p className="mt-3 max-w-xs text-xs leading-[1.7] text-muted-foreground">
              Open-source Japanese immersion journal for everything you watch, read, and listen to.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
              <a
                href={GITHUB_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-surface px-3 py-1 font-medium text-foreground transition-colors hover:border-line-strong"
              >
                <GitHubIcon className="size-3.5" />
                <span>GitHub · MIT</span>
              </a>
              <span lang="ja" className="text-[11px] text-dim">
                日本語イマージョン日記
              </span>
            </div>
          </div>

          <nav aria-label="Explore" className={colCls}>
            <p className="font-medium text-foreground">Explore</p>
            <Link href="/titles" className={linkCls}>
              Japanese titles
            </Link>
            <Link href="/guide" className={linkCls}>
              Learning guide
            </Link>
            <Link href="/grammar-guide" className={linkCls}>
              Grammar course
            </Link>
            <Link href="/compare" className={linkCls}>
              How it compares
            </Link>
          </nav>

          <nav aria-label="Study and tools" className={colCls}>
            <p className="font-medium text-foreground">Study &amp; tools</p>
            <Link href="/grammar/n5" className={linkCls}>
              JLPT grammar decks
            </Link>
            <Link href="/tools" className={linkCls}>
              Practice tools
            </Link>
            <Link href="/tools/reading-speed" className={linkCls}>
              Reading speed test
            </Link>
            <Link href="/tools/kana" className={linkCls}>
              Kana &amp; conjugation
            </Link>
          </nav>

          <nav aria-label="Account and project" className={colCls}>
            <p className="font-medium text-foreground">Account &amp; project</p>
            <Link href="/signup" className={linkCls}>
              Create free account
            </Link>
            <Link href="/login" className={linkCls}>
              Sign in
            </Link>
            <Link href="/terms" className={linkCls}>
              Terms
            </Link>
            <Link href="/privacy" className={linkCls}>
              Privacy
            </Link>
          </nav>
        </div>

        <div className="mt-10 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-border/80 pt-5 text-xs text-dim">
          <p>
            Metadata &amp; cover art from{" "}
            <a href="https://anilist.co" className="underline-offset-4 hover:text-foreground hover:underline" rel="noopener" target="_blank">
              AniList
            </a>
            , VNDB, Jiten.moe, Syosetu, Kakuyomu, MangaDex, Aozora Bunko, BOOTH, DLsite, Bookmeter, TMDB &amp; Google Books.
          </p>
          <span>MIT License · Open Source</span>
        </div>
      </div>
    </footer>
  );
}
