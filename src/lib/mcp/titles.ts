/**
 * Titles for the MCP tools: finding one from whatever the caller has (a catalogue key, a
 * media item id, a name), loading its catalogue facts, and describing it for this learner.
 * Everything that isn't the user's own library goes through catalogByKeys/searchCatalog, so
 * the 18+ rules in discover-catalog.ts apply here too. Reads Postgres only.
 */
import "server-only";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { immersionSessions, jitenDeckLinks, jitenDecks, mediaItems, user as userTable, vndbVns } from "@/db/schema";
import { type CatalogItem, type CatalogViewer, catalogByKeys, type DeckMedium, JITEN_TYPES } from "@/lib/discover-catalog";
import { VN_LENGTH_LABELS } from "@/lib/discover-filters";
import { speechPaceLabel } from "@/lib/difficulty-elo";
import { getDifficultyContext, getDifficultyStats } from "@/lib/difficulty-queries";
import { guideFinderItems } from "@/lib/guide-media";
import { isOthersManualItem } from "@/lib/item-access";
import { getTitleComparison, type LearnerPick } from "@/lib/learner-picks";
import { listsWithTitle } from "@/lib/list-queries";
import { getMediaReviews } from "@/lib/review-queries";
import { getSiteUrl } from "@/lib/site";
import { compactTitle } from "@/lib/sources/jiten-deck";
import type { JitenStats } from "@/lib/sources/types";
import { mediaPath } from "@/lib/title-path";
import { extractTitleTags } from "@/lib/titles-filters";
import { buildVnView, kanjiFit } from "@/lib/vn-view";
import { getVnRecords, vndbIdOf } from "@/lib/vndb-catalog";
import { publicMember } from "@/lib/visibility";
import { describeDifficulty, estimateTime, type LearnerEntry, levelFor, type McpLearner, MEDIUM_GROUP, mediumOfDeck, mediumOfType, type UsedLevel } from "./learner";
import { hours, round, typeLabel, userText, UUID } from "./shared";

export const site = (path: string) => `${getSiteUrl().replace(/\/+$/, "")}${path}`;
const DECK_KEY = /^deck:(\d{1,9})$/;
const VNDB_KEY = /^(?:vndb:)?(v\d{1,7})$/;

export interface Found {
  item: CatalogItem;
  medium: DeckMedium;
}

// --- Keys → catalogue rows -------------------------------------------------------------------

/** Episodes and volumes become their series, and a VN that has a Jiten deck goes by the deck, as in the catalogue. */
async function canonical(keys: string[]): Promise<Map<string, { key: string; medium: DeckMedium }>> {
  const out = new Map<string, { key: string; medium: DeckMedium }>();
  const deckIds = keys.flatMap((k) => DECK_KEY.exec(k)?.[1] ?? []).map(Number);
  const vnIds = keys.flatMap((k) => VNDB_KEY.exec(k)?.[1] ?? []);
  const columns = { deckId: jitenDecks.deckId, parentDeckId: jitenDecks.parentDeckId, mediaType: jitenDecks.mediaType };
  const [decks, linked] = await Promise.all([
    deckIds.length ? db.select(columns).from(jitenDecks).where(inArray(jitenDecks.deckId, deckIds)) : [],
    vnIds.length
      ? db
          .select({ vn: jitenDeckLinks.sourceId, deckId: jitenDecks.deckId })
          .from(jitenDeckLinks)
          .innerJoin(jitenDecks, eq(jitenDecks.deckId, jitenDeckLinks.deckId))
          .where(and(eq(jitenDeckLinks.source, "vndb"), inArray(jitenDeckLinks.sourceId, vnIds), isNull(jitenDecks.parentDeckId), eq(jitenDecks.mediaType, 7)))
          .orderBy(asc(jitenDecks.deckId))
      : [],
  ]);
  for (const key of keys) {
    const deckId = DECK_KEY.exec(key)?.[1];
    if (deckId) {
      const d = decks.find((r) => r.deckId === Number(deckId));
      const medium = d && mediumOfDeck(d.mediaType);
      if (d && medium) out.set(key, { key: `deck:${d.parentDeckId ?? d.deckId}`, medium });
      continue;
    }
    const vn = VNDB_KEY.exec(key)?.[1];
    if (!vn) continue;
    const deck = linked.find((l) => l.vn === vn);
    out.set(key, { key: deck ? `deck:${deck.deckId}` : `vndb:${vn}`, medium: "visual_novel" });
  }
  return out;
}

