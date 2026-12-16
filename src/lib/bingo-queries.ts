import "server-only";
import { and, desc, eq, gte, isNull, lt, or } from "drizzle-orm";
import { db, type Db } from "@/db";
import { immersionSessions, libraryEntries, mediaItems } from "@/db/schema";
import { currentSeason, evaluateSeasonalBingo, type SeasonalBingoData } from "./seasonal-bingo";

export async function getSeasonalBingo(
  userId: string,
  tz: string,
  now = new Date(),
  database: Db = db,
): Promise<SeasonalBingoData> {
  const season = currentSeason(now, tz);

  const [sessions, finishedRows] = await Promise.all([
    database
      .select({
        mediaType: immersionSessions.mediaType,
        startedAt: immersionSessions.startedAt,
        durationSeconds: immersionSessions.durationSeconds,
        amount: immersionSessions.amount,
        amountUnit: immersionSessions.amountUnit,
      })
      .from(immersionSessions)
      .where(
        and(
          eq(immersionSessions.userId, userId),
          gte(immersionSessions.startedAt, season.from),
          lt(immersionSessions.startedAt, season.to),
        ),
      ),
    database
      .select({
        title: mediaItems.title,
        titleNative: mediaItems.titleNative,
        type: mediaItems.type,
      })
      .from(libraryEntries)
      .innerJoin(mediaItems, eq(mediaItems.id, libraryEntries.mediaItemId))
      .where(
        and(
          eq(libraryEntries.userId, userId),
          eq(libraryEntries.status, "finished"),
          or(
            and(gte(libraryEntries.finishedAt, season.fromKey), lt(libraryEntries.finishedAt, "9999-12-31"), gte(libraryEntries.updatedAt, season.from)),
            and(
              isNull(libraryEntries.finishedAt),
              gte(libraryEntries.updatedAt, season.from),
              lt(libraryEntries.updatedAt, season.to),
            ),
          ),
        ),
      )
      .orderBy(desc(libraryEntries.updatedAt)),
  ]);

  return evaluateSeasonalBingo(season, tz, sessions, finishedRows);
}
