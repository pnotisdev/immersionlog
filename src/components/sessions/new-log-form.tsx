"use client";

import { useRouter } from "next/navigation";
import { EntryBar } from "@/components/tracker/entry-bar";
import type { TrackerData } from "@/components/tracker/types";

/** Thin client wrapper so the /log/new page can stay a server component. */
export function NewLogForm({ data, timerRunning }: { data: TrackerData; timerRunning: boolean }) {
  const router = useRouter();
  return (
    <EntryBar
      data={data}
      timer={null}
      variant="stacked"
      manualOnly={timerRunning}
      autoFocus
      onDone={() => router.push("/dashboard")}
    />
  );
}