/** Catalogue rows in the order asked for. Titles this viewer may not see are left out. */
export async function hydrate(keys: string[], viewer: CatalogViewer): Promise<Found[]> {
  if (!keys.length) return [];
  const known = await canonical(keys);
  const byMedium = new Map<DeckMedium, Set<string>>();
  for (const { key, medium } of known.values()) byMedium.set(medium, (byMedium.get(medium) ?? new Set()).add(key));
  const found = new Map<string, Found>();
  await Promise.all(
    [...byMedium].flatMap(([medium, set]) => {
      const all = [...set];
      // catalogByKeys answers at most 20 at a time.
      return Array.from({ length: Math.ceil(all.length / 20) }, async (_, i) => {
        for (const item of await catalogByKeys(medium, all.slice(i * 20, i * 20 + 20), viewer)) found.set(item.key, { item, medium });
      });
    }),
  );
  return [...new Set(keys.map((k) => known.get(k)?.key))].flatMap((k) => (k && found.get(k)) || []);
}

export const keyOfPick = (p: LearnerPick) => (p.deckId > 0 ? `deck:${p.deckId}` : `vndb:${p.result.sourceId}`);

// --- Names → keys ----------------------------------------------------------------------------

/** Catalogue keys whose title or alias contains the words, whole-title matches first, then the most popular. */
export async function findKeys(query: string, media?: DeckMedium[], limit = 15): Promise<{ key: string; medium: DeckMedium; exact: boolean }[]> {
  const whole = compactTitle(query);
  if (!whole) return [];
  const types = media?.flatMap((m) => JITEN_TYPES[m]);
  const run = async (needles: string[]) => {
    const like = (column: typeof jitenDecks.searchText | typeof vndbVns.searchText) => and(...needles.map((n) => sql`${column} like ${`%${n.replace(/[\\%_]/g, "\\$&")}%`}`));
    const exact = (column: typeof jitenDecks.searchText | typeof vndbVns.searchText) =>
      sql<boolean>`position(${`\n${whole}\n`}::text in (${"\n"}::text || ${column} || ${"\n"}::text)) > 0`;
    const [decks, vns] = await Promise.all([
      db
        .select({ deckId: jitenDecks.deckId, type: jitenDecks.mediaType, exact: exact(jitenDecks.searchText) })
        .from(jitenDecks)
        .where(and(isNull(jitenDecks.parentDeckId), types ? inArray(jitenDecks.mediaType, types) : undefined, like(jitenDecks.searchText)))
        .orderBy(sql`${exact(jitenDecks.searchText)} desc`, sql`${jitenDecks.popularityGlobalRank} asc nulls last`, asc(jitenDecks.deckId))
        .limit(limit),
      !media || media.includes("visual_novel")
        ? db
            .select({ id: vndbVns.vndbId, exact: exact(vndbVns.searchText) })
            .from(vndbVns)
            .where(
              and(
                eq(vndbVns.olang, "ja"),
                like(vndbVns.searchText),
                sql`not exists (select 1 from ${jitenDeckLinks} where ${jitenDeckLinks.source} = 'vndb' and ${jitenDeckLinks.sourceId} = ${vndbVns.vndbId})`,
              ),
            )
            .orderBy(sql`${exact(vndbVns.searchText)} desc`, sql`${vndbVns.votecount} desc`)
            .limit(limit)
        : [],
    ]);
    const hits = [
      ...decks.flatMap((d) => {
        const medium = mediumOfDeck(d.type);
        return medium ? [{ key: `deck:${d.deckId}`, medium, exact: d.exact }] : [];
      }),
      ...vns.map((v) => ({ key: `vndb:${v.id}`, medium: "visual_novel" as const, exact: v.exact })),
    ];
    return hits.sort((a, b) => Number(b.exact) - Number(a.exact)).slice(0, limit);
  };
  const hits = await run([whole]);
  if (hits.length) return hits;
  // "Frieren beyond journeys end" against "Frieren: Beyond Journey's End" already matches; word order and extra words don't.
  const words = [...new Set(query.split(/[\s:：・~〜-]+/).map(compactTitle).filter((w) => w.length > 1))];
  return words.length > 1 ? run(words) : [];
}

