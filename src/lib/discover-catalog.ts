/**
 * The query behind /discover/[medium] and Discover's catalogue shelves: the Jiten mirror,
 * joined with the VNDB mirror for visual novels and with what members here tracked. Reads
 * Postgres only.
 *
 * Adult titles: a "safe" viewer never gets one, whatever the URL says. For visual novels
 * "not known to be 18+" isn't enough: one that VNDB's mirror doesn't have is left out of
 * safe results too, because Jiten's own flags miss many. Difficulty here is always Jiten's
 * estimate; the community vote is returned next to it, never blended in.
 */
import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db as defaultDb, type Db } from "@/db";
import { markCover } from "@/lib/adult-cover";
import { AROUND_LEVEL, type CatalogFilters, type CatalogMedium, DEFAULT_FILTERS, LENGTH_BOUNDS } from "@/lib/discover-filters";
import { JITEN_ADULT_GENRE, JITEN_GENRES, jitenGenreId } from "@/lib/jiten-genres";
import type { NsfwMode } from "@/lib/nsfw";
import { compactTitle, JITEN_TO_TYPE, jitenDeckUrl } from "@/lib/sources/jiten-deck";
import { cleanDescription, type SearchResult } from "@/lib/sources/types";

export const PAGE_SIZE = 36;
/** Below this share of a work, a Jiten tag is noise. */
export const MIN_TAG_PERCENTAGE = 40;

/** Jiten relationship types on the non-inverse side: sequel of, side story of (see learner-picks.ts). */
export const SEQUEL = 1;
export const SIDE_STORY = 4;

export interface CatalogViewer {
  mode: NsfwMode;
  mutedTags?: string[];
  /** Median Jiten difficulty of what they've finished. */
  level?: number | null;
  /** Jiten decks and source keys ("vndb:v11") in their library. */
  ownedDecks?: Set<number>;
  ownedKeys?: Set<string>;
  finishedDecks?: Set<number>;
  finishedKeys?: Set<string>;
  /** Never shown: dismissed titles, on personalized shelves. */
  excludedDecks?: Set<number>;
  excludedKeys?: Set<string>;
}

export interface CatalogItem {
  /** "deck:123" or "vndb:v11": unique within a medium. */
  key: string;
  deckId: number | null;
  vndbId: string | null;
  result: SearchResult;
  difficulty: number | null;
  characterCount: number | null;
  uniqueWordCount: number | null;
  uniqueKanjiCount: number | null;
  speechSpeed: number | null;
  dialoguePercentage: number | null;
  rating: number | null;
  episodes: number | null;
  voicedLevel: number | null;
  vnLengthBucket: number | null;
  vnLengthMinutes: number | null;
  platforms: string[];
  tags: string[];
  /** Jiten's genres by name. */
  genres: string[];
  learners: number;
  communityDifficulty: { average: number; votes: number } | null;
}

export interface CatalogPage {
  items: CatalogItem[];
  total: number;
  page: number;
  pages: number;
}

/** The explorers' media, plus what the mirror also holds and only the MCP server (src/lib/mcp) searches. */
export const DECK_MEDIA = ["anime", "manga", "visual_novel", "light_novel", "series", "movie", "book", "game", "audio", "youtube"] as const;
export type DeckMedium = (typeof DECK_MEDIA)[number];

export const JITEN_TYPES: Record<DeckMedium, number[]> = {
  anime: [1],
  manga: [9],
  visual_novel: [7],
  light_novel: [4, 8],
  series: [2],
  movie: [3],
  book: [5],
  game: [6],
  audio: [10],
  youtube: [11],
};
/** Which explorer's length bands fit a medium that has none of its own. */
const LENGTH_LIKE: Partial<Record<DeckMedium, CatalogMedium>> = { series: "anime", book: "light_novel", game: "visual_novel" };
const json = (v: unknown) => sql`${JSON.stringify(v)}::jsonb`;
const list = (values: (string | number)[]) => sql.join(values.map((v) => sql`${v}`), sql`, `);
const arr = (col: SQL) => sql`(case when jsonb_typeof(${col}) = 'array' then ${col} else '[]'::jsonb end)`;

