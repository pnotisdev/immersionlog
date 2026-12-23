import "server-only";
import { and, asc, eq, inArray, isNull, ne, or } from "drizzle-orm";
import { db as defaultDb, type Db } from "@/db";
import { immersionSessions, jitenDeckLinks, jitenDecks, mediaDifficultyVotes, mediaItems, user } from "@/db/schema";
import { jlptBandForDifficulty, type JlptBand } from "@/lib/difficulty-elo";
import { getUserOwnedMediaKeys, type LearnerPick } from "@/lib/learner-picks";
import { compactTitle, jitenDeckUrl } from "@/lib/sources/jiten-deck";
import type { SearchResult } from "@/lib/sources/types";
import { mediaPath } from "@/lib/titles";
import { youtubeChannelUrl } from "@/lib/youtube-link";

export function normalizeChannelName(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(/\s*[（(][^）)]{1,40}[）)]\s*$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function channelGroupKey(raw: string): string {
  const norm = normalizeChannelName(raw);
  return compactTitle(norm) || norm.toLowerCase();
}

export interface JitenYouTubeChannel {
  deckId: number;
  title: string;
  titleNative: string | null;
  coverUrl: string | null;
  videoCount: number;
  difficulty: number | null;
  jlptBand: JlptBand | null;
  speechSpeed: number | null;
  characterCount: number | null;
  uniqueKanji: number | null;
  youtubeUrl: string | null;
  /** What Discover uses when clicking this channel (YouTube channel/playlist when linked, else Jiten deck). */
  result: SearchResult;
}

export async function getJitenYouTubeChannels(database: Db = defaultDb): Promise<JitenYouTubeChannel[]> {
  const rows = await database
    .select()
    .from(jitenDecks)
    .where(and(eq(jitenDecks.mediaType, 11), isNull(jitenDecks.parentDeckId)))
    .orderBy(asc(jitenDecks.difficultyRaw), asc(jitenDecks.deckId));

  if (!rows.length) return [];

  const links = await database
    .select()
    .from(jitenDeckLinks)
    .where(and(inArray(jitenDeckLinks.deckId, rows.map((r) => r.deckId)), eq(jitenDeckLinks.source, "youtube")));

  const linkByDeck = new Map<number, { sourceId: string | null; url: string }>();
  for (const l of links) {
    if (!linkByDeck.has(l.deckId)) linkByDeck.set(l.deckId, { sourceId: l.sourceId, url: l.url });
  }

  return rows.map((r) => {
    const l = linkByDeck.get(r.deckId);
    const title = r.englishTitle || r.romajiTitle || r.originalTitle;
    const result: SearchResult = {
      source: "jiten",
      sourceId: String(r.deckId),
      mediaType: "youtube",
      title,
      titleNative: r.originalTitle !== title ? r.originalTitle : null,
      coverUrl: r.coverUrl,
      bannerUrl: null,
      year: null,
      description: r.description ?? null,
      externalUrl: jitenDeckUrl(r.deckId),
      totalAmount: null,
      totalUnit: null,
    };

    return {
      deckId: r.deckId,
      title,
      titleNative: r.originalTitle !== title ? r.originalTitle : null,
      coverUrl: r.coverUrl,
      videoCount: r.childrenDeckCount,
      difficulty: r.difficultyRaw != null ? Math.round(r.difficultyRaw * 100) / 100 : null,
      jlptBand: r.difficultyRaw != null ? jlptBandForDifficulty(r.difficultyRaw) : null,
      speechSpeed: r.speechSpeed != null && r.speechSpeed > 0 ? Math.round(r.speechSpeed) : null,
      characterCount: r.characterCount,
      uniqueKanji: r.uniqueKanjiCount,
      youtubeUrl: l?.url ?? null,
      result,
    };
  });
}

export interface CommunityYouTuber {
  key: string;
  channelName: string;
  channelId: string | null;
  channelUrl: string | null;
  learners: number;
  totalSeconds: number;
  videoCount: number;
  sampleCoverUrl: string | null;
  sampleMediaPath: string;
  avgCommunityDifficulty: number | null;
  voteCount: number;
  avgLookupsPerMin: number | null;
  jitenDeckId: number | null;
  jitenDifficulty: number | null;
  jitenSpeechSpeed: number | null;
  jitenVideoCount: number | null;
  result: SearchResult | null;
}

const LOOKUP_RATE_RE = /lookups?\s*\((\d+(?:\.\d+)?)\/min\)/i;

export async function getCommunityYouTubers(database: Db = defaultDb, limit = 30): Promise<CommunityYouTuber[]> {
  const [items, jitenChannels] = await Promise.all([
    database
      .select({
        id: mediaItems.id,
        slug: mediaItems.slug,
        title: mediaItems.title,
        source: mediaItems.source,
        sourceId: mediaItems.sourceId,
        coverUrl: mediaItems.coverUrl,
        externalUrl: mediaItems.externalUrl,
        metadata: mediaItems.metadata,
      })
      .from(mediaItems)
      // Not titles members typed in: their name, cover and channel are whatever the member wrote.
      .where(and(or(eq(mediaItems.type, "youtube"), eq(mediaItems.source, "youtube")), ne(mediaItems.source, "manual"))),
    getJitenYouTubeChannels(database),
  ]);

  if (!items.length) return [];

  const itemIds = items.map((i) => i.id);
  const [sessions, votes] = await Promise.all([
    database
      .select({
        mediaItemId: immersionSessions.mediaItemId,
        userId: immersionSessions.userId,
        durationSeconds: immersionSessions.durationSeconds,
        notes: immersionSessions.notes,
      })
      .from(immersionSessions)
      .innerJoin(user, eq(user.id, immersionSessions.userId))
      .where(
        and(
          inArray(immersionSessions.mediaItemId, itemIds),
          eq(immersionSessions.hidden, false),
          eq(user.publicProfile, true),
          eq(user.banned, false),
        ),
      ),
    database
      .select({
        mediaItemId: mediaDifficultyVotes.mediaItemId,
        value: mediaDifficultyVotes.value,
      })
      .from(mediaDifficultyVotes)
      .where(inArray(mediaDifficultyVotes.mediaItemId, itemIds)),
  ]);

  // Index Jiten channels by normalized name + channelId
  const jitenByCompact = new Map<string, JitenYouTubeChannel>();
  const jitenByChannelId = new Map<string, JitenYouTubeChannel>();
  for (const ch of jitenChannels) {
    jitenByCompact.set(channelGroupKey(ch.title), ch);
    if (ch.titleNative) jitenByCompact.set(channelGroupKey(ch.titleNative), ch);
    if (ch.youtubeUrl) {
      const m = /\/channel\/(UC[A-Za-z0-9_-]{20,30})/.exec(ch.youtubeUrl);
      if (m) jitenByChannelId.set(m[1], ch);
    }
  }

  const sessionsByItem = new Map<string, typeof sessions>();
  for (const s of sessions) {
    if (!s.mediaItemId) continue;
    sessionsByItem.set(s.mediaItemId, [...(sessionsByItem.get(s.mediaItemId) ?? []), s]);
  }
  const votesByItem = new Map<string, number[]>();
  for (const v of votes) {
    votesByItem.set(v.mediaItemId, [...(votesByItem.get(v.mediaItemId) ?? []), v.value]);
  }

  type Acc = {
    key: string;
    displayName: string;
    channelId: string | null;
    channelUrl: string | null;
    learners: Set<string>;
    totalSeconds: number;
    items: Set<string>;
    coverUrl: string | null;
    bestItemSeconds: number;
    sampleMediaPath: string;
    votes: number[];
    lookupRates: number[];
    jiten: JitenYouTubeChannel | null;
  };

  const groups = new Map<string, Acc>();

  for (const item of items) {
    const md = item.metadata ?? {};
    const rawChannel =
      typeof md.channel === "string" && md.channel.trim()
        ? md.channel.trim()
        : item.source === "jiten" && item.title.trim()
          ? item.title.trim()
          : null;
    if (!rawChannel) continue;

    const channelId =
      typeof md.channelId === "string" && /^UC[A-Za-z0-9_-]{20,30}$/.test(md.channelId) ? md.channelId : null;
    const channelUrl = youtubeChannelUrl(md.channelUrl) ?? (channelId ? `https://www.youtube.com/channel/${channelId}` : null);
    const key = channelId ? `cid:${channelId}` : `name:${channelGroupKey(rawChannel)}`;

    const itemSessions = sessionsByItem.get(item.id) ?? [];
    if (itemSessions.length === 0) continue;

    let itemSeconds = 0;
    for (const s of itemSessions) {
      itemSeconds += s.durationSeconds;
    }

    const matchedJiten =
      (channelId ? jitenByChannelId.get(channelId) : undefined) ?? jitenByCompact.get(channelGroupKey(rawChannel)) ?? null;

    let acc = groups.get(key);
    if (!acc) {
      acc = {
        key,
        displayName: normalizeChannelName(rawChannel) || rawChannel,
        channelId,
        channelUrl,
        learners: new Set<string>(),
        totalSeconds: 0,
        items: new Set<string>(),
        coverUrl: matchedJiten?.coverUrl ?? item.coverUrl,
        bestItemSeconds: -1,
        sampleMediaPath: mediaPath({ id: item.id, slug: item.slug }),
        votes: [],
        lookupRates: [],
        jiten: matchedJiten,
      };
      groups.set(key, acc);
    }

    acc.items.add(item.id);
    acc.totalSeconds += itemSeconds;
    if (!acc.channelId && channelId) acc.channelId = channelId;
    if (!acc.channelUrl && channelUrl) acc.channelUrl = channelUrl;
    if (!acc.jiten && matchedJiten) acc.jiten = matchedJiten;
    if (!acc.coverUrl) acc.coverUrl = matchedJiten?.coverUrl ?? item.coverUrl;
    if (itemSeconds > acc.bestItemSeconds) {
      acc.bestItemSeconds = itemSeconds;
      acc.sampleMediaPath = mediaPath({ id: item.id, slug: item.slug });
    }
    for (const s of itemSessions) {
      acc.learners.add(s.userId);
      const lm = s.notes ? LOOKUP_RATE_RE.exec(s.notes) : null;
      if (lm) {
        const rate = Number(lm[1]);
        if (Number.isFinite(rate) && rate >= 0) acc.lookupRates.push(rate);
      }
    }
    for (const v of votesByItem.get(item.id) ?? []) {
      acc.votes.push(v);
    }
  }

  return [...groups.values()]
    .map((g): CommunityYouTuber => {
      const avgVote = g.votes.length > 0 ? Math.round((g.votes.reduce((a, b) => a + b, 0) / g.votes.length) * 100) / 100 : null;
      const avgLookup =
        g.lookupRates.length > 0 ? Math.round((g.lookupRates.reduce((a, b) => a + b, 0) / g.lookupRates.length) * 10) / 10 : null;
      const result: SearchResult | null =
        g.jiten?.result ??
        (g.channelId
          ? {
              source: "youtube",
              sourceId: `channel:${g.channelId}`,
              mediaType: "youtube",
              title: g.displayName,
              titleNative: null,
              coverUrl: g.coverUrl,
              bannerUrl: null,
              year: null,
              description: null,
              externalUrl: g.channelUrl,
              totalAmount: null,
              totalUnit: null,
            }
          : null);

      return {
        key: g.key,
        channelName: g.displayName,
        channelId: g.channelId,
        channelUrl: g.channelUrl ?? g.jiten?.youtubeUrl ?? null,
        learners: g.learners.size,
        totalSeconds: g.totalSeconds,
        videoCount: g.items.size,
        sampleCoverUrl: g.coverUrl,
        sampleMediaPath: g.sampleMediaPath,
        avgCommunityDifficulty: avgVote,
        voteCount: g.votes.length,
        avgLookupsPerMin: avgLookup,
        jitenDeckId: g.jiten?.deckId ?? null,
        jitenDifficulty: g.jiten?.difficulty ?? null,
        jitenSpeechSpeed: g.jiten?.speechSpeed ?? null,
        jitenVideoCount: g.jiten?.videoCount ?? null,
        result,
      };
    })
    .sort((a, b) => b.totalSeconds - a.totalSeconds || b.learners - a.learners || b.videoCount - a.videoCount)
    .slice(0, limit);
}

/** Curated Jiten YouTube channel picks for the `/discover` rail, balanced across easy/clear speech and rich catalogs. */
export async function getYouTubeLearnerPicks(
  ownedKeys?: Set<string>,
  database: Db = defaultDb,
  limit = 16,
): Promise<LearnerPick[]> {
  const channels = await getJitenYouTubeChannels(database);
  return channels
    .filter((c) => c.coverUrl && c.difficulty != null && c.videoCount >= 5)
    .filter((c) => {
      if (!ownedKeys) return true;
      return !ownedKeys.has(`${c.result.source}:${c.result.sourceId}`) && !ownedKeys.has(`jiten:${c.deckId}`);
    })
    .sort((a, b) => {
      // Favor approachable difficulty first, then rich video catalogs.
      const scoreA = (a.difficulty ?? 3) - Math.min(0.6, Math.log10(Math.max(1, a.videoCount)) * 0.2);
      const scoreB = (b.difficulty ?? 3) - Math.min(0.6, Math.log10(Math.max(1, b.videoCount)) * 0.2);
      return scoreA - scoreB || b.videoCount - a.videoCount;
    })
    .slice(0, limit)
    .map((c) => ({
      deckId: c.deckId,
      result: c.result,
      difficulty: c.difficulty,
      characterCount: c.characterCount,
      speechSpeed: c.speechSpeed,
    }));
}

export async function getYouTubeDiscoveryData(userId: string, database: Db = defaultDb) {
  const [channels, community, owned] = await Promise.all([
    getJitenYouTubeChannels(database),
    getCommunityYouTubers(database, 36),
    getUserOwnedMediaKeys(userId, database),
  ]);
  const totalVideos = channels.reduce((sum, ch) => sum + ch.videoCount, 0);
  return { channels, community, owned, totalVideos };
}