export interface Resolved {
  found: Found | null;
  /** The shared row here, when anyone has added the title. */
  media: typeof mediaItems.$inferSelect | null;
  entry: LearnerEntry | null;
}
export type Resolution = { ok: true; title: Resolved } | { ok: false; error: string; matches?: Found[] };

/** Media rows behind a catalogue title: the one for its own source first. */
async function mediaFor(item: CatalogItem): Promise<(typeof mediaItems.$inferSelect)[]> {
  const pairs = [sql`(${item.result.source}, ${item.result.sourceId})`, ...(item.deckId != null ? [sql`('jiten', ${String(item.deckId)})`] : []), ...(item.vndbId ? [sql`('vndb', ${item.vndbId})`] : [])];
  const rows = await db
    .select()
    .from(mediaItems)
    .where(
      or(
        sql`(${mediaItems.source}::text, ${mediaItems.sourceId}) in (${sql.join(pairs, sql`, `)})`,
        item.deckId != null ? sql`(${mediaItems.source}::text, ${mediaItems.sourceId}) in (select source, source_id from jiten_deck_links where deck_id = ${item.deckId} and source_id is not null)` : undefined,
      ),
    )
    .limit(10);
  const type = item.result.mediaType;
  return rows.filter((r) => mediumOfType(r.type) === mediumOfType(type)).sort((a, b) => Number(b.source === item.result.source) - Number(a.source === item.result.source));
}

export async function resolveTitle(ref: string, learner: McpLearner, viewer: CatalogViewer, media?: DeckMedium[]): Promise<Resolution> {
  const text = ref.trim();
  if (UUID.test(text)) {
    const row = await db.query.mediaItems.findFirst({ where: eq(mediaItems.id, text) });
    const entry = learner.entries.find((e) => e.mediaItemId === text) ?? null;
    if (!row || (isOthersManualItem(row, learner.userId) && !entry)) return { ok: false, error: "No title with that media_item_id." };
    const key = entry?.key ?? (await keyOfMedia(row));
    const [found] = key ? await hydrate([key], viewer) : [];
    if (!found && !entry && row.metadata?.adult === true && viewer.mode === "safe") return { ok: false, error: HIDDEN };
    return { ok: true, title: { found: found ?? null, media: row, entry } };
  }
  if (DECK_KEY.test(text) || VNDB_KEY.test(text)) {
    const [found] = await hydrate([text.startsWith("v") && !text.startsWith("vndb:") ? `vndb:${text}` : text], viewer);
    return found ? complete(found, learner) : { ok: false, error: `Nothing in the catalogue under "${text}". ${HIDDEN}` };
  }
  const hits = await findKeys(text, media);
  const items = await hydrate(hits.map((h) => h.key), viewer);
  const q = compactTitle(text);
  const mine = learner.entries.filter((e) => (!media || (e.medium && media.includes(e.medium))) && [e.title, e.titleNative].some((t) => t && compactTitle(t).includes(q)));
  const exact = items.filter((f) => hits.find((h) => h.key === f.item.key)?.exact);
  if (items.length === 1 || exact.length === 1) return complete(exact[0] ?? items[0], learner);
  // A name shared by an anime and its manga: the one in the library is the one they mean.
  const owned = (exact.length ? exact : items).filter((f) => learner.entries.some((e) => e.key === f.item.key));
  if (owned.length === 1) return complete(owned[0], learner);
  if (!items.length && mine.length === 1) return resolveTitle(mine[0].mediaItemId, learner, viewer);
  if (items.length) return { ok: false, error: `Several titles match "${text}". Call again with one of these keys.`, matches: items };
  return { ok: false, error: `Nothing matches "${text}". Try the Japanese title or fewer words. ${HIDDEN}` };
}

