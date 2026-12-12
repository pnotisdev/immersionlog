"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Users } from "lucide-react";
import { toast } from "sonner";
import { joinClub } from "@/actions/clubs";
import { Button } from "@/components/ui/button";

export function JoinInviteButton({
  clubId,
  joinCode,
  signedIn,
  isMember,
}: {
  clubId: string;
  joinCode: string;
  signedIn: boolean;
  isMember: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  if (isMember) {
    return (
      <Button render={<Link href={`/clubs/${clubId}`} />} nativeButton={false} size="lg">
        Open club
      </Button>
    );
  }

  if (!signedIn) {
    return (
      <Button render={<Link href={`/signup?next=${encodeURIComponent(`/clubs/join/${joinCode}`)}`} />} nativeButton={false} size="lg">
        <Users /> Join club free
      </Button>
    );
  }

  function join() {
    startTransition(async () => {
      const res = await joinClub({ joinCode });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Joined club");
      router.push(`/clubs/${res.data.id}`);
      router.refresh();
    });
  }

  return (
    <Button type="button" size="lg" onClick={join} disabled={pending}>
      <Users /> {pending ? "Joining…" : "Join club"}
    </Button>
  );
}
