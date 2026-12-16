"use client";

import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useSyncExternalStore, useTransition, type ChangeEvent, type FormEvent } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { removeAvatar, updateContentPreferences, updateProfileLinks, uploadAvatar } from "@/actions/account";
import { clearDismissedTitles } from "@/actions/discover";
import { useT } from "@/lib/i18n/client";
import { rich } from "@/lib/i18n/rich";
import { authClient } from "@/lib/auth-client";
import { MAX_AVATAR_UPLOAD_BYTES } from "@/lib/avatar";
import { isValidTimeZone } from "@/lib/dates";
import { MAX_MUTED_TAGS, NSFW_MODE_META, NSFW_MODES, type NsfwMode } from "@/lib/nsfw";
import { BIO_MAX_LENGTH, MAX_PROFILE_LINKS, PROFILE_LINK_PLATFORMS } from "@/lib/profile-links";
import { USERNAME_MAX, USERNAME_MIN, USERNAME_RE } from "@/lib/username";
import type { ProfileLink } from "@/db/schema";
import { Avatar } from "@/components/ranking/avatar";
import { Button } from "@/components/ui/button";
import { TagChipsInput } from "@/components/ui/tag-chips-input";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function timezoneList(): string[] {
  try {
    // Modern browsers expose the IANA list.
    return (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
  } catch {
    return [];
  }
}

/** Sanitizes as-you-type: lowercases and drops anything outside [a-z0-9_] so the field
 * never shows a character the server would reject anyway. */
function cleanUsernameInput(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, USERNAME_MAX);
}

export interface SettingsUser {
  name: string;
  email: string;
  image: string | null;
  timezone: string;
  publicProfile: boolean;
  username: string;
  emailNotifications: boolean;
  streakGraceEnabled: boolean;
  nsfwMode: NsfwMode;
  mutedTags: string[];
  dismissedCount?: number;
  bio: string;
  profileLinks: ProfileLink[];
}

/** Avatar upload/remove: separate from the rest of the form — it saves itself on
 * selection rather than waiting for the main Save button, same as most apps handle it. */
