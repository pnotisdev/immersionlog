import type { EntryStatus } from "@/db/schema";
import { MEDIA_TYPE_META, STATUS_LABELS, unitLabel } from "@/lib/media";

/**
 * Plain Markdown of a library or a list, for people who keep notes in Obsidian, Notion or a
 * text file too. Titles and notes are other people's text in a list: anything Markdown would
 * read as a link, heading or emphasis is escaped, so the file says what the site says.
 */

/** Escapes what would turn into links, emphasis, code or HTML; leaves Japanese untouched. */
export function mdText(s: string): string {
  return s.replace(/([\\`*_[\]<>|#])/g, "\\$1").replace(/\s+/g, " ").trim();
}

/** A note as a quote under its line, one "> " per line so paragraphs survive. */
function mdNote(note: string, indent: string): string {
  return note
    .trim()
    .split(/\r?\n/)
    .map((l) => `${indent}> ${mdText(l)}`.trimEnd())
    .join("\n");
}

type Unit = Parameters<typeof unitLabel>[0];

function progressText(progress: number | null, unit: string | null, total: number | null, totalUnit: string | null): string | null {
  if (!unit || !progress) return null;
  const t = total && totalUnit === unit ? total : null;
  return t ? `${progress}/${t} ${unitLabel(unit as Unit, t)}` : `${progress} ${unitLabel(unit as Unit, progress)}`;
}

export interface LibraryMdEntry {
  title: string;
  url: string;
  type: keyof typeof MEDIA_TYPE_META;
  status: EntryStatus;
  progress: number | null;
  progressUnit: string | null;
  totalAmount: number | null;
  totalUnit: string | null;
  rating: number | null;
  startedAt: string | null;
  finishedAt: string | null;
  notes: string | null;
}

const STATUS_ORDER: EntryStatus[] = ["active", "paused", "planning", "finished", "dropped"];

export function libraryMarkdown(entries: LibraryMdEntry[], { name, date }: { name: string; date: string }): string {
  const out = [`# ${mdText(name)}'s library`, "", `Exported from immersionlog on ${date}. ${entries.length} title${entries.length === 1 ? "" : "s"}.`];
  for (const status of STATUS_ORDER) {
    const group = entries.filter((e) => e.status === status).sort((a, b) => a.title.localeCompare(b.title));
    if (!group.length) continue;
    out.push("", `## ${STATUS_LABELS[status]} (${group.length})`, "");
    for (const e of group) {
      const bits = [
        MEDIA_TYPE_META[e.type].label,
        progressText(e.progress, e.progressUnit, e.totalAmount, e.totalUnit),
        e.rating != null ? `${e.rating}/10` : null,
        e.finishedAt ? `finished ${e.finishedAt}` : e.startedAt ? `started ${e.startedAt}` : null,
      ].filter(Boolean);
      out.push(`- [${mdText(e.title)}](${e.url}) · ${bits.join(" · ")}`);
      if (e.notes?.trim()) out.push(mdNote(e.notes, "  "));
    }
  }
  return `${out.join("\n")}\n`;
}

export interface ListMdItem {
  title: string;
  titleNative: string | null;
  url: string;
  type: keyof typeof MEDIA_TYPE_META;
  year: number | null;
  note: string | null;
  /** Starts a section under this heading. */
  section?: string | null;
  status?: EntryStatus | null;
}

export function listMarkdown(
  list: { title: string; description: string | null; url: string; owner: string; ranked: boolean },
  items: ListMdItem[],
  heading = "#",
): string {
  const out = [`${heading} [${mdText(list.title)}](${list.url})`, "", `A list by ${mdText(list.owner)} on immersionlog · ${items.length} title${items.length === 1 ? "" : "s"}`];
  if (list.description?.trim()) out.push("", mdNote(list.description, ""));
  out.push("");
  items.forEach((i, k) => {
    if (i.section?.trim()) {
      if (out[out.length - 1] !== "") out.push("");
      out.push(`${heading}# ${mdText(i.section.trim())}`, "");
    }
    const native = i.titleNative && i.titleNative !== i.title ? ` (${mdText(i.titleNative)})` : "";
    const bits = [MEDIA_TYPE_META[i.type].label, i.year, i.status ? `you: ${STATUS_LABELS[i.status]}` : null].filter(Boolean);
    out.push(`${list.ranked ? `${k + 1}.` : "-"} [${mdText(i.title)}](${i.url})${native} · ${bits.join(" · ")}`);
    if (i.note?.trim()) out.push(mdNote(i.note, list.ranked ? "   " : "  "));
  });
  return `${out.join("\n")}\n`;
}
