"use client";

import { useTransition } from "react";
import { Send } from "lucide-react";
import { toast } from "sonner";
import { postClubToDiscord } from "@/actions/clubs";
import { Button } from "@/components/ui/button";

export function DiscordPostButton({ clubId }: { clubId: string }) {
  const [pending, startTransition] = useTransition();

  function post() {
    startTransition(async () => {
      const res = await postClubToDiscord(clubId);
      if (!res.ok) toast.error(res.error);
      else toast.success("Posted standings to Discord");
    });
  }

  return (
    <Button type="button" variant="outline" size="sm" onClick={post} disabled={pending}>
      <Send className="size-3.5" /> {pending ? "Posting…" : "Post to Discord"}
    </Button>
  );
}
