"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Check, ImageIcon, Plus, Search, SlidersHorizontal, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { updateProfileCustomization } from "@/actions/account";
import type { MediaType, ProfileLink } from "@/db/schema";
import { MEDIA_TYPE_META } from "@/lib/media";
import {
  BANNER_POSITIONS,
  DEFAULT_PROFILE_SECTIONS,
  FOCUS_TAG_OPTIONS,
  JLPT_LEVELS,
  JLPT_TARGETS,
  MAX_FAVORITES,
  MAX_FOCUS_TAGS,
  PROFILE_ACCENTS,
  profileThemeAttr,
  TAGLINE_MAX_LENGTH,
  type BannerPosition,
  type FavoritesLayout,
  type JlptLevel,
  type JlptTarget,
  type ProfileAccentId,
  type ProfileConfig,
  type ProfileSectionsConfig,
} from "@/lib/profile-config";
import { BIO_MAX_LENGTH, MAX_PROFILE_LINKS, PROFILE_LINK_PLATFORMS } from "@/lib/profile-links";
import { cn } from "@/lib/utils";
import { Thumb } from "@/components/media/poster";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export interface CustomizerLibraryOption {
  mediaItemId: string;
  title: string;
  type: MediaType;
  coverUrl: string | null;
}

export interface CustomizerPostOption {
  id: string;
  title: string;
}

const SECTION_LABELS: { key: keyof ProfileSectionsConfig; label: string; hint: string }[] = [
  { key: "heatmap", label: "Activity heatmap", hint: "Your daily immersion grid" },
  { key: "favorites", label: "Favorite titles", hint: "Your curated showcase shelf or 3×3 grid" },
  { key: "currentlyImmersing", label: "Currently immersing in", hint: "Titles marked In progress" },
  { key: "studyStats", label: "Japanese study & level", hint: "Jōyō kanji studied and grammar SRS counts" },
  { key: "difficultyProfile", label: "Comfort difficulty", hint: "Median Jiten difficulty of finished titles" },
  { key: "topTitles", label: "Most time spent on", hint: "Top titles by hours logged" },
  { key: "recentSessions", label: "Recent sessions", hint: "Latest logged activity feed" },
  { key: "mediaSplit", label: "Reading / listening & media types", hint: "All-time breakdown" },
  { key: "finished", label: "Finished titles", hint: "Recently completed works" },
  { key: "highlights", label: "Highlights", hint: "Milestones you've saved" },
  { key: "seasonalBingo", label: "Seasonal Immersion Bingo", hint: "Auto-tracked 3×3 challenge board" },
];

