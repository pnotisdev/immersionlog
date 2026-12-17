"use client";

import Link from "next/link";
import { useState } from "react";
import { Shuffle } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { MEDIA_TYPE_META } from "@/lib/media";
import { mediaPath } from "@/lib/title-path";
import { Thumb } from "@/components/media/poster";
import { Button } from "@/components/ui/button";
import type { MediaCardData } from "./media-card";

/** "Can't decide?" on the planning shelf: one title at random, again until one sticks. */
export function PlanPicker({ items }: { items: MediaCardData[] }) {
  const t = useT();
  const [picked, setPicked] = useState<MediaCardData | null>(null);
  if (items.length < 2) return null;

  function roll() {
    const pool = items.filter((i) => i.mediaItemId !== picked?.mediaItemId);
    setPicked(pool[Math.floor(Math.random() * pool.length)]);
  }

  return (
    <div className="mb-5 flex flex-wrap items-center gap-3">
      <Button variant="outline" size="sm" onClick={roll}>
        <Shuffle /> {picked ? t("Pick another") : t("Pick one for me")}
      </Button>
      {picked && (
        <Link
          href={mediaPath({ id: picked.mediaItemId, slug: picked.slug })}
          className="flex min-w-0 items-center gap-2.5 rounded-md py-1 pr-2 hover:bg-muted"
        >
          <Thumb src={picked.coverUrl} title={picked.title} size="sm" />
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium text-foreground">{picked.title}</span>
            <span className="block text-xs text-muted-foreground">{t(MEDIA_TYPE_META[picked.type].label)}</span>
          </span>
        </Link>
      )}
    </div>
  );
}
