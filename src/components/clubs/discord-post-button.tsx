"use client";

import { useTransition } from "react";
import { Send } from "lucide-react";
import { toast } from "sonner";
import { postClubToDiscord } from "@/actions/clubs";
import { useT } from "@/lib/i18n/client";
import { Button } from "@/components/ui/button";

export function DiscordPostButton({ clubId }: { clubId: string }) {
  const t = useT();
  const [pending, startTransition] = useTransition();

  function post() {
    startTransition(async () => {
      const res = await postClubToDiscord(clubId);
      if (!res.ok) toast.error(t(res.error));
      else toast.success(t("Posted standings to Discord"));
    });
  }

  return (
    <Button type="button" variant="outline" size="sm" onClick={post} disabled={pending}>
      <Send className="size-3.5" /> {pending ? t("Posting…") : t("Post to Discord")}
    </Button>
  );
}