const HIDDEN = "(18+ titles are left out unless the user turned them on in immersionlog's settings and include_adult is true.)";

async function keyOfMedia(row: typeof mediaItems.$inferSelect): Promise<string | null> {
  const j = row.metadata?.jiten as JitenStats | undefined;
  if (typeof j?.deckId === "number") return `deck:${j.parentDeckId ?? j.deckId}`;
  if (row.source === "jiten" && row.sourceId) return `deck:${row.sourceId}`;
  if (!row.sourceId || row.source === "manual") return null;
  const links = await db
    .select({ deckId: jitenDecks.deckId, type: jitenDecks.mediaType })
    .from(jitenDeckLinks)
    .innerJoin(jitenDecks, eq(jitenDecks.deckId, jitenDeckLinks.deckId))
    .where(and(eq(jitenDeckLinks.source, row.source), eq(jitenDeckLinks.sourceId, row.sourceId)));
  const deck = links.find((l) => mediumOfDeck(l.type) === mediumOfType(row.type));
  if (deck) return `deck:${deck.deckId}`;
  const vn = row.type === "visual_novel" ? await vndbIdOf(row) : null;
  return vn ? `vndb:${vn}` : null;
}

async function complete(found: Found, learner: McpLearner): Promise<Resolution> {
  const entry = learner.entries.find((e) => e.key === found.item.key) ?? null;
  const rows = await mediaFor(found.item);
  return { ok: true, title: { found, entry, media: rows.find((r) => r.id === entry?.mediaItemId) ?? rows[0] ?? null } };
}

// --- Descriptions ------------------------------------------------------------------------------

/** Ids and pages here for many titles at once. */
export async function pagesFor(found: Found[]): Promise<Map<string, { id: string; url: string }>> {
  const out = new Map<string, { id: string; url: string }>();
  if (!found.length) return out;
  const rows = await db
    .select({ id: mediaItems.id, slug: mediaItems.slug, source: mediaItems.source, sourceId: mediaItems.sourceId })
    .from(mediaItems)
    .where(sql`(${mediaItems.source}::text, ${mediaItems.sourceId}) in (${sql.join(found.map((f) => sql`(${f.item.result.source}, ${f.item.result.sourceId})`), sql`, `)})`);
  for (const f of found) {
    const row = rows.find((r) => r.source === f.item.result.source && r.sourceId === f.item.result.sourceId);
    if (row) out.set(f.item.key, { id: row.id, url: site(mediaPath(row)) });
  }
  return out;
}

export interface BriefOptions {
  level?: UsedLevel;
  page?: { id: string; url: string };
  /** Characters of description; 0 leaves it out. */
  description?: number;
  tags?: number;
}