/**
 * Normalized rows for a medium. Jiten decks first; for visual novels also every mirrored
 * VNDB entry Jiten hasn't parsed. Each deck takes one VNDB id even when it links several.
 */
function base(medium: DeckMedium): SQL {
  const deckColumns = sql`
    d.deck_id, d.media_type, d.original_title, d.romaji_title, d.english_title, d.description,
    d.release_date::text as release_date, d.difficulty_raw, d.character_count, d.unique_word_count, d.unique_kanji_count,
    nullif(d.speech_speed, 0) as speech_speed, d.dialogue_percentage, nullif(d.external_rating, 0) as jiten_rating,
    d.popularity_rank, d.children_deck_count, d.search_text,
    ${arr(sql`d.genres`)} as genres, ${arr(sql`d.tags`)} as jtags, ${arr(sql`d.relationships`)} as rels`;
  if (medium !== "visual_novel") {
    return sql`
      select ${deckColumns}, d.cover_url,
        extract(year from d.release_date)::int as year,
        null::text as vndb_id, ${arr(sql`d.genres`)} @> ${json([JITEN_ADULT_GENRE])} as adult, true as verified,
        ${arr(sql`d.genres`)} @> ${json([JITEN_ADULT_GENRE])} as explicit,
        nullif(d.external_rating, 0) as rating, 0 as votes, null::smallint as voiced, null::smallint as length_bucket,
        null::int as length_minutes, '{}'::text[] as platforms, false as freeware, '[]'::jsonb as vtags, false as vn_sequel
      from jiten_decks d
      where d.parent_deck_id is null and d.media_type in (${list(JITEN_TYPES[medium])})`;
  }
  const vnSequel = sql`exists (select 1 from jsonb_array_elements(${arr(sql`v.relations`)}) r
    where r->>'relation' in ('preq', 'orig', 'par') and (r->>'official')::boolean)`;
  const jitenAdult = sql`${arr(sql`d.genres`)} @> ${json([JITEN_ADULT_GENRE])}`;
  return sql`
    select ${deckColumns}, coalesce(d.cover_url, v.cover_url) as cover_url,
      coalesce(extract(year from d.release_date)::int, v.release_year) as year,
      l.vndb_id, coalesce(v.is_adult, false) or ${jitenAdult} as adult, v.vndb_id is not null as verified,
      case when v.vndb_id is null then ${jitenAdult} else v.explicit_cover end as explicit,
      coalesce(nullif(v.rating, 0), nullif(d.external_rating, 0)) as rating, coalesce(v.votecount, 0) as votes,
      v.voiced_level as voiced, v.length_bucket, v.length_minutes, coalesce(v.platforms, '{}'::text[]) as platforms,
      coalesce(v.is_freeware, false) as freeware, ${arr(sql`v.tags`)} as vtags, ${vnSequel} as vn_sequel
    from jiten_decks d
    left join (select deck_id, min(source_id) as vndb_id from jiten_deck_links where source = 'vndb' and source_id is not null group by deck_id) l on l.deck_id = d.deck_id
    left join vndb_vns v on v.vndb_id = l.vndb_id
    where d.parent_deck_id is null and d.media_type = 7
    union all
    select null::int, 7::smallint, coalesce(v.title_native, v.title), v.title, null, v.description,
      null::text, null::real, null::int, null::int, null::int, null::real, null::real, null::real,
      null::int, 0, v.search_text, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, v.cover_url, v.release_year,
      v.vndb_id, v.is_adult, true, v.explicit_cover, nullif(v.rating, 0), v.votecount, v.voiced_level, v.length_bucket, v.length_minutes,
      v.platforms, v.is_freeware, ${arr(sql`v.tags`)}, ${vnSequel}
    from vndb_vns v
    where v.olang = 'ja' and not exists (
      select 1 from jiten_deck_links l join jiten_decks d on d.deck_id = l.deck_id
      where l.source = 'vndb' and l.source_id = v.vndb_id and d.parent_deck_id is null and d.media_type = 7)`;
}