function AvatarField({ name, image }: { name: string; image: string | null }) {
  const t = useT();
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const objectUrl = useRef<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function pickFile() {
    fileInput.current?.click();
  }

  function onFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow re-selecting the same file later
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast.error(t("That file isn't an image"));
      return;
    }
    if (file.size > MAX_AVATAR_UPLOAD_BYTES) {
      toast.error(t("Images must be under {x}MB", { x: Math.round(MAX_AVATAR_UPLOAD_BYTES / (1024 * 1024)) }));
      return;
    }

    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    objectUrl.current = URL.createObjectURL(file);
    setPreview(objectUrl.current);

    const formData = new FormData();
    formData.set("avatar", file);
    startTransition(async () => {
      const res = await uploadAvatar(formData);
      if (!res.ok) {
        toast.error(t(res.error));
        setPreview(null);
        return;
      }
      toast.success(t("Avatar updated"));
      router.refresh();
    });
  }

  function remove() {
    startTransition(async () => {
      const res = await removeAvatar();
      if (!res.ok) {
        toast.error(t(res.error));
        return;
      }
      setPreview(null);
      toast.success(t("Avatar removed"));
      router.refresh();
    });
  }

  const shown = preview ?? image;
  return (
    <div className="flex items-center gap-4">
      <Avatar name={name} image={shown} size="xl" />
      <div className="grid gap-1.5">
        <input ref={fileInput} type="file" accept="image/*" className="hidden" onChange={onFileChange} />
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={pickFile} disabled={pending}>
            {pending ? t("Uploading…") : shown ? t("Change photo") : t("Upload photo")}
          </Button>
          {shown && (
            <Button type="button" variant="ghost" size="sm" onClick={remove} disabled={pending}>
              {t("Remove")}
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          {t("JPEG, PNG, WebP or GIF, up to {x}MB. Cropped to a square.", { x: Math.round(MAX_AVATAR_UPLOAD_BYTES / (1024 * 1024)) })}
        </p>
      </div>
    </div>
  );
}

/** One row of the profile-links editor: a platform picker plus its URL. */
function LinksField({ links, onChange }: { links: ProfileLink[]; onChange: (next: ProfileLink[]) => void }) {
  const t = useT();
  function update(i: number, patch: Partial<ProfileLink>) {
    onChange(links.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  }
  function remove(i: number) {
    onChange(links.filter((_, idx) => idx !== i));
  }
  function add() {
    if (links.length >= MAX_PROFILE_LINKS) return;
    onChange([...links, { platform: PROFILE_LINK_PLATFORMS[0].id, url: "" }]);
  }

  return (
    <div className="grid gap-1.5">
      <Label>{t("Profile links")}</Label>
      <div className="grid gap-2">
        {links.map((link, i) => (
          <div key={i} className="flex items-center gap-1.5">
            <select
              value={link.platform}
              onChange={(e) => update(i, { platform: e.target.value })}
              className="h-9 shrink-0 rounded-sm border bg-transparent px-2 text-sm outline-none focus-visible:border-ring"
            >
              {PROFILE_LINK_PLATFORMS.map((p) => (
                <option key={p.id} value={p.id}>
                  {t(p.label)}
                </option>
              ))}
            </select>
            <Input
              value={link.url}
              onChange={(e) => update(i, { url: e.target.value })}
              placeholder="https://…"
              className="flex-1"
            />
            <Button type="button" variant="ghost" size="icon-xs" aria-label={t("Remove link")} onClick={() => remove(i)}>
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        ))}
      </div>
      {links.length < MAX_PROFILE_LINKS && (
        <Button type="button" variant="outline" size="sm" className="w-fit" onClick={add}>
          {t("Add link")}
        </Button>
      )}
      <p className="text-xs text-muted-foreground">{t("AniList, VNDB, MAL, Jiten.moe, Bookmeter, Discord, X, GitHub, or your own site. Up to {MAXPROFILELINKS}.", { MAXPROFILELINKS: MAX_PROFILE_LINKS })}</p>
    </div>
  );
}

export function SettingsForm({ user }: { user: SettingsUser }) {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const zones = useMemo(() => timezoneList(), []);
  const [tz, setTz] = useState(user.timezone);
  const [publicProfile, setPublicProfile] = useState(user.publicProfile);
  const [emailNotifications, setEmailNotifications] = useState(user.emailNotifications);
  const [streakGraceEnabled, setStreakGraceEnabled] = useState(user.streakGraceEnabled);
  const [nsfwMode, setNsfwMode] = useState(user.nsfwMode);
  const [mutedTags, setMutedTags] = useState(user.mutedTags);
  const [dismissedCount, setDismissedCount] = useState(user.dismissedCount ?? 0);
  const [resettingDismissed, startResetDismissed] = useTransition();
  const [username, setUsername] = useState(user.username);
  const [bio, setBio] = useState(user.bio);
  const [links, setLinks] = useState<ProfileLink[]>(user.profileLinks);
  // useSyncExternalStore (not useState+useEffect) is React's sanctioned way to read a
  // browser-only value that must still render consistently during SSR: the server
  // snapshot ("") matches the client's first paint, then React itself reconciles to the
  // real origin right after hydration — no manual setState-in-effect, no mismatch.
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "",
  );

  // Same for the browser's timezone: the server only knows its own.
  const browserTz = useSyncExternalStore(
    () => () => {},
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    () => "",
  );

  const trimmedUsername = username.trim();
  const usernameChanged = trimmedUsername !== user.username;
  const usernameLooksValid = trimmedUsername.length === 0 || USERNAME_RE.test(trimmedUsername);
  const usernameTooShort = trimmedUsername.length > 0 && trimmedUsername.length < USERNAME_MIN;
  const trimmedTz = tz.trim();
  const tzValid = isValidTimeZone(trimmedTz);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get("name") ?? "").trim();

    if (trimmedUsername.length > 0 && (usernameTooShort || !usernameLooksValid)) {
      toast.error(t("Username must be {USERNAMEMIN}-{USERNAMEMAX} characters: lowercase letters, numbers and underscores.", { USERNAMEMIN: USERNAME_MIN, USERNAMEMAX: USERNAME_MAX }));
      return;
    }

    if (!tzValid) {
      toast.error(t("Please choose a valid IANA timezone from the list (e.g. Asia/Tokyo or America/New_York)."));
      return;
    }

    startTransition(async () => {
      // Three calls, one Save button: bio rides authClient.updateUser (a plain
      // additionalField), links go through their own action since a structured array
      // isn't a type that mechanism supports (see updateProfileLinks in
      // src/actions/account.ts), and so does the adult-content setting.
      const [userRes, linksRes, contentRes] = await Promise.all([
        authClient.updateUser({
          name,
          timezone: trimmedTz,
          publicProfile,
          emailNotifications,
          streakGraceEnabled,
          bio: bio.trim(),
          // Only sent when actually changed and non-empty — an empty field never clears an
          // existing username (every account should always resolve to a profile URL).
          ...(usernameChanged && trimmedUsername.length > 0 ? { username: trimmedUsername } : {}),
        }),
        updateProfileLinks(links),
        updateContentPreferences({ nsfwMode, mutedTags }),
      ]);
      if (userRes.error) {
        // The username plugin's own errors ("Username is already taken. Please try
        // another.", too short/long, invalid format) already read as friendly toasts.
        toast.error(t(userRes.error.message ?? "Could not save"));
        return;
      }
      if (!linksRes.ok) {
        toast.error(t(linksRes.error));
        return;
      }
      if (!contentRes.ok) {
        toast.error(t(contentRes.error));
        return;
      }
      setLinks(linksRes.data.links);
      setMutedTags(contentRes.data.mutedTags);
      toast.success(t("Settings saved"));
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} className="grid max-w-md gap-4">
      <AvatarField name={user.name} image={user.image} />
      <div className="grid gap-1.5">
        <Label htmlFor="s-email">{t("Email")}</Label>
        <Input id="s-email" value={user.email} disabled />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="s-name">{t("Name")}</Label>
        <Input id="s-name" name="name" defaultValue={user.name} required maxLength={80} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="s-username">{t("Username")}</Label>
        <div className="flex items-center gap-1.5">
          <span className="text-sm text-muted-foreground">{origin}/u/</span>
          <Input
            id="s-username"
            value={username}
            onChange={(e) => setUsername(cleanUsernameInput(e.target.value))}
            placeholder={t("your_handle")}
            minLength={USERNAME_MIN}
            maxLength={USERNAME_MAX}
            aria-invalid={usernameTooShort || !usernameLooksValid}
            className="flex-1"
          />
        </div>
        <p className="text-xs text-muted-foreground">
          {t("{USERNAMEMIN}-{USERNAMEMAX} characters: lowercase letters, numbers and underscores. This is your public profile URL, share it anywhere.", { USERNAMEMIN: USERNAME_MIN, USERNAMEMAX: USERNAME_MAX })}
        </p>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="s-tz">{t("Timezone")}</Label>
        <Input id="s-tz" list="tz-list" value={tz} onChange={(e) => setTz(e.target.value)} aria-invalid={!tzValid} required />
        <datalist id="tz-list">
          {zones.map((z) => (
            <option key={z} value={z} />
          ))}
        </datalist>
        {!tzValid && (
          <p className="text-xs text-destructive">
            {t("Enter a valid IANA timezone (e.g. Asia/Tokyo or America/New_York).")}
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          {t("Sessions are grouped into days using this zone.")}
          {browserTz && browserTz !== tz && (
            <>
              {rich(t("Your browser says <btn>{browserTz}</btn>.", { browserTz }), {
                btn: (c) => <button type="button" className="underline underline-offset-4" onClick={() => setTz(browserTz)}>{c}</button>,
              })}
            </>
          )}
        </p>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="s-bio">{t("Bio")}</Label>
        <textarea
          id="s-bio"
          value={bio}
          onChange={(e) => setBio(e.target.value.slice(0, BIO_MAX_LENGTH))}
          maxLength={BIO_MAX_LENGTH}
          rows={3}
          placeholder={t("A line or two about what you're learning and why.")}
          className="min-h-16 resize-y rounded-sm border bg-transparent px-3 py-2 text-sm outline-none focus-visible:border-ring"
        />
        <p className="text-xs text-muted-foreground">
          {t("{n}/{BIOMAXLENGTH} — shown on your profile page.", { n: bio.length, BIOMAXLENGTH: BIO_MAX_LENGTH })}
        </p>
      </div>
      <LinksField links={links} onChange={setLinks} />
      <label className="flex items-start gap-3 rounded-lg border p-3">
        <input type="checkbox" className="mt-1 size-4 accent-[var(--viz-series)]" checked={publicProfile} onChange={(e) => setPublicProfile(e.target.checked)} />
        <span className="grid gap-0.5 text-sm">
          <span className="font-medium">{t("Public profile")}</span>
          <span className="text-xs text-muted-foreground">{t("Appear on rankings and let others open your profile page. Your email is never shown. Turn off to be fully private.")}</span>
        </span>
      </label>
      <label className="flex items-start gap-3 rounded-lg border p-3">
        <input
          type="checkbox"
          className="mt-1 size-4 accent-[var(--viz-series)]"
          checked={emailNotifications}
          onChange={(e) => setEmailNotifications(e.target.checked)}
        />
        <span className="grid gap-0.5 text-sm">
          <span className="font-medium">{t("Email notifications")}</span>
          <span className="text-xs text-muted-foreground">{t("Get an email when someone new follows you. You can also turn this off from the link in that email.")}</span>
        </span>
      </label>
      <label className="flex items-start gap-3 rounded-lg border p-3">
        <input
          type="checkbox"
          className="mt-1 size-4 accent-[var(--viz-series)]"
          checked={streakGraceEnabled}
          onChange={(e) => setStreakGraceEnabled(e.target.checked)}
        />
        <span className="grid gap-0.5 text-sm">
          <span className="font-medium">{t("Streak grace")}</span>
          <span className="text-xs text-muted-foreground">
            {t("Allow 1 rest day per week without breaking your immersion streak (2 missed days in a row still resets it).")}
          </span>
        </span>
      </label>
      <fieldset id="adult-content" className="grid scroll-mt-24 gap-2 rounded-lg border p-3">
        <legend className="px-1 text-sm font-medium">{t("Adult content")}</legend>
        {NSFW_MODES.map((m) => (
          <label key={m} className="flex items-start gap-3">
            <input
              type="radio"
              name="nsfw-mode"
              value={m}
              checked={nsfwMode === m}
              onChange={() => setNsfwMode(m)}
              className="mt-1 size-4 shrink-0 accent-[var(--viz-series)]"
            />
            <span className="grid gap-0.5 text-sm">
              <span className="font-medium">{t(NSFW_MODE_META[m].label)}</span>
              <span className="text-xs text-muted-foreground">{t(NSFW_MODE_META[m].hint)}</span>
            </span>
          </label>
        ))}
        <p className="text-xs text-muted-foreground">{t("The public title index and share images never include 18+ titles, whatever you pick here.")}</p>
      </fieldset>
      <div className="grid gap-1.5">
        <Label htmlFor="s-muted">{t("Muted tags")}</Label>
        <TagChipsInput id="s-muted" tags={mutedTags} onChange={setMutedTags} max={MAX_MUTED_TAGS} placeholder={t("Horror, Gore…")} />
        <p className="text-xs text-muted-foreground">{t("Titles with any of these Jiten or VNDB tags stay out of Discover and search.")}</p>
      </div>
      {dismissedCount > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-lg border p-3 text-xs">
          <span className="text-muted-foreground">
            {t("You've hidden {n} recommendation on Discover.|You've hidden {n} recommendations on Discover.", { n: dismissedCount })}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={resettingDismissed}
            onClick={() => {
              startResetDismissed(async () => {
                const res = await clearDismissedTitles();
                if (!res.ok) {
                  toast.error(t(res.error));
                  return;
                }
                setDismissedCount(0);
                toast.success(t("Hidden recommendations reset"));
                router.refresh();
              });
            }}
          >
            {resettingDismissed ? t("Resetting…") : t("Reset")}
          </Button>
        </div>
      )}
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? t("Saving…") : t("Save")}
        </Button>
      </div>
    </form>
  );
}