/** One catalogue title as the tools list it: what it is, how hard, how long, and where it stands with this user. */
export function brief({ item, medium }: Found, learner: McpLearner, opts: BriefOptions = {}) {
  const level = opts.level ?? levelFor(medium, learner.levels);
  const entry = learner.entries.find((e) => e.key === item.key);
  const time = estimateTime(item, medium, learner.speed);
  const listening = MEDIUM_GROUP[medium] === "listening";
  return {
    key: item.key,
    media_item_id: entry?.mediaItemId ?? opts.page?.id,
    title: item.result.title,
    title_native: item.result.titleNative,
    medium,
    year: item.result.year,
    difficulty: describeDifficulty(item.difficulty, level, learner.catalogAsOf),
    length: {
      ...(listening ? { episodes: item.episodes, subtitle_characters: item.characterCount } : { characters: item.characterCount, volumes_or_parts: item.episodes }),
      vn_length: item.vnLengthBucket ? VN_LENGTH_LABELS[item.vnLengthBucket] : null,
      estimated_hours: time?.hours,
      estimate_basis: time?.basis,
    },
    language: {
      unique_words: item.uniqueWordCount,
      unique_kanji: item.uniqueKanjiCount,
      speech_mora_per_min: item.speechSpeed ? Math.round(item.speechSpeed) : null,
      speech_pace: item.speechSpeed ? speechPaceLabel(item.speechSpeed) : null,
      dialogue_percent: item.dialoguePercentage != null ? Math.round(item.dialoguePercentage) : null,
      voice_acting: item.voicedLevel ? ["none", "18+ scenes only", "partial", "full"][item.voicedLevel - 1] : null,
    },
    rating_out_of_100: item.rating != null ? Math.round(item.rating) : null,
    genres: item.genres,
    tags: item.tags.filter((t) => !item.genres.includes(t)).slice(0, opts.tags ?? 8),
    members: {
      tracking: item.learners || null,
      difficulty_vote_out_of_5: item.communityDifficulty && round(item.communityDifficulty.average, 1),
      difficulty_votes: item.communityDifficulty?.votes,
    },
    in_user_library: entry ? { status: entry.status, rating_out_of_10: entry.rating } : null,
    adult: item.result.badges?.adult ? true : null,
    description: opts.description === 0 ? null : item.result.description?.slice(0, opts.description ?? 160),
    url: entry ? site(mediaPath({ id: entry.mediaItemId, slug: entry.slug })) : (opts.page?.url ?? item.result.externalUrl),
  };
}

export async function briefs(found: Found[], learner: McpLearner, opts: Omit<BriefOptions, "page"> = {}) {
  const pages = await pagesFor(found);
  return found.map((f) => brief(f, learner, { ...opts, page: pages.get(f.item.key) }));
}

/**
 * Jiten's relationship types, as what the other title is to this one: type n says "this is
 * the n of that", the inverse "that is the n of this" (read off its data).
 */
const RELATIONS: Record<number, [own: string, inverse: string]> = {
  1: ["prequel", "sequel"],
  2: ["original (this is its fandisc)", "fandisc"],
  3: ["original (this is its spin-off)", "spin-off"],
  4: ["main story", "side story"],
  5: ["same story in another medium", "same story in another medium"],
};
export const SAME_STORY = 5;
export const relationLabel = (r: { relationshipType: number; isInverse: boolean }) => {
  const pair = RELATIONS[r.relationshipType % 100];
  return pair ? pair[r.isInverse ? 1 : 0] : "related";
};

let guideNotes: Map<number, { note: string; level: string }> | null = null;
function guideNote(deckId: number | null) {
  guideNotes ??= new Map(guideFinderItems().map((g) => [g.jiten, { note: g.note, level: g.level }]));
  return deckId != null ? guideNotes.get(deckId) : undefined;
}