/**
 * A title has a tag when Jiten gives it at least 40%, when it's one of Jiten's genres, or
 * when VNDB lists it. Including looks past spoiler tags (a hit would be the spoiler);
 * excluding counts them.
 */
function hasTag(name: string, opts: { excluding: boolean; ero: boolean }): SQL {
  const key = name.toLowerCase();
  const genre = jitenGenreId(name);
  return sql`(
    exists (select 1 from jsonb_array_elements(b.jtags) t where lower(t->>'name') = ${key} and (t->>'percentage')::real >= ${MIN_TAG_PERCENTAGE})
    ${genre != null ? sql`or b.genres @> ${json([genre])}` : sql``}
    or exists (select 1 from jsonb_array_elements(b.vtags) t where lower(t->>'name') = ${key}
      ${opts.excluding ? sql`` : sql`and (t->>'spoiler')::int = 0`}
      ${opts.excluding || opts.ero ? sql`` : sql`and t->>'category' <> 'ero'`})
  )`;
}

/** Media items members here attached to a deck: their status and format fill in what Jiten doesn't have. */
const linkedItem = (cond: SQL) => sql`exists (
  select 1 from jiten_deck_links l join media_items mi on mi.source::text = l.source and mi.source_id = l.source_id
  where l.deck_id = b.deck_id and ${cond})`;

const episodes = sql`greatest(b.children_deck_count, 1)`;

function lengthFilter(medium: DeckMedium, band: NonNullable<CatalogFilters["length"]>): SQL {
  const like = LENGTH_LIKE[medium] ?? (medium in LENGTH_BOUNDS ? (medium as CatalogMedium) : null);
  if (!like) return sql`true`;
  const [a, b, c] = LENGTH_BOUNDS[like];
  const range = (value: SQL) =>
    band === "short" ? sql`${value} < ${a}` : band === "medium" ? sql`${value} >= ${a} and ${value} < ${b}` : band === "long" ? sql`${value} >= ${b} and ${value} < ${c}` : sql`${value} >= ${c}`;
  if (like === "anime") return range(episodes);
  if (medium !== "visual_novel") return range(sql`b.character_count`);
  const buckets = { short: [1, 2], medium: [3], long: [4], epic: [5] }[band];
  return sql`case when b.character_count is not null then ${range(sql`b.character_count`)} else b.length_bucket in (${list(buckets)}) end`;
}

const SEASON_MONTHS: Record<string, [string, string]> = { WINTER: ["01-01", "03-31"], SPRING: ["04-01", "06-30"], SUMMER: ["07-01", "09-30"], FALL: ["10-01", "12-31"] };

