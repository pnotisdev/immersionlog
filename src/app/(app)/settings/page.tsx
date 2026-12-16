import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { account as accountTable, user as userTable, userDismissedMedia } from "@/db/schema";
import { autoBanner, getBannerChoice, listBannerOptions, resolveBanner } from "@/lib/banner-queries";
import { getTopItems } from "@/lib/queries";
import { mutedTagsOf, nsfwModeOf } from "@/lib/nsfw";
import { requireUser } from "@/lib/session";
import { BannerField } from "@/components/auth/banner-field";
import { CsvExportButtons, DeleteAccountDialog, ExportDataButton } from "@/components/auth/account-actions";
import { ExtensionKeys } from "@/components/auth/extension-keys";
import { IntegrationsCard } from "@/components/auth/integrations-card";
import { SettingsForm } from "@/components/auth/settings-form";
import { ConnectedApps } from "@/components/auth/connected-apps";
import { AnkiConnectCard } from "@/components/anki/anki-connect-card";
import { BulkImportDialog } from "@/components/library/bulk-import-dialog";
import { countExtensionKeys } from "@/lib/extension-keys";
import { listGrants, mcpResource } from "@/lib/oauth";
import { PageHeader, SectionHeader } from "@/components/layout/page-header";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireUser();
  // profileLinks (and, defensively, bio) aren't part of better-auth's session shape —
  // only additionalFields are — so they're read straight from the row.
  const [row, bannerChoice, bannerOptions, top, credential, extensionKeys, grants, dismissedCount] = await Promise.all([
    db.query.user.findFirst({
      where: eq(userTable.id, user.id),
      columns: { bio: true, profileLinks: true },
    }),
    getBannerChoice(user.id),
    listBannerOptions(user.id),
    getTopItems(user.id, new Date(0), new Date(), 5),
    db.query.account.findFirst({
      where: and(eq(accountTable.userId, user.id), eq(accountTable.providerId, "credential")),
      columns: { id: true },
    }),
    countExtensionKeys(user.id),
    listGrants(user.id),
    db.$count(userDismissedMedia, eq(userDismissedMedia.userId, user.id)),
  ]);
  return (
    <div>
      <PageHeader title="Settings" />

      {/* scroll-mt: the profile's "Edit banner" button links here past the sticky nav. */}
      <section id="banner" className="mb-10 max-w-2xl scroll-mt-24">
        <SectionHeader title="Profile banner" />
        <BannerField current={resolveBanner(user.id, bannerChoice, top)} automatic={autoBanner(top)} options={bannerOptions} />
      </section>
      <SettingsForm
        user={{
          name: user.name,
          email: user.email,
          image: user.image ?? null,
          timezone: user.timezone ?? "UTC",
          publicProfile: user.publicProfile ?? true,
          username: user.username ?? "",
          emailNotifications: user.emailNotifications ?? true,
          streakGraceEnabled: user.streakGraceEnabled ?? true,
          nsfwMode: nsfwModeOf(user),
          mutedTags: mutedTagsOf(user),
          dismissedCount,
          bio: row?.bio ?? "",
          profileLinks: row?.profileLinks ?? [],
        }}
      />

      <section id="data" className="mt-10 max-w-md scroll-mt-24">
        <SectionHeader title="Your data & backups" />
        <p className="mb-3 text-sm text-muted-foreground">
          Your logs are plain, portable JSON and CSV files. Download a full backup anytime, restore it back into an account, or import history from AniList, MyAnimeList, and Toggl/CSV.
        </p>
        <div className="grid gap-2">
          <ExportDataButton />
          <BulkImportDialog label="Restore backup or import" />
          <CsvExportButtons />
        </div>
      </section>

      <section id="extension" className="mt-10 max-w-xl scroll-mt-24">
        <SectionHeader title="Browser extension (v2.2)" />
        <p className="mb-3 text-sm text-muted-foreground">
          Auto-tracks active playback and reading (with idle pause, character/page counts, and Yomitan lookups) on YouTube,
          Netflix, Crunchyroll, asbplayer, Ttsu Reader, Syosetu, Kakuyomu, MangaDex, and local Mokuro pages — plus one-click
          manual timer controls. On YouTube, only videos in Japanese are logged.
        </p>
        <p className="mb-3 text-sm">
          <a href="/downloads/immersionlog-extension.zip" download className="font-medium text-primary underline underline-offset-4">
            Download extension v2.2 (.zip)
          </a>{" "}
          <span className="text-muted-foreground">
            · Chrome/Edge/Brave: unzip, then Load unpacked in chrome://extensions with Developer mode on. Firefox: Load Temporary Add-on in
            about:debugging, or sign it once for a permanent install (see README in the zip).
          </span>
        </p>
        <ExtensionKeys connected={extensionKeys} />
      </section>

      <section id="integrations" className="mt-10 max-w-2xl scroll-mt-24">
        <SectionHeader title="Native tool integrations (mpv · Ttsu · Mokuro · Yomitan)" />
        <IntegrationsCard />
      </section>

      <section id="anki" className="mt-10 max-w-2xl scroll-mt-24">
        <SectionHeader title="AnkiConnect" />
        <p className="mb-3 text-sm text-muted-foreground">
          View your daily Anki reviews, mature card count, and study time directly from Anki Desktop, and log them to your timeline in one click.
        </p>
        <AnkiConnectCard variant="full" />
      </section>

      <section id="mcp" className="mt-10 max-w-xl scroll-mt-24">
        <SectionHeader title="MCP connector (optional)" />
        <p className="mb-3 text-sm text-muted-foreground">
          Connect an external MCP client using this URL to query your hours or control your timer.
        </p>
        <ConnectedApps
          mcpUrl={mcpResource()}
          apps={grants.map((g) => ({ id: g.id, clientName: g.clientName, createdAt: g.createdAt.toISOString(), lastUsedAt: g.lastUsedAt.toISOString() }))}
        />
      </section>

      <div className="mt-10 max-w-md">
        <SectionHeader title="Danger zone" />
        <p className="mb-3 text-sm text-muted-foreground">
          Permanently delete your account and everything associated with it. This cannot be undone.
        </p>
        <DeleteAccountDialog hasPassword={Boolean(credential)} />
      </div>
    </div>
  );
}
