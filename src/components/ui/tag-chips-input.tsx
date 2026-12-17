"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { isComposing } from "@/lib/ime";
import { cleanTags } from "@/lib/nsfw";

/** Type a tag, press Enter or comma; backspace on an empty box removes the last one. */
export function TagChipsInput({
  id,
  tags,
  onChange,
  max,
  placeholder,
  suggestions,
  lowercase = false,
}: {
  id: string;
  tags: string[];
  onChange: (tags: string[]) => void;
  max: number;
  placeholder?: string;
  suggestions?: readonly string[];
  lowercase?: boolean;
}) {
  const [draft, setDraft] = useState("");

  function commit(raw: string) {
    const parts = raw.split(",").map((t) => (lowercase ? t.toLowerCase() : t));
    onChange(cleanTags([...tags, ...parts], max));
    setDraft("");
  }

  return (
    <div className="flex min-h-8 flex-wrap items-center gap-1.5 rounded-sm border border-input bg-transparent px-2 py-1.5 focus-within:border-ring">
      {tags.map((t) => (
        <span key={t} className="inline-flex items-center gap-1 rounded-sm bg-secondary px-2 py-0.5 text-xs text-secondary-foreground">
          {t}
          <button type="button" onClick={() => onChange(tags.filter((x) => x !== t))} aria-label={`Remove ${t}`} className="rounded-sm hover:text-destructive">
            <X className="size-3" />
          </button>
        </span>
      ))}
      <input
        id={id}
        value={draft}
        list={suggestions ? `${id}-list` : undefined}
        onChange={(e) => (e.target.value.includes(",") ? commit(e.target.value) : setDraft(e.target.value))}
        onKeyDown={(e) => {
          if (isComposing(e)) return;
          if (e.key === "Enter") {
            e.preventDefault();
            if (draft.trim()) commit(draft);
          } else if (e.key === "Backspace" && !draft && tags.length) onChange(tags.slice(0, -1));
        }}
        onBlur={() => draft.trim() && commit(draft)}
        disabled={tags.length >= max}
        placeholder={tags.length ? undefined : placeholder}
        className="min-w-24 flex-1 bg-transparent text-sm outline-none disabled:cursor-not-allowed"
      />
      {suggestions && (
        <datalist id={`${id}-list`}>
          {suggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )}
    </div>
  );
}
