import Link from "next/link";
import { getT } from "@/lib/i18n/server";
import { MEDIA_TYPE_META, activityVerb, unitLabel } from "@/lib/media";
import type { FeedItem } from "@/lib/social-queries";
import { mediaPath } from "@/lib/title-path";
import { EmptyState } from "@/components/layout/empty-state";
import { Avatar } from "@/components/ranking/avatar";
import { Thumb } from "@/components/media/poster";
import { FeedMetaActions } from "./session-comments";

/** One session, told as a sentence: who, what they did, how much, how long ago. */
async function FeedRow({ item, viewerId, now, inset, showAuthor }: { item: FeedItem; viewerId: string; now: Date; inset: boolean; showAuthor: boolean }) {
  const t = await getT();
  const what = item.title ?? item.label ?? t(MEDIA_TYPE_META[item.mediaType].label);
  const amount = item.amount && item.amountUnit ? t.locale === "ja" ? `${t.compact(item.amount)}${t.unit(item.amountUnit)}` : `${t.compact(item.amount)} ${unitLabel(item.amountUnit, item.amount)}` : null;

  return (
    <li className={inset ? "flex items-center gap-3 px-4 py-3 sm:px-5" : "flex items-center gap-3 py-3"}>
      {showAuthor && (
        <Link href={`/u/${item.username}`} className="shrink-0">
          <Avatar name={item.name} image={item.image} size="md" />
        </Link>
      )}

      <div className="min-w-0 flex-1">
        <p className="text-sm leading-snug">
          {showAuthor ? (
            <>
              <Link href={`/u/${item.username}`} className="font-medium hover:underline">
                {item.name}
              </Link>
              {t.locale === "ja" ? (
                <span className="text-muted-foreground">さんが「</span>
              ) : (
                <span className="text-muted-foreground"> {activityVerb(item.mediaType)} </span>
              )}
            </>
          ) : (
            <span className="text-muted-foreground">{t.locale === "ja" ? "「" : `${capitalize(activityVerb(item.mediaType))} `}</span>
          )}
          {item.mediaItemId ? (
            <Link href={mediaPath({ id: item.mediaItemId, slug: item.mediaSlug })} className="font-medium hover:underline">
              {what}
            </Link>
          ) : (
            <span className="font-medium">{what}</span>
          )}
          {/* Japanese puts the verb last: "Aさんが「B」を見ました". */}
          {t.locale === "ja" && <span className="text-muted-foreground">」{t(`feed::${activityVerb(item.mediaType)}`)}</span>}
        </p>

        <FeedMetaActions
          sessionId={item.sessionId}
          sessionOwnerId={item.userId}
          viewerId={viewerId}
          metaLabel={
            <>
              <span className="font-medium text-foreground/80 tabular-nums">{t.duration(item.durationSeconds)}</span>
              {amount && <> · {amount}</>} · {t(MEDIA_TYPE_META[item.mediaType].label)} · {t.relative(item.startedAt, now)}
            </>
          }
          notes={item.notes}
          initialKudos={item.kudos}
          initialGiven={item.kudosByViewer}
          initialComments={item.comments}
        />
      </div>

      {item.mediaItemId && (
        <Link href={mediaPath({ id: item.mediaItemId, slug: item.mediaSlug })} className="shrink-0">
          <Thumb src={item.coverUrl} title={what} />
        </Link>
      )}
    </li>
  );
}

export async function ActivityFeed({
  items,
  viewerId,
  emptyText,
  emptyAction,
  inset = false,
  showAuthor = true,
}: {
  items: FeedItem[];
  viewerId: string;
  emptyText?: string;
  emptyAction?: React.ReactNode;
  /** Rows carry the side padding themselves, for a flush Panel. */
  inset?: boolean;
  /** false on a profile, where every row is the same person: no avatar, no name. */
  showAuthor?: boolean;
}) {
  const t = await getT();
  const now = new Date();
  if (items.length === 0) {
    return <EmptyState title={emptyText ?? t("Nothing here yet.")} action={emptyAction} />;
  }
  return (
    <ul className={inset ? "divide-y divide-border/70" : "divide-y"}>
      {items.map((item) => (
        <FeedRow key={item.sessionId} item={item} viewerId={viewerId} now={now} inset={inset} showAuthor={showAuthor} />
      ))}
    </ul>
  );
}

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
