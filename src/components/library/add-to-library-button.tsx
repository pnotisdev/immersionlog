"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { addExistingToLibrary } from "@/actions/library";
import { useT } from "@/lib/i18n/client";
import { Button } from "@/components/ui/button";

/** For a media item that exists (someone else added it) but isn't in this user's library yet. */
export function AddToLibraryButton({ mediaItemId }: { mediaItemId: string }) {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const res = await addExistingToLibrary(mediaItemId);
          if (!res.ok) toast.error(t(res.error));
          else {
            toast.success(t("Added to your library"));
            router.refresh();
          }
        })
      }
    >
      {pending ? t("Adding…") : t("Add to my library")}
    </Button>
  );
}
