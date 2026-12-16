"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Play, Plus } from "lucide-react";
import { toast } from "sonner";
import { startTimer } from "@/actions/sessions";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { SessionDialog } from "@/components/sessions/session-dialog";
import type { LibraryPick } from "./types";
import { MediaCard, type MediaCardData } from "./media-card";

const ACTION =
  "flex size-7 items-center justify-center rounded-full bg-black/70 text-white shadow backdrop-blur-sm transition-colors hover:bg-black/85 focus-visible:opacity-100 sm:size-8";

/**
 * The library grid with hover quick-log actions (start timer or log time) backed by a
 * single shared SessionDialog so N library cards don't mount N modals or duplicate the
 * full library picker array in the RSC payload.
 */
export function LibraryQuickLogGrid({
  items,
  entries,
  tz,
}: {
  items: { id: string; item: MediaCardData }[];
  entries: LibraryPick[];
  tz: string;
}) {
  const t = useT();
  const router = useRouter();
  const [logItem, setLogItem] = useState<MediaCardData | null>(null);
  const [startingId, setStartingId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function stop(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
  }

  function startNow(e: React.MouseEvent, item: MediaCardData) {
    stop(e);
    setStartingId(item.mediaItemId);
    startTransition(async () => {
      try {
        const res = await startTimer({ mediaItemId: item.mediaItemId, mediaType: item.type, label: null });
        if (!res.ok) toast.error(t(res.error));
        else {
          if (res.data.savedPrevious) toast(t("Saved the timer that was running"));
          toast.success(t("Timer started · {title}", { title: item.title }));
        }
        router.refresh();
      } finally {
        setStartingId(null);
      }
    });
  }

  return (
    <>
      <div className="grid gap-x-5 gap-y-6" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(132px, 1fr))" }}>
        {items.map(({ id, item }) => {
          const isStarting = pending && startingId === item.mediaItemId;
          return (
            <div key={id} className="group/card relative">
              <MediaCard item={item} />
              {/* A frame the cover's shape (2:3, like .poster) so the buttons sit in its lower
                  corner, clear of the progress bar, outside the card's link. Always visible on
                  touch screens, on hover or keyboard focus elsewhere. */}
              <div className="pointer-events-none absolute inset-x-0 top-0 aspect-[2/3]">
                <div className="pointer-events-auto absolute right-1.5 bottom-2 flex gap-1.5 transition-opacity sm:opacity-0 sm:group-hover/card:opacity-100 sm:has-focus-visible:opacity-100">
                  <button
                    type="button"
                    aria-label={t("Start a timer for {title}", { title: item.title })}
                    title={t("Start timer")}
                    onClick={(e) => startNow(e, item)}
                    disabled={pending}
                    className={cn(ACTION, isStarting && "animate-pulse")}
                  >
                    <Play className="size-3.5 fill-current" />
                  </button>
                  <button
                    type="button"
                    aria-label={t("Log time for {title}", { title: item.title })}
                    title={t("Log time")}
                    onClick={(e) => {
                      stop(e);
                      setLogItem(item);
                    }}
                    className={ACTION}
                  >
                    <Plus className="size-4" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <SessionDialog
        open={logItem !== null}
        onOpenChange={(open) => {
          if (!open) setLogItem(null);
        }}
        description={logItem?.title}
        formKey={logItem?.mediaItemId}
        entries={entries}
        tz={tz}
        initial={logItem ? { mediaItemId: logItem.mediaItemId, mediaType: logItem.type } : undefined}
        onDone={() => setLogItem(null)}
      />
    </>
  );
}