export function ProfileCustomizer({
  initialBio,
  initialLinks,
  initialConfig,
  libraryOptions,
  postOptions,
}: {
  initialBio: string;
  initialLinks: ProfileLink[];
  initialConfig: ProfileConfig;
  libraryOptions: CustomizerLibraryOption[];
  postOptions: CustomizerPostOption[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  const [bio, setBio] = useState(initialBio);
  const [links, setLinks] = useState<ProfileLink[]>(initialLinks);
  const [tagline, setTagline] = useState(initialConfig.tagline ?? "");
  const [jlptLevel, setJlptLevel] = useState<string>(initialConfig.jlptLevel ?? "");
  const [jlptTarget, setJlptTarget] = useState<string>(initialConfig.jlptTarget ?? "");
  const [learningSince, setLearningSince] = useState(initialConfig.learningSince ? String(initialConfig.learningSince) : "");
  const [focusTags, setFocusTags] = useState<string[]>(initialConfig.focusTags ?? []);
  const [accent, setAccent] = useState<ProfileAccentId>(initialConfig.accent ?? "auto");
  const [bannerPosition, setBannerPosition] = useState<BannerPosition>(initialConfig.bannerPosition ?? "center");
  const [favorites, setFavorites] = useState<string[]>(initialConfig.favorites ?? []);
  const [favoritesLayout, setFavoritesLayout] = useState<FavoritesLayout>(initialConfig.favoritesLayout ?? "row");
  const [pinnedPostId, setPinnedPostId] = useState<string>(initialConfig.pinnedPostId ?? "");
  const [sections, setSections] = useState<ProfileSectionsConfig>({
    ...DEFAULT_PROFILE_SECTIONS,
    ...(initialConfig.sections ?? {}),
  });
  const [favQuery, setFavQuery] = useState("");

  const libMap = useMemo(() => new Map(libraryOptions.map((o) => [o.mediaItemId, o])), [libraryOptions]);

  const filteredLibrary = useMemo(() => {
    const q = favQuery.trim().toLowerCase();
    const favSet = new Set(favorites);
    return libraryOptions
      .filter((o) => !favSet.has(o.mediaItemId) && (!q || o.title.toLowerCase().includes(q)))
      .slice(0, 24);
  }, [libraryOptions, favorites, favQuery]);

  function toggleFocusTag(tag: string) {
    setFocusTags((prev) => {
      if (prev.includes(tag)) return prev.filter((t) => t !== tag);
      if (prev.length >= MAX_FOCUS_TAGS) {
        toast.error(`Pick up to ${MAX_FOCUS_TAGS} focus tags`);
        return prev;
      }
      return [...prev, tag];
    });
  }

  function addFavorite(id: string) {
    setFavorites((prev) => {
      if (prev.includes(id) || prev.length >= MAX_FAVORITES) return prev;
      return [...prev, id];
    });
  }

  function moveFavorite(idx: number, dir: -1 | 1) {
    setFavorites((prev) => {
      const next = [...prev];
      const swap = idx + dir;
      if (swap < 0 || swap >= next.length) return prev;
      [next[idx], next[swap]] = [next[swap], next[idx]];
      return next;
    });
  }

  function save() {
    const yr = learningSince.trim();
    const parsedYear = /^\d{4}$/.test(yr) ? Number(yr) : null;
    const config: ProfileConfig = {
      accent,
      tagline: tagline.trim() || null,
      jlptLevel: (jlptLevel || null) as JlptLevel | null,
      jlptTarget: (jlptTarget || null) as JlptTarget | null,
      learningSince: parsedYear,
      focusTags,
      favorites,
      favoritesLayout,
      bannerPosition,
      pinnedPostId: pinnedPostId || null,
      sections,
    };

    startTransition(async () => {
      const res = await updateProfileCustomization({
        bio,
        profileLinks: links,
        profileConfig: config,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setLinks(res.data.links);
      toast.success("Profile updated");
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        <SlidersHorizontal className="size-4" /> Customize profile
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-profile-theme={profileThemeAttr(accent)} className="max-h-[88vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Customize profile</DialogTitle>
            <DialogDescription>Shape your public learner page, colors, favorites and visible sections.</DialogDescription>
          </DialogHeader>

          <Tabs defaultValue="identity">
            <TabsList className="grid w-full grid-cols-4">
              <TabsTrigger value="identity">Identity</TabsTrigger>
              <TabsTrigger value="appearance">Appearance</TabsTrigger>
              <TabsTrigger value="favorites">Favorites</TabsTrigger>
              <TabsTrigger value="sections">Sections</TabsTrigger>
            </TabsList>

            <TabsContent value="identity" className="grid gap-4 pt-4">
              <div className="grid gap-1.5">
                <Label htmlFor="pc-tagline">Tagline</Label>
                <Input
                  id="pc-tagline"
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value.slice(0, TAGLINE_MAX_LENGTH))}
                  placeholder="e.g. Reading mystery VNs & slice-of-life manga"
                  maxLength={TAGLINE_MAX_LENGTH}
                />
                <p className="text-xs text-muted-foreground">Shown right under your @username ({tagline.length}/{TAGLINE_MAX_LENGTH}).</p>
              </div>

              <div className="grid gap-1.5">
                <Label htmlFor="pc-bio">Bio</Label>
                <textarea
                  id="pc-bio"
                  value={bio}
                  onChange={(e) => setBio(e.target.value.slice(0, BIO_MAX_LENGTH))}
                  maxLength={BIO_MAX_LENGTH}
                  rows={3}
                  placeholder="What you're reading, watching, or aiming for in Japanese."
                  className="min-h-20 resize-y rounded-sm border bg-transparent px-3 py-2 text-sm outline-none focus-visible:border-ring"
                />
                <p className="text-xs text-muted-foreground">
                  {bio.length}/{BIO_MAX_LENGTH}
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="pc-jlpt">Current level</Label>
                  <select
                    id="pc-jlpt"
                    value={jlptLevel}
                    onChange={(e) => setJlptLevel(e.target.value)}
                    className="h-9 rounded-sm border bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring"
                  >
                    <option value="">Not shown</option>
                    {JLPT_LEVELS.map((l) => (
                      <option key={l} value={l}>
                        {l === "Native" ? "Native / Fluent" : `JLPT ${l}`}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid gap-1.5">
                  <Label htmlFor="pc-target">Target goal</Label>
                  <select
                    id="pc-target"
                    value={jlptTarget}
                    onChange={(e) => setJlptTarget(e.target.value)}
                    className="h-9 rounded-sm border bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring"
                  >
                    <option value="">Not shown</option>
                    {JLPT_TARGETS.map((l) => (
                      <option key={l} value={l}>
                        JLPT {l}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid gap-1.5">
                  <Label htmlFor="pc-since">Learning since (year)</Label>
                  <Input
                    id="pc-since"
                    type="number"
                    min={1970}
                    max={new Date().getUTCFullYear() + 1}
                    placeholder="e.g. 2023"
                    value={learningSince}
                    onChange={(e) => setLearningSince(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid gap-2">
                <Label>Immersion focus (up to {MAX_FOCUS_TAGS})</Label>
                <div className="flex flex-wrap gap-1.5">
                  {FOCUS_TAG_OPTIONS.map((tag) => {
                    const active = focusTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleFocusTag(tag)}
                        className={cn(
                          "rounded-full border px-2.5 py-1 text-xs transition-colors",
                          active
                            ? "border-primary bg-accent text-accent-foreground font-medium"
                            : "border-border text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                        )}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-2">
                <Label>Profile links (up to {MAX_PROFILE_LINKS})</Label>
                <div className="grid gap-2">
                  {links.map((link, i) => (
                    <div key={i} className="flex items-center gap-1.5">
                      <select
                        value={link.platform}
                        onChange={(e) => setLinks((prev) => prev.map((l, idx) => (idx === i ? { ...l, platform: e.target.value } : l)))}
                        className="h-9 shrink-0 rounded-sm border bg-transparent px-2 text-sm outline-none focus-visible:border-ring"
                      >
                        {PROFILE_LINK_PLATFORMS.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                      <Input
                        value={link.url}
                        onChange={(e) => setLinks((prev) => prev.map((l, idx) => (idx === i ? { ...l, url: e.target.value } : l)))}
                        placeholder="https://…"
                        className="flex-1"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label="Remove link"
                        onClick={() => setLinks((prev) => prev.filter((_, idx) => idx !== i))}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
                {links.length < MAX_PROFILE_LINKS && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-fit"
                    onClick={() => setLinks((prev) => [...prev, { platform: PROFILE_LINK_PLATFORMS[0].id, url: "" }])}
                  >
                    <Plus className="size-3.5" /> Add link
                  </Button>
                )}
              </div>
            </TabsContent>

            <TabsContent value="appearance" className="grid gap-5 pt-4">
              <div className="grid gap-2">
                <Label>Profile theme color (和色)</Label>
                <p className="text-xs text-muted-foreground">Themes your profile accents, activity heatmap, bingo board, and banner wash.</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {PROFILE_ACCENTS.map((preset) => {
                    const selected = accent === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setAccent(preset.id)}
                        className={cn(
                          "flex items-center gap-2.5 rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                          selected ? "border-primary bg-accent/60 font-medium" : "border-border hover:border-line-strong",
                        )}
                      >
                        <span
                          className={cn(
                            "flex size-5 shrink-0 items-center justify-center rounded-full border border-border/80",
                            preset.id === "auto" && "bg-gradient-to-br from-primary/70 via-amber-400/60 to-rose-400/60",
                            preset.id === "none" && "bg-surface-2",
                          )}
                          style={preset.tint ? { backgroundColor: preset.tint } : undefined}
                        >
                          {selected && <Check className="size-3 text-white drop-shadow" />}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-foreground">{preset.label}</span>
                          <span className="block text-[11px] text-dim" lang="ja">
                            {preset.jp}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-2">
                <Label>Banner crop focus (for wide banners)</Label>
                <div className="flex gap-2">
                  {BANNER_POSITIONS.map((pos) => (
                    <button
                      key={pos}
                      type="button"
                      aria-pressed={bannerPosition === pos}
                      onClick={() => setBannerPosition(pos)}
                      className={cn(
                        "rounded-md border px-3 py-1.5 text-xs capitalize transition-colors",
                        bannerPosition === pos ? "border-primary bg-accent text-accent-foreground font-medium" : "border-border text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {pos}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface-2/40 p-3 text-xs">
                <span className="text-muted-foreground">Want to upload custom banner art or pick from your library?</span>
                <Button render={<Link href="/settings#banner" />} nativeButton={false} variant="outline" size="sm">
                  <ImageIcon className="size-3.5" /> Banner settings
                </Button>
              </div>
            </TabsContent>

            <TabsContent value="favorites" className="grid gap-4 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <Label>Showcase layout</Label>
                  <p className="text-xs text-muted-foreground">Pick up to {MAX_FAVORITES} favorite titles from your library.</p>
                </div>
                <div className="flex rounded-md bg-muted p-0.5 text-xs">
                  {(
                    [
                      ["row", "Shelf"],
                      ["grid3x3", "3×3 Grid"],
                    ] as const
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setFavoritesLayout(val)}
                      className={cn(
                        "h-7 rounded-[5px] px-2.5 font-medium transition-colors",
                        favoritesLayout === val ? "bg-surface text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              {favorites.length > 0 && (
                <ul className="grid gap-1.5">
                  {favorites.map((id, i) => {
                    const item = libMap.get(id);
                    if (!item) return null;
                    return (
                      <li key={id} className="flex items-center gap-2.5 rounded-md border border-border bg-surface p-1.5">
                        <span className="w-5 text-center text-xs text-dim tabular-nums">{i + 1}</span>
                        <Thumb src={item.coverUrl} title={item.title} size="sm" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium">{item.title}</p>
                          <p className="text-[11px] text-dim">{MEDIA_TYPE_META[item.type].label}</p>
                        </div>
                        <Button type="button" size="icon-xs" variant="ghost" disabled={i === 0} onClick={() => moveFavorite(i, -1)} aria-label="Move up">
                          <ArrowUp className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          disabled={i === favorites.length - 1}
                          onClick={() => moveFavorite(i, 1)}
                          aria-label="Move down"
                        >
                          <ArrowDown className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          onClick={() => setFavorites((prev) => prev.filter((x) => x !== id))}
                          aria-label="Remove favorite"
                        >
                          <X className="size-3.5" />
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              )}

              {favorites.length < MAX_FAVORITES && (
                <div className="grid gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={favQuery}
                      onChange={(e) => setFavQuery(e.target.value)}
                      placeholder="Filter your library to add favorites…"
                      className="pl-8"
                    />
                  </div>
                  <ul className="grid max-h-48 gap-1 overflow-y-auto pr-1 sm:grid-cols-2">
                    {filteredLibrary.map((o) => (
                      <li key={o.mediaItemId}>
                        <button
                          type="button"
                          onClick={() => addFavorite(o.mediaItemId)}
                          className="flex w-full items-center gap-2.5 rounded-md border border-border/70 p-1.5 text-left transition-colors hover:border-line-strong hover:bg-muted/40"
                        >
                          <Thumb src={o.coverUrl} title={o.title} size="sm" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-medium">{o.title}</p>
                            <p className="text-[11px] text-dim">{MEDIA_TYPE_META[o.type].label}</p>
                          </div>
                          <Plus className="size-3.5 shrink-0 text-muted-foreground" />
                        </button>
                      </li>
                    ))}
                    {filteredLibrary.length === 0 && (
                      <li className="col-span-full py-3 text-center text-xs text-muted-foreground">No matching titles in your library.</li>
                    )}
                  </ul>
                </div>
              )}
            </TabsContent>

            <TabsContent value="sections" className="grid gap-4 pt-4">
              {postOptions.length > 0 && (
                <div className="grid gap-1.5">
                  <Label htmlFor="pc-pin">Pinned post</Label>
                  <select
                    id="pc-pin"
                    value={pinnedPostId}
                    onChange={(e) => setPinnedPostId(e.target.value)}
                    className="h-9 rounded-sm border bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring"
                  >
                    <option value="">None (newest first)</option>
                    {postOptions.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid gap-2 sm:grid-cols-2">
                {SECTION_LABELS.map((s) => (
                  <label key={s.key} className="flex items-start gap-2.5 rounded-lg border border-border p-2.5 text-xs">
                    <input
                      type="checkbox"
                      checked={sections[s.key]}
                      onChange={(e) => setSections((prev) => ({ ...prev, [s.key]: e.target.checked }))}
                      className="mt-0.5 size-4 accent-[var(--viz-series)]"
                    />
                    <span className="grid gap-0.5">
                      <span className="font-medium text-foreground">{s.label}</span>
                      <span className="text-[11px] text-muted-foreground">{s.hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            </TabsContent>
          </Tabs>

          <div className="mt-2 flex justify-end gap-2 border-t border-border pt-3">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="button" onClick={save} disabled={pending}>
              {pending ? "Saving…" : "Save changes"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
