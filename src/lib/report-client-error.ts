"use client";

/** Send a browser-side error to the server log (src/app/api/client-error). Never throws. */
export function reportClientError(error: unknown, where: string, componentStack?: string | null) {
  try {
    const e = error instanceof Error ? error : new Error(String(error));
    const body = JSON.stringify({
      message: e.message,
      digest: (e as Error & { digest?: string }).digest,
      stack: e.stack,
      componentStack: componentStack ?? undefined,
      where,
      path: window.location.pathname + window.location.search,
    });
    if (!navigator.sendBeacon?.("/api/client-error", new Blob([body], { type: "application/json" }))) {
      void fetch("/api/client-error", { method: "POST", body, keepalive: true, headers: { "Content-Type": "application/json" } });
    }
  } catch {
    /* reporting must never cause a second error */
  }
}