export function buildWhere(medium: DeckMedium, f: CatalogFilters, viewer: CatalogViewer): SQL {
  const where: SQL[] = [sql`true`];
  const allowAdult = viewer.mode !== "safe";
  const nsfw = allowAdult ? f.nsfw : "safe";
  if (nsfw === "safe") where.push(sql`not b.adult and b.verified and not b.explicit`);
  else if (nsfw === "nsfw_only") where.push(sql`b.adult`);

  if (f.q) {
    const needle = compactTitle(f.q);
    where.push(needle ? sql`b.search_text like ${`%${needle.replace(/[\\%_]/g, "\\$&")}%`}` : sql`false`);
  }

  let [min, max] = [f.minDiff, f.maxDiff];
  if (f.aroundLevel && viewer.level != null) [min, max] = [viewer.level - AROUND_LEVEL, viewer.level + AROUND_LEVEL];
  if (min != null) where.push(sql`b.difficulty_raw >= ${min}`);
  if (max != null) where.push(sql`b.difficulty_raw <= ${max}`);
  if (f.length) where.push(lengthFilter(medium, f.length));

  for (const t of f.tags) where.push(hasTag(t, { excluding: false, ero: allowAdult }));
  const wanted = new Set([...f.tags, ...f.tech].map((t) => t.toLowerCase()));
  // Muted tags apply by themselves; asking for one by name is the override.
  const muted = f.ignoreMuted ? [] : (viewer.mutedTags ?? []).filter((t) => !wanted.has(t.toLowerCase()));
  for (const t of [...f.excludeTags, ...muted]) where.push(sql`not ${hasTag(t, { excluding: true, ero: true })}`);

  const without = (decks: Set<number> | undefined, keys: Set<string> | undefined) => {
    if (decks?.size) where.push(sql`(b.deck_id is null or b.deck_id not in (${list([...decks])}))`);
    const vns = [...(keys ?? [])].filter((k) => k.startsWith("vndb:")).map((k) => k.slice(5));
    if (medium === "visual_novel" && vns.length) where.push(sql`(b.vndb_id is null or b.vndb_id not in (${list(vns)}))`);
  };
  if (f.hideOwned) without(viewer.ownedDecks, viewer.ownedKeys);
  else if (f.hideFinished) without(viewer.finishedDecks, viewer.finishedKeys);
  without(viewer.excludedDecks, viewer.excludedKeys);

  if (!f.includeSequels) {
    for (const type of [SEQUEL, SIDE_STORY]) where.push(sql`not (b.rels @> ${json([{ relationshipType: type, isInverse: false }])})`);
    where.push(sql`not b.vn_sequel`);
  }
  if (f.yearMin != null) where.push(sql`b.year >= ${f.yearMin}`);
  if (f.yearMax != null) where.push(sql`b.year <= ${f.yearMax}`);

  if (f.maxSpeechSpeed != null) where.push(sql`b.speech_speed <= ${f.maxSpeechSpeed}`);
  if (f.minDialoguePct != null) where.push(sql`b.dialogue_percentage >= ${f.minDialoguePct}`);
  if (f.season) {
    const [year, season] = f.season.split("-");
    const [from, to] = SEASON_MONTHS[season];
    where.push(sql`b.release_date between ${`${year}-${from}`} and ${`${year}-${to}`}`);
  }
  if (f.format) {
    // AniList's format when someone here added the title; otherwise the episode count says enough.
    const known = { tv: ["TV", "TV_SHORT"], movie: ["MOVIE"], ova: ["OVA", "ONA", "SPECIAL"] }[f.format];
    const guess = { tv: sql`b.children_deck_count >= 8`, movie: sql`b.children_deck_count <= 1`, ova: sql`b.children_deck_count between 2 and 7` }[f.format];
    where.push(sql`case when ${linkedItem(sql`mi.metadata->>'format' is not null`)} then ${linkedItem(sql`mi.metadata->>'format' in (${list(known)})`)} else ${guess} end`);
  }
  if (f.minChars != null) where.push(sql`b.character_count >= ${f.minChars}`);
  if (f.maxChars != null) where.push(sql`b.character_count <= ${f.maxChars}`);
  if (f.minVolumes != null) where.push(sql`${episodes} >= ${f.minVolumes}`);
  if (f.maxVolumes != null) where.push(sql`${episodes} <= ${f.maxVolumes}`);
  if (f.status) {
    const values = f.status === "completed" ? ["finished", "completed"] : ["releasing", "ongoing", "hiatus"];
    where.push(linkedItem(sql`lower(mi.metadata->>'status') in (${list(values)})`));
  }
  if (f.demographic) where.push(hasTag(f.demographic, { excluding: false, ero: false }));

  if (f.voiced) where.push(f.voiced === "full" ? sql`b.voiced = 4` : sql`b.voiced >= 3`);
  if (f.vnLength) where.push(sql`b.length_bucket = ${f.vnLength}`);
  for (const t of f.tech)
    where.push(sql`exists (select 1 from jsonb_array_elements(b.vtags) t where t->>'category' = 'tech' and (t->>'spoiler')::int = 0 and lower(t->>'name') = ${t.toLowerCase()})`);
  if (f.platform) where.push(sql`${f.platform} = any(b.platforms)`);
  if (f.freeware) where.push(sql`b.freeware`);
  if (f.hasJiten) where.push(sql`b.difficulty_raw is not null`);
  if (f.webNovel !== "include") where.push(f.webNovel === "only" ? sql`b.media_type = 8` : sql`b.media_type = 4`);
  return sql.join(where, sql` and `);
}