/** Everything known about one title, for this user. */
export async function describeTitle({ found, media, entry }: Resolved, learner: McpLearner, viewer: CatalogViewer, opts: { spoilers: boolean }) {
  const mode = viewer.mode;
  const medium = found?.medium ?? (media && mediumOfType(media.type));
  const level = medium ? levelFor(medium, learner.levels) : undefined;
  const deckId = found?.item.deckId ?? null;
  const vndbId = found?.item.vndbId ?? (media?.source === "vndb" ? media.sourceId : null);

  const [deck, children, vn] = await Promise.all([
    deckId != null ? db.query.jitenDecks.findFirst({ where: eq(jitenDecks.deckId, deckId) }) : undefined,
    deckId != null
      ? db
          .select({ title: jitenDecks.originalTitle, english: jitenDecks.englishTitle, difficulty: jitenDecks.difficultyRaw, characters: jitenDecks.characterCount })
          .from(jitenDecks)
          .where(eq(jitenDecks.parentDeckId, deckId))
          .orderBy(asc(jitenDecks.childOrder), asc(jitenDecks.deckId))
          .limit(200)
      : [],
    vndbId ? getVnRecords([vndbId]).then((m) => m.get(vndbId) ?? null) : null,
  ]);
  const vnView = vn && (found || mode !== "safe") ? await buildVnView(vn, mode) : null;

  const stats: JitenStats | null = deck ? { deckId: deck.deckId, parentDeckId: null, fetchedAt: "" } : null;
  const shelf = { mode, mutedTags: viewer.mutedTags };
  const relations = (deck?.relationships ?? []).slice(0, 40);
  const [comparison, related, community] = await Promise.all([
    stats && found ? getTitleComparison(stats, found.item.result.mediaType, undefined, shelf) : null,
    hydrate(relations.map((r) => `deck:${r.targetDeckId}`), viewer),
    media ? communityOf(media.id, learner, viewer, opts.spoilers) : null,
  ]);
  const neighbours = async (picks: LearnerPick[] | undefined) =>
    (await hydrate((picks ?? []).slice(0, 5).map(keyOfPick), viewer)).map(({ item, medium: m }) => ({ key: item.key, title: item.result.title, difficulty: describeDifficulty(item.difficulty, levelFor(m, learner.levels), learner.catalogAsOf), characters: item.characterCount, in_user_library: learner.entries.find((e) => e.key === item.key)?.status }));
  const [easier, similar, harder] = await Promise.all([neighbours(comparison?.easier), neighbours(comparison?.similar), neighbours(comparison?.harder)]);

  const page = media ? { id: media.id, url: site(mediaPath(media)) } : undefined;
  const base = found
    ? brief(found, learner, { page, description: 1500, tags: 25 })
    : media && {
        media_item_id: media.id,
        title: media.title,
        title_native: media.titleNative,
        medium: typeLabel(media.type),
        year: media.year,
        length: media.totalAmount ? { value: media.totalAmount, unit: media.totalUnit } : null,
        tags: extractTitleTags(media.metadata),
        description: media.description?.slice(0, 1500),
        url: page?.url,
        note: "Not in the difficulty catalogue, so there are no difficulty or vocabulary numbers for it.",
      };
  const details = media?.metadata?.details;
  const note = guideNote(deckId);
  const scores = children.map((c) => c.difficulty).filter((d): d is number => d != null);
  return {
    ...base,
    kanji_fit: kanjiFit(learner.kanjiStudied, deck?.uniqueKanjiCount, deck?.characterCount),
    text: deck && {
      words: deck.wordCount,
      unique_words: deck.uniqueWordCount,
      unique_words_used_once: deck.uniqueWordUsedOnceCount,
      unique_kanji: deck.uniqueKanjiCount,
      unique_kanji_used_once: deck.uniqueKanjiUsedOnceCount,
      sentences: deck.sentenceCount || null,
      average_sentence_length: deck.averageSentenceLength ? round(deck.averageSentenceLength, 1) : null,
      speech_hours: deck.speechDuration ? hours(deck.speechDuration / 1000) : null,
    },
    compared_with_other_titles: comparison && {
      easier_than_percent: comparison.easierThan,
      slower_speech_than_percent: comparison.slowerThan,
      of: `all ${comparison.typePlural} in the catalogue`,
    },
    parts:
      children.length > 1
        ? {
            count: children.length,
            difficulty_range: scores.length ? [round(Math.min(...scores)), round(Math.max(...scores))] : null,
            first_parts: children.slice(0, 12).map((c, i) => ({ part: i + 1, title: c.english || c.title, difficulty: c.difficulty != null ? round(c.difficulty) : null, characters: c.characters })),
          }
        : null,
    visual_novel: vnView && {
      voice: vnView.voice,
      length: vnView.length,
      platforms: vnView.platforms,
      engines: vnView.engines,
      developers: vn?.developers,
      freeware: vnView.freeware || null,
      has_trial: vnView.trial || null,
      structure: vnView.tags.technical.filter((t) => opts.spoilers || t.spoiler === 0).map((t) => t.name),
      related: vnView.relations.map((r) => ({ key: `vndb:${r.id}`, title: r.title, relation: r.label })),
    },
    related_titles: related.map(({ item, medium: m }) => ({
      key: item.key,
      title: item.result.title,
      medium: m,
      relation: relationLabel(relations.find((r) => `deck:${r.targetDeckId}` === item.key) ?? { relationshipType: 0, isInverse: false }),
      difficulty: describeDifficulty(item.difficulty, levelFor(m, learner.levels), learner.catalogAsOf),
      in_user_library: learner.entries.find((e) => e.key === item.key)?.status,
    })),
    stepping_stones: { easier, similar, harder },
    guide_note: note && `${note.note} (${note.level} pick in immersionlog's guide)`,
    source_details: details,
    user_record: entry && {
      status: entry.status,
      progress: entry.progressUnit ? { value: entry.progress, unit: entry.progressUnit, total: entry.totalAmount } : null,
      rating_out_of_10: entry.rating,
      hours: hours(entry.seconds),
      started: entry.startedAt,
      finished: entry.finishedAt,
      notes: userText(entry.notes),
    },
    community,
    links: { immersionlog: page?.url, jiten: deckId != null ? `https://jiten.moe/decks/media/${deckId}/detail` : null, vndb: vndbId ? `https://vndb.org/${vndbId}` : null, source: media?.externalUrl },
    user_level_used: level && { value: level.value, from: level.source },
  };
}

