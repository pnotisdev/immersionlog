"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";
import { useT } from "@/lib/i18n/client";
import { reportClientError } from "@/lib/report-client-error";

/** Next's redirect()/notFound() travel as thrown errors; they must reach Next's own boundaries. */
function isNextControlFlow(error: unknown): boolean {
  const digest = (error as { digest?: unknown } | null)?.digest;
  return typeof digest === "string" && (digest.startsWith("NEXT_REDIRECT") || digest.startsWith("NEXT_HTTP_ERROR_FALLBACK") || digest === "NEXT_NOT_FOUND");
}

/**
 * Keeps one broken piece from taking the whole page down: if anything inside throws
 * while rendering, this shows `fallback` (by default a one-line notice with a reload
 * link) in its place, and reports the error to the server log. Used around the
 * independent parts of the app shell and the timer page.
 */
export class SectionBoundary extends Component<{ name: string; children: ReactNode; fallback?: ReactNode }, { error: unknown }> {
  state: { error: unknown } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (!isNextControlFlow(error)) reportClientError(error, `section:${this.props.name}`, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (error === null) return this.props.children;
    // Not ours to handle: pass it on up to Next.
    if (isNextControlFlow(error)) throw error;
    if (this.props.fallback !== undefined) return this.props.fallback;
    return (
      <FailedNotice />
    );
  }
}

function FailedNotice() {
  const t = useT();
  return (
    <div role="alert" className="rounded-xl border border-dashed border-line-strong px-4 py-3 text-sm text-muted-foreground">
      {t("This part of the page couldn't load.")}{" "}
      <button type="button" onClick={() => window.location.reload()} className="font-medium text-foreground underline underline-offset-4">
        {t("Reload")}
      </button>
    </div>
  );
}