/** Rating pulled towards average when few people voted (VNDB) or when it's a suspicious 99–100 (Jiten). */
const fairRating = sql`(case
  when b.votes > 0 then (b.rating * b.votes + 65.0 * 40) / (b.votes + 40)
  when b.rating >= 99 then 60 else coalesce(b.rating, 50) end)`;
const popular = sql`(case when b.votes > 0 then ln(b.votes + 1) / 10.0 when b.popularity_rank is not null then 1.0 / (1 + ln(b.popularity_rank + 1)) else 0 end)`;

function orderBy(sort: CatalogFilters["sort"], level: number | null | undefined): SQL {
  const tie = sql`${popular} desc, b.deck_id, b.vndb_id`;
  switch (sort) {
    case "popular":
      return tie;
    case "community":
      return sql`coalesce(c.learners, 0) desc, ${tie}`;
    case "rating":
      return sql`${fairRating} desc, ${tie}`;
    case "easiest":
      return sql`b.difficulty_raw asc nulls last, ${tie}`;
    case "hardest":
      return sql`b.difficulty_raw desc nulls last, ${tie}`;
    case "shortest":
      return sql`b.character_count asc nulls last, b.length_minutes asc nulls last, ${tie}`;
    case "slowest_speech":
      return sql`b.speech_speed asc nulls last, ${tie}`;
    case "newest":
      return sql`coalesce(b.release_date, b.year::text) desc nulls last, ${tie}`;
    case "recommended": {
      // With a level: how far the title sits from a touch above it. A title Jiten hasn't scored counts as a point away.
      const fit = level == null ? sql`0` : sql`least(coalesce(abs(b.difficulty_raw - ${level + 0.1}::real), 1.0), 2.0) * 0.45`;
      return sql`(${fairRating} / 100.0 + ${popular} * 0.5 - ${fit}) desc, ${tie}`;
    }
  }
}

/**
 * One row per (title, public learner who logged time on it) and one per difficulty vote,
 * each under its deck or VNDB id. The vote is the members' own 1–5 scale.
 */
const community = sql`
  select coalesce(
      case when mi.source = 'jiten' and mi.source_id ~ '^[0-9]+$' then mi.source_id::int end,
      case when jsonb_typeof(mi.metadata->'jiten'->'parentDeckId') = 'number' then (mi.metadata->'jiten'->>'parentDeckId')::int end,
      case when jsonb_typeof(mi.metadata->'jiten'->'deckId') = 'number' then (mi.metadata->'jiten'->>'deckId')::int end) as deck_id,
    case when mi.source = 'vndb' then mi.source_id end as vndb_id, s.user_id, s.value
  from (
    select distinct s.media_item_id, s.user_id, null::int as value from immersion_sessions s join "user" u on u.id = s.user_id
    where s.media_item_id is not null and not s.hidden and u.public_profile
    union all
    select media_item_id, null, value::int from media_difficulty_votes) s
  join media_items mi on mi.id = s.media_item_id
  where mi.source <> 'manual'`;

interface Row extends Record<string, unknown> {
  deck_id: number | null;
  media_type: number;
  original_title: string;
  romaji_title: string | null;
  english_title: string | null;
  description: string | null;
  cover_url: string | null;
  year: number | null;
  vndb_id: string | null;
  adult: boolean;
  explicit: boolean;
  difficulty_raw: number | null;
  character_count: number | null;
  unique_word_count: number | null;
  unique_kanji_count: number | null;
  speech_speed: number | null;
  dialogue_percentage: number | null;
  rating: number | null;
  children_deck_count: number;
  voiced: number | null;
  length_bucket: number | null;
  length_minutes: number | null;
  platforms: string[] | null;
  genres: number[] | null;
  jtags: { name: string; percentage: number }[];
  vtags: { name: string; category: string; spoiler: number; rating: number }[];
  link: string | null;
  learners: number | string | null;
  votes_count: number | string | null;
  avg_vote: number | string | null;
}

