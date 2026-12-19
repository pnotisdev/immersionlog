"use client";
import { useState } from "react";
import { toast } from "sonner";
import { getEpisodes, logEpisode } from "@/actions/episodes";
import { useT } from "@/lib/i18n/client";
import { formatClock } from "@/lib/format";
import { Button } from "@/components/ui/button";

export function EpisodeLog({ id, source }: { id: string; source: string }) {
  const t = useT();
  const [season, setSeason] = useState(1);
  const [rows, setRows] = useState<Awaited<ReturnType<typeof getEpisodes>>>([]);
  const [index, select] = useState(0);
  const [busy, setBusy] = useState(false);
  const row = rows[index];
  async function submit() {
    setBusy(true);
    try {
      if (!row) {
        const list = await getEpisodes(id, season);
        setRows(list);
        select(0);
        if (!list.length) toast.info(t("No episode runtimes available."));
      } else {
        const result = await logEpisode(id, season, row.title, row.seconds);
        if (!result.ok) return toast.error(t(result.error));
        toast.success(row.hasTranscript && !result.transcript ? t("Session saved. Transcript unavailable.") : t("Session saved"));
        setRows([]);
      }
    } catch {
      toast.error(t("Could not load episode data."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="grid gap-3 rounded-xl border p-4">
      <h3 className="font-medium">
        {t("Log a full episode")} · {source}
      </h3>
      <div className="flex flex-wrap items-center gap-2">
        {source === "TMDB" && (
          <label>
            {t("Season")}{" "}
            <input
              disabled={busy}
              type="number"
              min={0}
              max={999}
              className="w-16 rounded border bg-background p-1"
              value={season}
              onChange={(e) => {
                setSeason(Number(e.target.value));
                setRows([]);
              }}
            />
          </label>
        )}
        {row && (
          <select
            aria-label={t("Episode")}
            disabled={busy}
            className="min-w-0 max-w-full flex-1 rounded border bg-background p-2 text-sm"
            value={index}
            onChange={(e) => select(Number(e.target.value))}
          >
            {rows.map((r, i) => (
              <option value={i} key={i}>
                {formatClock(r.seconds)} · {r.title}
              </option>
            ))}
          </select>
        )}
        <Button disabled={busy} onClick={submit}>
          {row ? t("Log {time}", { time: formatClock(row.seconds) }) : t("Find episode runtimes")}
        </Button>
      </div>
      {row && (
        <p className="text-xs text-muted-foreground">
          {t("Logs one episode ending now with its title in session notes.")}{" "}
          {row.hasTranscript && t("Includes Japanese transcript analysis if available.")}
        </p>
      )}
    </div>
  );
}
