import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { clubMembers, clubPickVotes, clubPicks, follows, goals, sessionKudos } from "@/db/schema";
import { getExportGrammar, getExportKanji, getExportLibrary, getExportSessions } from "@/lib/export-queries";
import { getSamples } from "@/lib/listening-store";
import { getWordLists } from "@/lib/vocabulary-queries";
import { getSession } from "@/lib/session";

/**
 * GDPR-style data export: every row owned by the signed-in user, as one JSON file.
 * Media items are shared/global (not personal data), so only the fields needed to
 * make the export human-readable are inlined alongside each reference to one.
 */
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const userId = session.user.id;

  const [
    sessions,
    entries,
    userGoals,
    following,
    followers,
    kudosGiven,
    memberships,
    picksProposed,
    votesCast,
    grammar,
    kanji,
    listeningSamples,
    vocabulary,
  ] = await Promise.all([
    getExportSessions(userId),
    getExportLibrary(userId),

    db.select().from(goals).where(eq(goals.userId, userId)),

    db.select({ userId: follows.followingId, createdAt: follows.createdAt }).from(follows).where(eq(follows.followerId, userId)),

    db.select({ userId: follows.followerId, createdAt: follows.createdAt }).from(follows).where(eq(follows.followingId, userId)),

    db.select({ sessionId: sessionKudos.sessionId, createdAt: sessionKudos.createdAt }).from(sessionKudos).where(eq(sessionKudos.userId, userId)),

    db
      .select({ clubId: clubMembers.clubId, role: clubMembers.role, joinedAt: clubMembers.joinedAt })
      .from(clubMembers)
      .where(eq(clubMembers.userId, userId)),

    db
      .select({
        id: clubPicks.id,
        clubId: clubPicks.clubId,
        mediaItemId: clubPicks.mediaItemId,
        status: clubPicks.status,
        createdAt: clubPicks.createdAt,
      })
      .from(clubPicks)
      .where(eq(clubPicks.proposedBy, userId)),

    db.select({ pickId: clubPickVotes.pickId, createdAt: clubPickVotes.createdAt }).from(clubPickVotes).where(eq(clubPickVotes.userId, userId)),

    getExportGrammar(userId),
    getExportKanji(userId),
    getSamples(userId, new Date(0), new Date("2100-01-01")),
    getWordLists(userId),
  ]);

  const payload = {
    exportedAt: new Date().toISOString(),
    account: {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
      emailVerified: session.user.emailVerified,
      timezone: session.user.timezone,
      publicProfile: session.user.publicProfile,
      createdAt: session.user.createdAt,
      updatedAt: session.user.updatedAt,
    },
    immersionSessions: sessions,
    listeningSamples,
    vocabulary,
    libraryEntries: entries,
    goals: userGoals,
    social: {
      following,
      followers,
      kudosGiven,
    },
    clubs: {
      memberships,
      picksProposed,
      votesCast,
    },
    grammar,
    kanji,
  };

  return new NextResponse(JSON.stringify(payload, null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="immersionlog-export-${userId}.json"`,
    },
  });
}