const numeric = (v: unknown) => (v == null ? null : Number(v));

function toItem(r: Row): CatalogItem {
  // The tile opens the richest page there is: VNDB, AniList, MyAnimeList, else Jiten's deck.
  const [source, sourceId] = r.vndb_id ? ["vndb", r.vndb_id] : r.link ? [r.link.slice(0, r.link.indexOf("|")), r.link.slice(r.link.indexOf("|") + 1)] : ["jiten", String(r.deck_id)];
  const title = r.english_title || r.romaji_title || r.original_title;
  const tags = [
    ...r.jtags.filter((t) => t.percentage >= MIN_TAG_PERCENTAGE).sort((a, b) => b.percentage - a.percentage).map((t) => t.name),
    ...r.vtags.filter((t) => t.spoiler === 0 && t.category !== "ero").map((t) => t.name),
  ];
  const votes = Number(r.votes_count ?? 0);
  const item: CatalogItem = {
    key: r.deck_id != null ? `deck:${r.deck_id}` : `vndb:${r.vndb_id}`,
    deckId: r.deck_id,
    vndbId: r.vndb_id,
    result: {
      source: source as SearchResult["source"],
      sourceId,
      mediaType: JITEN_TO_TYPE[r.media_type] ?? "other",
      title,
      titleNative: r.original_title !== title ? r.original_title : null,
      coverUrl: markCover(r.cover_url, { adult: r.adult, explicit: r.explicit }),
      bannerUrl: null,
      year: numeric(r.year),
      description: cleanDescription(r.description, 400),
      externalUrl: r.deck_id != null ? jitenDeckUrl(r.deck_id) : `https://vndb.org/${r.vndb_id}`,
      totalAmount: null,
      totalUnit: null,
    },
    difficulty: numeric(r.difficulty_raw),
    characterCount: numeric(r.character_count),
    uniqueWordCount: numeric(r.unique_word_count),
    uniqueKanjiCount: numeric(r.unique_kanji_count),
    speechSpeed: numeric(r.speech_speed),
    dialoguePercentage: numeric(r.dialogue_percentage),
    rating: numeric(r.rating),
    episodes: r.children_deck_count > 0 ? Number(r.children_deck_count) : null,
    voicedLevel: numeric(r.voiced),
    vnLengthBucket: numeric(r.length_bucket),
    vnLengthMinutes: numeric(r.length_minutes),
    platforms: r.platforms ?? [],
    tags: [...new Map(tags.map((t) => [t.toLowerCase(), t])).values()],
    genres: (r.genres ?? []).map((g) => JITEN_GENRES[g]).filter(Boolean),
    learners: Number(r.learners ?? 0),
    communityDifficulty: votes > 0 ? { average: Number(r.avg_vote), votes } : null,
  };
  item.result.badges = {
    ...(item.deckId != null ? { deckId: item.deckId } : {}),
    difficulty: item.difficulty,
    characterCount: item.characterCount,
    speechSpeed: item.speechSpeed,
    voicedLevel: item.voicedLevel,
    ...(r.adult ? { adult: true } : {}),
  };
  return item;
}

/** postgres.js returns the rows themselves, PGlite wraps them. */
export function rowsOf<T>(res: unknown): T[] {
  return (Array.isArray(res) ? res : ((res as { rows?: unknown[] }).rows ?? [])) as T[];
}