/** What members here make of a title. Other people's words, so always user_text, and never under a name. */
async function communityOf(mediaItemId: string, learner: McpLearner, viewer: CatalogViewer, spoilers: boolean) {
  const [votes, context, { reviews }, lists, [activity]] = await Promise.all([
    getDifficultyStats(mediaItemId),
    getDifficultyContext(mediaItemId),
    getMediaReviews(mediaItemId, null, 8),
    listsWithTitle(mediaItemId, { id: learner.userId, mode: viewer.mode }, 5),
    db
      .select({ learners: sql<number>`count(distinct ${immersionSessions.userId})`.mapWith(Number), seconds: sql<number>`coalesce(sum(${immersionSessions.durationSeconds}), 0)`.mapWith(Number) })
      .from(immersionSessions)
      .innerJoin(userTable, eq(userTable.id, immersionSessions.userId))
      .where(and(eq(immersionSessions.mediaItemId, mediaItemId), eq(immersionSessions.hidden, false), publicMember)),
  ]);
  return {
    learners: activity?.learners || null,
    hours_logged: activity?.seconds ? hours(activity.seconds) : null,
    difficulty_vote_out_of_5: votes.average != null ? round(votes.average, 1) : null,
    difficulty_votes: votes.count || null,
    ranked_harder_than: context.harderThan.map((a) => a.title),
    ranked_easier_than: context.easierThan.map((a) => a.title),
    reviews: reviews.map((r) => ({
      rating_out_of_10: r.rating,
      reviewer_jlpt: r.jlptLevel,
      reviewer_status: r.statusTag,
      ...(r.hasSpoiler && !spoilers ? { spoiler: "hidden; ask with include_spoilers" } : { text: userText(r.body, 600), contains_spoilers: r.hasSpoiler || null }),
    })),
    on_lists: lists.lists.map((l) => ({ slug: l.slug, title: userText(l.title), titles: l.itemCount })),
  };
}

