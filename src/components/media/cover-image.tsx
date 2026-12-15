"use client";

import Image from "next/image";
import { useState, type ComponentProps, type ReactNode } from "react";
import { needsNoReferrer, shouldBypassImageOptimizer } from "@/lib/image-hosts";

type CoverImageProps = Omit<ComponentProps<typeof Image>, "src" | "onError"> & {
  src: string;
  fallback?: ReactNode;
};

/**
 * Client Next `<Image>` wrapper for external cover & banner URLs:
 * automatically sets `unoptimized` / `referrerPolicy="no-referrer"` from `image-hosts.ts`
 * and swaps to `fallback` (instead of showing a broken image icon) if the remote image fails.
 */
export function CoverImage({ src, alt, unoptimized, referrerPolicy, fallback = null, ...rest }: CoverImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (failedSrc === src) return <>{fallback}</>;

  return (
    <Image
      src={src}
      alt={alt}
      unoptimized={unoptimized ?? shouldBypassImageOptimizer(src)}
      referrerPolicy={referrerPolicy ?? (needsNoReferrer(src) ? "no-referrer" : undefined)}
      onError={() => setFailedSrc(src)}
      {...rest}
    />
  );
}