/** Rows of `medium` matching `where` (over the alias b), best `order` first. */
async function select(database: Db, medium: DeckMedium, where: SQL, order: SQL, limit: number, offset: number, sortByCommunity: boolean): Promise<CatalogItem[]> {
  const linkCol = sql`
    (select l.source || '|' || l.source_id from jiten_deck_links l
      where l.deck_id = b.deck_id and l.source in ('anilist', 'jikan') and l.source_id is not null
      order by l.source, l.source_id limit 1) as link`;
  const joinC = sql`
    c as (select deck_id, vndb_id, count(distinct user_id) as learners, count(value) as votes_count, avg(value) as avg_vote
      from (select deck_id, case when deck_id is null then vndb_id end as vndb_id, user_id, value from activity) a
      where deck_id is not null or vndb_id is not null group by deck_id, vndb_id)`;

  const res = sortByCommunity
    ? await database.execute(sql`
        with b as (${base(medium)}), activity as (${community}), ${joinC}
        select b.*, c.learners, c.votes_count, c.avg_vote, ${linkCol}
        from b left join c on (c.deck_id = b.deck_id) or (c.deck_id is null and c.vndb_id = b.vndb_id)
        where ${where}
        order by ${order}
        limit ${limit} offset ${offset}`)
    : await database.execute(sql`
        with b as (${base(medium)}),
        p as (select b.* from b where ${where} order by ${order} limit ${limit} offset ${offset}),
        activity as (
          select * from (${community}) act
          where (act.deck_id is not null and act.deck_id in (select deck_id from p where deck_id is not null))
             or (act.vndb_id is not null and act.vndb_id in (select vndb_id from p where vndb_id is not null))
        ),
        ${joinC}
        select b.*, c.learners, c.votes_count, c.avg_vote, ${linkCol}
        from p as b left join c on (c.deck_id = b.deck_id) or (c.deck_id is null and c.vndb_id = b.vndb_id)
        order by ${order}`);

  const items = rowsOf<Row>(res).map(toItem);
  // A title tracked both with and without Jiten stats joins twice; keep the first.
  return [...new Map(items.map((i) => [i.key, i])).values()];
}

export async function searchCatalog(
  medium: DeckMedium,
  filters: Partial<CatalogFilters>,
  viewer: CatalogViewer,
  opts: { pageSize?: number; withTotal?: boolean } = {},
  database: Db = defaultDb,
): Promise<CatalogPage> {
  const f = { ...DEFAULT_FILTERS, ...filters };
  const pageSize = opts.pageSize ?? PAGE_SIZE;
  const where = buildWhere(medium, f, viewer);
  let total = 0;
  if (opts.withTotal !== false) {
    const [row] = rowsOf<{ n: number | string }>(await database.execute(sql`with b as (${base(medium)}) select count(*) as n from b where ${where}`));
    total = Number(row?.n ?? 0);
    if (!total) return { items: [], total: 0, page: 1, pages: 1 };
  }
  const pages = opts.withTotal === false ? f.page : Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(f.page, pages);
  const items = await select(database, medium, where, orderBy(f.sort, viewer.level), pageSize, (page - 1) * pageSize, f.sort === "community");
  return { items, total: opts.withTotal === false ? items.length : total, page, pages };
}

/** The same rows by key, e.g. for the compare tray. Titles this viewer may not see are left out. */
export async function catalogByKeys(medium: DeckMedium, keys: string[], viewer: CatalogViewer, database: Db = defaultDb): Promise<CatalogItem[]> {
  const decks = keys.filter((k) => /^deck:\d{1,9}$/.test(k)).map((k) => Number(k.slice(5)));
  const vns = keys.filter((k) => /^vndb:v\d{1,7}$/.test(k)).map((k) => k.slice(5));
  if (!decks.length && !vns.length) return [];
  const any: SQL[] = [];
  if (decks.length) any.push(sql`b.deck_id in (${list(decks)})`);
  if (vns.length) any.push(sql`b.vndb_id in (${list(vns)})`);
  const gate = buildWhere(medium, { ...DEFAULT_FILTERS, nsfw: "all", includeSequels: true, ignoreMuted: true }, { mode: viewer.mode });
  const items = await select(database, medium, sql`(${sql.join(any, sql` or `)}) and ${gate}`, sql`b.deck_id, b.vndb_id`, 20, 0, false);
  return keys.map((k) => items.find((i) => i.key === k)).filter((i): i is CatalogItem => Boolean(i));
}
