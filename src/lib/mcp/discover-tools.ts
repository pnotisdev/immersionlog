/**
 * The recommendation half of the MCP server: who the learner is, what to read or watch
 * next, the Discover catalogue and shelves, title details, comparisons, ladders, tags and
 * community lists. All read-only, all from Postgres. Nothing takes a user as an argument.
 */
import "server-only";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { presetRange } from "@/lib/dates";
import { type CatalogViewer, DECK_MEDIA, type DeckMedium, searchCatalog } from "@/lib/discover-catalog";
import { ANIME_FORMATS, type AnimeFormat, type CatalogFilters, DEMOGRAPHICS, FILTER_PLATFORMS, LENGTHS, SORTS, VN_TECH_TAGS } from "@/lib/discover-filters";
import { buildLadder } from "@/lib/discover-ladder";
import { getSavedFilters } from "@/lib/discover-queries";
import { getGrammarOverview } from "@/lib/grammar-queries";
import { MEDIA_TYPE_META } from "@/lib/media";
import { goodFirstAnime, type LearnerPick, recentlyFinishedByCommunity, shortReads } from "@/lib/learner-picks";
import { exploreLists, getList, listInsights, popularListTags } from "@/lib/list-queries";
import { listPlace } from "@/lib/lists";
import type { McpPrincipal } from "@/lib/oauth";
import { getCommunityTopItems } from "@/lib/queries";
import { animeSeasonOf } from "@/lib/sources/anilist";
import { mediaPath } from "@/lib/title-path";
import { getYouTubeLearnerPicks } from "@/lib/youtube-discovery";
import { describeDifficulty, getTagStats, JLPT_DIFFICULTY, JLPT_LEVELS, levelFor, loadLearner, type McpLearner, viewerFor } from "./learner";
import { defaultMedia, describePicks, fromLibrary, knownStories, MODE_BANDS, MODES, recommend, sequels, suggesting } from "./recommend";
import { failure, hours, READ_ONLY, round, titleResult, typeLabel, userText } from "./shared";
import { briefs, describeTitle, findKeys, type Found, hydrate, keyOfPick, resolveTitle, site } from "./titles";

const MEDIUM = z.enum(DECK_MEDIA);
const mediaArg = z.array(MEDIUM).min(1).max(5).optional();
const tagsArg = (what: string) => z.array(z.string().trim().min(1).max(60)).max(10).optional().describe(`${what} Names as list_tags gives them, e.g. "Slice of Life", "Iyashikei", "Isekai".`);
const levelArgs = {
  level: z.number().min(0).max(5).optional().describe("Override the estimated level, on the 0–5 difficulty scale."),
  jlpt: z.enum(JLPT_LEVELS).optional().describe("Override the estimated level with a JLPT level the user told you. Ignored if `level` is given."),
};
const adultArg = z.boolean().optional().describe("Include 18+ titles. Only when the user asks for them; has no effect unless they also turned them on in immersionlog's settings.");
const titleRef = z.string().trim().min(1).max(200);
const REF_HELP = 'A `key` from another tool ("deck:123", "vndb:v11"), a media_item_id, or a title in Japanese, romaji or English.';

const told = (a: { level?: number; jlpt?: (typeof JLPT_LEVELS)[number] }) => a.level ?? (a.jlpt ? JLPT_DIFFICULTY[a.jlpt] : null);

const SHELVES = [
  "next_in_series",
  "because_you_liked",
  "known_stories",
  "challenge",
  "good_first_anime",
  "short_reads",
  "starter_manga",
  "slow_clear_anime",
  "short_voiced_visual_novels",
  "this_season_anime",
  "popular_with_members",
  "recently_finished_by_members",
  "youtube_channels",
] as const;
type Shelf = (typeof SHELVES)[number];
const DEFAULT_SHELVES: Shelf[] = ["next_in_series", "because_you_liked", "known_stories", "challenge", "short_reads", "popular_with_members"];

export function registerDiscoverTools(server: McpServer, user: McpPrincipal["user"], opts: { ownLists?: boolean } = {}) {
  // Loaded by the first tool that needs it; the server lives for one request.
  let loading: Promise<McpLearner> | null = null;
  const learnerOf = () => (loading ??= loadLearner(user));

  server.registerTool(
    "get_learner_profile",
    {
      title: "Learner profile and level",
      description:
        "Call this first for any question about what to watch, read or play. The user's estimated Japanese level (overall and per medium, 0–5 with a rough JLPT band), how sure that is, hardest titles finished, hours by skill, reading speed, recent pace, grammar and kanji studied, taste (tags they like, and ones they rate lower or drop), favourites, what's in progress, recently finished, dropped and planned, and their content settings.",
      inputSchema: {},
      annotations: READ_ONLY,
    },
    async () => {
      const l = await learnerOf();
      const [grammar, saved] = await Promise.all([getGrammarOverview(user.id, user.timezone), getSavedFilters(user.id)]);
      const seconds = (group: "reading" | "listening") => l.entries.filter((e) => typeGroup(e) === group).reduce((n, e) => n + e.seconds, 0);
      const line = (e: (typeof l.entries)[number]) => ({
        key: e.key,
        title: e.title,
        medium: e.medium ?? e.type,
        rating_out_of_10: e.rating,
        difficulty: e.difficulty != null ? round(e.difficulty) : null,
        hours: e.seconds ? hours(e.seconds) : null,
        finished: e.finishedAt,
      });
      const by = (status: string) => l.entries.filter((e) => e.status === status);
      const latest = (a: { finishedAt: string | null; updatedAt: Date }, b: typeof a) => (b.finishedAt ?? b.updatedAt.toISOString()).localeCompare(a.finishedAt ?? a.updatedAt.toISOString());
      // The edges, not every tag: one title's tags say nothing about taste.
      const tags = [...l.taste.weights.values()].filter((t) => t.titles >= 2).sort((a, b) => b.weight - a.weight);
      const counts = Object.fromEntries(["finished", "active", "paused", "planning", "dropped"].map((s) => [s, by(s).length]));
      const describe = (v: NonNullable<typeof l.levels.overall>) => ({
        level: v.level,
        jlpt_rough: describeDifficulty(v.level, null)?.jlpt_rough,
        hard_end: v.upper,
        hardest_title: v.hardest,
        from: `${v.titles} titles (${v.basis})`,
        confidence: v.confidence,
      });
      return titleResult({
        level: {
          overall: l.levels.overall ? describe(l.levels.overall) : "Unknown: fewer than three finished titles have a difficulty score. Ask for their JLPT level or a title they found comfortable, and pass it as `jlpt` or `level`.",
          by_medium: Object.fromEntries(Object.entries(l.levels.byMedium).map(([m, v]) => [m, describe(v)])),
          how_it_works:
            "Median Jiten difficulty (0 easiest, 5 hardest) of finished titles. It can't tell whether something was watched with subtitles in another language, so if listening titles set the level, check with the user. Compare difficulties within a medium: a 2.5 anime and a 2.5 novel don't feel the same.",
          good_bands_around_level: Object.fromEntries(MODES.map((m) => [m, `${MODE_BANDS[m].from >= 0 ? "+" : ""}${MODE_BANDS[m].from} to +${MODE_BANDS[m].to}`])),
        },
        experience: {
          library: counts,
          hours_on_library_titles: { reading: hours(seconds("reading")), listening: hours(seconds("listening")) },
          recent_hours_per_day: hours(l.dailySeconds),
          reading_speed_chars_per_hour: { overall: l.speed.overall, ...l.speed.byMedium },
          media_they_use_most: defaultMedia(l),
        },
        study: { kanji_studied_here: l.kanjiStudied, grammar_points_learned: Object.fromEntries(grammar.decks.map((d) => [d.deckId.toUpperCase(), `${d.total - d.unlearned} of ${d.total}`])), note: "Counts only what they studied on immersionlog." },
        taste: {
          likes: tags.filter((t) => t.weight > 0).slice(0, 15).map((t) => ({ tag: t.name, titles: t.titles })),
          less_keen_on: tags.filter((t) => t.weight < -0.1).slice(-8).map((t) => ({ tag: t.name, titles: t.titles })),
          favourites: l.entries.filter((e) => (e.rating ?? 0) >= 8).sort((a, b) => b.rating! - a.rating! || latest(a, b)).slice(0, 12).map(line),
        },
        now: { in_progress: fromLibrary(l, ["active"], 12), paused: fromLibrary(l, ["paused"], 6) },
        recently_finished: by("finished").sort(latest).slice(0, 12).map(line),
        dropped: by("dropped").sort(latest).slice(0, 8).map(line),
        planning: fromLibrary(l, ["planning"], 12),
        settings: { adult_titles: l.allowsAdult ? "allowed by the account; pass include_adult only if the user asks" : "off", muted_tags: l.viewer.mutedTags, not_interested_count: l.profile.dismissed.size || l.profile.dismissedKeys.size, saved_discover_searches: saved.slice(0, 10).map((s) => ({ name: userText(s.name), medium: s.medium, query: s.query })) },
      });
    },
  );

  server.registerTool(
    "get_recommendations",
    {
      title: "Recommend what to watch or read next",
      description:
        "Personal picks at the user's level that aren't in their library, ranked by difficulty fit, shared tags with titles they liked, and rating, each with the reasons. Also returns sequels to what they finished, stories they already know in another medium, and what is on their own planning list, closest to their level first. Works without arguments; narrow it by medium, skill, mood tags, length or hours available.",
      inputSchema: {
        media: mediaArg.describe("Which media. Defaults to the ones the user spends time on."),
        skill: z.enum(["reading", "listening"]).optional().describe("Practise reading or listening. Ignored if `media` is given."),
        mode: z.enum(MODES).optional().describe("comfortable: easy flow, below their level. balanced (default): at their level. challenge: a step up."),
        ...levelArgs,
        tags: tagsArg("Must have all of these tags."),
        exclude_tags: tagsArg("Must have none of these tags."),
        length: z.enum(LENGTHS).optional().describe("Anime: short is up to 7 episodes, medium 8–13, long 14–26, epic more. Reading: by characters."),
        max_hours: z.number().min(0.5).max(2000).optional().describe("Only titles the user could finish in this many hours, at their own reading speed when known."),
        year_from: z.number().int().min(1900).max(2100).optional(),
        year_to: z.number().int().min(1900).max(2100).optional(),
        voiced: z.boolean().optional().describe("Visual novels: only ones with voice acting."),
        include_adult: adultArg,
        limit: z.number().int().min(1).max(25).optional().describe("Default 10."),
      },
      annotations: READ_ONLY,
    },
    async (a) => {
      const l = await learnerOf();
      const viewer = viewerFor(l, a.include_adult);
      const mode = a.mode ?? "balanced";
      const level = told(a);
      const [{ picks, media, levels }, next, known] = await Promise.all([
        recommend(l, viewer, { media: a.media, skill: a.skill, mode, told: level, tags: a.tags, excludeTags: a.exclude_tags, length: a.length, maxHours: a.max_hours, yearMin: a.year_from, yearMax: a.year_to, voiced: a.voiced, limit: a.limit ?? 10 }),
        sequels(l, viewer, 20),
        knownStories(l, viewer, 30, level),
      ]);
      const inMedia = <T extends Found>(f: T[]) => f.filter((x) => media.includes(x.medium));
      const knownHere = inMedia(known).slice(0, 5);
      const knownBriefs = await briefs(knownHere, l, { description: 0, tags: 4 });
      return titleResult({
        based_on: {
          mode,
          levels: Object.fromEntries(Object.entries(levels).map(([m, v]) => [m, { level: v.value, from: v.source, searched: `${round(Math.max(0, v.value + MODE_BANDS[mode].from))}–${round(Math.min(5, Math.max(0.5, v.value + MODE_BANDS[mode].to)))}` }])),
          liked_titles_considered: l.taste.liked.length,
          caution: Object.values(levels).some((v) => v.source === "all media") ? "Where `from` is \"all media\", the user has finished too little in that medium to have a level there, so it comes from other media. Reading usually feels harder than listening at the same number; offer a comfortable pick too." : null,
        },
        recommendations: await describePicks(picks, l),
        nothing_found: picks.length ? null : "No title fits all of that. Drop a tag, widen the length or hours, or try another mode. list_tags shows which tags exist.",
        sequels_to_finished_titles: await briefs(inMedia(next).slice(0, 5), l, { description: 0, tags: 4 }),
        stories_they_already_know: knownBriefs.map((b, i) => ({ ...b, known_from: knownHere[i].from })),
        on_their_planning_list: fromLibrary(l, ["planning"], 6, media, level),
        paused_titles_worth_picking_up: fromLibrary(l, ["paused"], 4, media, level),
      });
    },
  );

  server.registerTool(
    "search_discover",
    {
      title: "Search the Discover catalogue",
      description:
        "Search tens of thousands of Japanese titles by name and/or filters: difficulty, length, tags, speech speed, voice acting, year, season, platform and more. Give `query` to look a title up, or filters to browse. Use get_recommendations instead when the question is what suits the user.",
      inputSchema: {
        query: z.string().trim().min(1).max(100).optional().describe("Part of a title or alias, in Japanese, romaji or English."),
        media: mediaArg.describe("Defaults to every medium the name matches, or the user's usual media when browsing."),
        around_my_level: z.boolean().optional().describe("Within 0.4 of the user's level in that medium. Overrides min/max difficulty."),
        min_difficulty: z.number().min(0).max(5).optional(),
        max_difficulty: z.number().min(0).max(5).optional(),
        tags: tagsArg("Must have all of these."),
        exclude_tags: tagsArg("Must have none of these."),
        length: z.enum(LENGTHS).optional(),
        min_characters: z.number().int().min(0).optional(),
        max_characters: z.number().int().min(0).optional(),
        year_from: z.number().int().min(1900).max(2100).optional(),
        year_to: z.number().int().min(1900).max(2100).optional(),
        season: z.string().regex(/^\d{4}-(WINTER|SPRING|SUMMER|FALL)$/).optional().describe('First aired in a season, e.g. "2026-FALL".'),
        anime_format: z.enum(Object.keys(ANIME_FORMATS) as [AnimeFormat, ...AnimeFormat[]]).optional(),
        max_speech_speed: z.number().int().min(100).max(1000).optional().describe("Mora per minute. Under 300 is relaxed, 300–360 natural, over 360 fast."),
        min_dialogue_percent: z.number().int().min(0).max(100).optional(),
        min_volumes: z.number().int().min(1).optional().describe("Volumes or episodes."),
        max_volumes: z.number().int().min(1).optional(),
        demographic: z.enum(DEMOGRAPHICS).optional().describe("Manga."),
        publishing_status: z.enum(["completed", "ongoing"]).optional().describe("Manga; only titles a member here has added have this."),
        voiced: z.enum(["full", "partial"]).optional().describe("Visual novels. partial includes full."),
        vn_length: z.number().int().min(1).max(5).optional().describe("Visual novels: 1 under 2 h, 2 2–10 h, 3 10–30 h, 4 30–50 h, 5 over 50 h."),
        vn_structure: z.array(z.enum(VN_TECH_TAGS)).max(6).optional(),
        platform: z.enum(FILTER_PLATFORMS).optional().describe("Visual novels: win, swi (Switch), web, and (Android), lin."),
        freeware: z.boolean().optional().describe("Visual novels: free ones only."),
        web_novels: z.enum(["include", "only", "exclude"]).optional().describe("Light novels."),
        hide_library: z.boolean().optional().describe("Leave out everything in the user's library. Default false."),
        hide_finished: z.boolean().optional(),
        include_sequels: z.boolean().optional().describe("Sequels and side stories too. On by default with a `query`, off when browsing."),
        ignore_muted_tags: z.boolean().optional().describe("The user's muted tags apply unless this is true."),
        include_adult: adultArg,
        sort: z.enum(SORTS).optional().describe("Default recommended when browsing, popular with a query. slowest_speech suits listening."),
        page: z.number().int().min(1).max(500).optional(),
        limit: z.number().int().min(1).max(25).optional().describe("Per medium. Default 10."),
      },
      annotations: READ_ONLY,
    },
    async (a) => {
      const l = await learnerOf();
      const viewer = viewerFor(l, a.include_adult);
      const hits = a.query ? await findKeys(a.query, a.media, 40) : [];
      if (a.query && !hits.length) return failure(`Nothing matches "${a.query}". Try the Japanese title or fewer words.`);
      const media = a.media ?? (a.query ? [...new Set(hits.map((h) => h.medium))].slice(0, 5) : defaultMedia(l));
      const limit = a.limit ?? 10;
      const filters: Partial<CatalogFilters> = {
        q: a.query ?? "",
        aroundLevel: a.around_my_level ?? false,
        minDiff: a.min_difficulty ?? null,
        maxDiff: a.max_difficulty ?? null,
        tags: a.tags ?? [],
        excludeTags: a.exclude_tags ?? [],
        length: a.length ?? null,
        minChars: a.min_characters ?? null,
        maxChars: a.max_characters ?? null,
        yearMin: a.year_from ?? null,
        yearMax: a.year_to ?? null,
        season: a.season ?? null,
        minDialoguePct: a.min_dialogue_percent ?? null,
        minVolumes: a.min_volumes ?? null,
        maxVolumes: a.max_volumes ?? null,
        maxSpeechSpeed: a.max_speech_speed ?? null,
        hideOwned: a.hide_library ?? false,
        hideFinished: a.hide_finished ?? false,
        includeSequels: a.include_sequels ?? Boolean(a.query || a.season),
        ignoreMuted: a.ignore_muted_tags ?? false,
        nsfw: viewer.mode === "safe" ? "safe" : "all",
        sort: a.sort ?? (a.query ? "popular" : "recommended"),
        page: a.page ?? 1,
      };
      const only: Partial<Record<DeckMedium, Partial<CatalogFilters>>> = {
        anime: { format: a.anime_format ?? null },
        manga: { demographic: a.demographic ?? null, status: a.publishing_status ?? null },
        visual_novel: { voiced: a.voiced ?? null, vnLength: a.vn_length ?? null, tech: a.vn_structure ?? [], platform: a.platform ?? null, freeware: a.freeware ?? false },
        light_novel: { webNovel: a.web_novels ?? "include" },
      };
      const order = new Map(hits.map((h, i) => [h.key, i]));
      const whole = new Set(hits.filter((h) => h.exact).map((h) => h.key));
      const pages = await Promise.all(
        media.map(async (medium) => {
          const level = levelFor(medium, l.levels);
          const known = level.source !== "unknown, assuming a beginner";
          const page = await searchCatalog(medium, { ...filters, ...only[medium] }, { ...viewer, level: known ? level.value : null }, { pageSize: limit });
          let items = page.items.map((item): Found => ({ item, medium }));
          if (a.query && !a.sort && (a.page ?? 1) === 1) {
            // A whole-title match belongs on top even when it isn't the most popular, or on this page.
            const missing = [...whole].filter((k) => hits.find((h) => h.key === k)?.medium === medium && !items.some((f) => f.item.key === k));
            const filtered = Object.entries({ ...filters, q: "", sort: "", page: 1 }).some(([k, v]) => ["minDiff", "maxDiff", "length", "yearMin", "yearMax"].includes(k) && v != null) || Boolean(a.tags?.length);
            if (missing.length && !filtered) items = [...(await hydrate(missing, viewer)), ...items];
            items.sort((x, y) => Number(whole.has(y.item.key)) - Number(whole.has(x.item.key)) || (order.get(x.item.key) ?? 99) - (order.get(y.item.key) ?? 99));
          }
          return { medium, total: page.total, page: page.page, pages: page.pages, results: await briefs(items.slice(0, limit), l) };
        }),
      );
      if (pages.every((p) => !p.results.length)) return titleResult({ note: a.query && !a.tags?.length ? "The name matches something the filters or the 18+ setting leave out." : "Nothing fits all of these filters. Loosen one; list_tags shows which tags exist." });
      return titleResult({ media: pages });
    },
  );

  server.registerTool(
    "get_title_details",
    {
      title: "Title details from the catalogue",
      description:
        "Everything immersionlog knows about a title, in the user's library or not: difficulty against their level, vocabulary and kanji counts, time to finish at their speed, speech speed, voice acting, per-volume or per-episode difficulty, tags, sequels and adaptations, easier and harder alternatives, what members think, and the user's own record. Use get_title for session history.",
      inputSchema: {
        title: titleRef.describe(REF_HELP),
        media: mediaArg.describe("Narrow a name that exists as several media."),
        include_spoilers: z.boolean().optional().describe("Show reviews marked as spoilers and spoiler tags. Only if the user asks."),
        include_adult: adultArg,
      },
      annotations: READ_ONLY,
    },
    async (a) => {
      const l = await learnerOf();
      const viewer = viewerFor(l, a.include_adult);
      const r = await resolveTitle(a.title, l, viewer, a.media);
      if (!r.ok) return r.matches ? titleResult({ note: r.error, matches: await briefs(r.matches.slice(0, 12), l, { description: 0, tags: 3 }) }) : failure(r.error);
      return titleResult(await describeTitle(r.title, l, viewer, { spoilers: a.include_spoilers ?? false }));
    },
  );

  server.registerTool(
    "compare_titles",
    {
      title: "Compare titles for this user",
      description: "Two to six titles side by side: difficulty against the user's level, length, estimated hours, vocabulary, speech, ratings, shared tags, and which is easiest, shortest and closest to their level.",
      inputSchema: { titles: z.array(titleRef).min(2).max(6).describe(`Each one: ${REF_HELP}`), include_adult: adultArg },
      annotations: READ_ONLY,
    },
    async (a) => {
      const l = await learnerOf();
      const viewer = viewerFor(l, a.include_adult);
      const all = await Promise.all(a.titles.map(async (ref) => ({ ref, r: await resolveTitle(ref, l, viewer) })));
      const found = [...new Map(all.flatMap(({ r }) => (r.ok && r.title.found ? [[r.title.found.item.key, r.title.found] as const] : []))).values()];
      const problems = await Promise.all(
        all.flatMap(({ ref, r }) =>
          r.ok ? (r.title.found ? [] : [{ title: ref, problem: "Not in the difficulty catalogue." }]) : [{ title: ref, problem: r.error, matches: r.matches?.slice(0, 6).map((m) => ({ key: m.item.key, title: m.item.result.title, medium: m.medium })) }],
        ),
      );
      if (!found.length) return titleResult({ note: "None of these could be compared.", problems });
      const rows = await briefs(found, l, { description: 0 });
      const best = (value: (i: number) => number | null | undefined) => {
        const scored = rows.map((row, i) => ({ row, v: value(i) })).filter((x): x is { row: (typeof rows)[number]; v: number } => x.v != null);
        return scored.length > 1 ? scored.reduce((x, y) => (y.v < x.v ? y : x)).row.title : null;
      };
      const tags = found.map((f) => new Set([...f.item.genres, ...f.item.tags]));
      return titleResult({
        titles: rows,
        verdict: {
          easiest: best((i) => found[i].item.difficulty),
          quickest: best((i) => rows[i].length.estimated_hours),
          closest_to_user_level: best((i) => (found[i].item.difficulty == null ? null : Math.abs(found[i].item.difficulty! - levelFor(found[i].medium, l.levels).value))),
          best_rated: best((i) => (found[i].item.rating == null ? null : -found[i].item.rating!)),
        },
        shared_tags: found.length > 1 ? [...tags[0]].filter((t) => tags.every((s) => s.has(t))) : null,
        note: new Set(found.map((f) => f.medium)).size > 1 ? "Different media: difficulty is only loosely comparable between them." : null,
        problems,
      });
    },
  );

  server.registerTool(
    "build_immersion_ladder",
    {
      title: "Build an immersion ladder",
      description: "Up to six titles of one medium in rising difficulty, from where the user is now to a full point above: a study path towards harder material. Leaves out what's in their library.",
      inputSchema: {
        medium: MEDIUM,
        ...levelArgs,
        tags: tagsArg("Every step must have these."),
        variation: z.number().int().min(0).max(20).optional().describe("Another number gives other titles for the same steps."),
        include_adult: adultArg,
      },
      annotations: READ_ONLY,
    },
    async (a) => {
      const l = await learnerOf();
      const start = levelFor(a.medium, l.levels, told(a));
      const steps = await buildLadder({ medium: a.medium, start: start.value, tags: a.tags, seed: a.variation }, suggesting(l, viewerFor(l, a.include_adult)));
      if (!steps.length) return failure("No titles fit. Try fewer tags or another medium.");
      const rows = await briefs(steps.map((item) => ({ item, medium: a.medium })), l, { level: start });
      return titleResult({ start: { level: start.value, from: start.source }, steps: rows.map((r, i) => ({ step: i + 1, ...r })) });
    },
  );

  server.registerTool(
    "get_discover_shelves",
    {
      title: "Discover shelves",
      description:
        "The shelves of the user's Discover page: sequels, because you liked, known stories in another medium, a step up, beginner anime, short reads, starter manga, slow and clear anime, short voiced visual novels, this season's anime, what members here are into, and YouTube channels by difficulty.",
      inputSchema: {
        shelves: z.array(z.enum(SHELVES)).min(1).max(6).optional().describe(`Default: ${DEFAULT_SHELVES.join(", ")}.`),
        limit: z.number().int().min(1).max(20).optional().describe("Titles per shelf. Default 6."),
        include_adult: adultArg,
      },
      annotations: READ_ONLY,
    },
    async (a) => {
      const l = await learnerOf();
      const viewer = viewerFor(l, a.include_adult);
      const limit = a.limit ?? 6;
      const shelves = await Promise.all((a.shelves ?? DEFAULT_SHELVES).map(async (name) => ({ shelf: name, ...(await shelf(name, l, viewer, limit, user.timezone)) })));
      return titleResult({ shelves: shelves.map((s) => (s.titles.length ? s : { ...s, titles: null, empty: "Nothing to show here for this user." })) });
    },
  );

  server.registerTool(
    "list_tags",
    {
      title: "Tags and genres in the catalogue",
      description: "Tag names that search_discover and get_recommendations accept, with how many titles have each and how much this user likes them. Use it to turn a mood (\"cosy\", \"detective stories\") into real tags.",
      inputSchema: {
        medium: MEDIUM.optional().describe("Only tags used in this medium."),
        contains: z.string().trim().min(1).max(50).optional(),
        limit: z.number().int().min(1).max(300).optional().describe("Most used first. Default 80."),
      },
      annotations: READ_ONLY,
    },
    async (a) => {
      const [stats, l] = await Promise.all([getTagStats(), learnerOf()]);
      const sums = new Map<string, number>();
      for (const [medium, of] of Object.entries(stats.counts)) if (!a.medium || medium === a.medium) for (const [name, n] of Object.entries(of ?? {})) sums.set(name, (sums.get(name) ?? 0) + n);
      const needle = a.contains?.toLowerCase();
      const rows = [...sums].filter(([name]) => !needle || name.toLowerCase().includes(needle)).sort((x, y) => y[1] - x[1]);
      return titleResult({
        matching: rows.length,
        tags: rows.slice(0, a.limit ?? 80).map(([tag, titles]) => {
          const w = l.taste.weights.get(tag.toLowerCase());
          return { tag, titles, user: w && w.titles >= 2 ? (w.weight > 0.1 ? "likes" : w.weight < -0.1 ? "less keen" : null) : null };
        }),
      });
    },
  );

  server.registerTool(
    "browse_community_lists",
    {
      title: "Community lists",
      description: "Public lists members made (\"first visual novels\", \"cosy manga\"), by text, medium, level or tag. Open one with get_community_list.",
      inputSchema: {
        query: z.string().trim().min(1).max(100).optional(),
        medium: z.enum(["anime", "manga", "light_novel", "visual_novel", "movie", "series", "book", "game", "youtube", "podcast", "mixed"]).optional(),
        level: z.enum(["beginner", "intermediate", "advanced"]).optional().describe("By the average difficulty of the titles on it."),
        tag: z.string().trim().min(1).max(30).optional(),
        sort: z.enum(["popular", "updated", "saved", "items", "newest"]).optional(),
        include_adult: adultArg,
        limit: z.number().int().min(1).max(30).optional().describe("Default 12."),
      },
      annotations: READ_ONLY,
    },
    async (a) => {
      const viewer = { id: user.id, mode: viewerFor(await learnerOf(), a.include_adult).mode };
      const [{ lists, total }, tags] = await Promise.all([exploreLists(viewer, { q: a.query, medium: a.medium, band: a.level, tag: a.tag, sort: a.sort, limit: a.limit ?? 12 }), popularListTags(viewer)]);
      return titleResult({
        total,
        lists: lists.map((c) => ({
          slug: c.slug,
          title: userText(c.title),
          description: userText(c.description, 300),
          by: c.owner.username,
          titles: c.itemCount,
          difficulty: c.difficulty && [round(c.difficulty.min), round(c.difficulty.max)],
          likes: c.likeCount,
          saves: c.bookmarkCount,
          tags: c.tags,
          url: site(`/lists/${c.slug}`),
        })),
        popular_tags: tags,
      });
    },
  );

  server.registerTool(
    "get_community_list",
    {
      title: "One community list",
      description: "The titles on a list in order (a community list, or one of the user's own), with the maker's notes, difficulty against the user's level and which ones the user already has.",
      inputSchema: { slug: z.string().trim().min(1).max(200), include_adult: adultArg, limit: z.number().int().min(1).max(200).optional().describe("Default 60.") },
      annotations: READ_ONLY,
    },
    async (a) => {
      const l = await learnerOf();
      const detail = await getList(a.slug, { id: user.id, mode: viewerFor(l, a.include_adult).mode });
      // A private list is the owner's alone, and only for connections they let near their lists.
      if (!detail || (detail.list.visibility === "private" && !opts.ownLists)) return failure("No such list.");
      if (detail.gated) return failure("This list has 18+ titles, which are off for this request.");
      const info = listInsights(detail.items);
      const place = listPlace(detail.items);
      const byItem = new Map(l.entries.map((e) => [e.mediaItemId, e]));
      return titleResult({
        title: userText(detail.list.title),
        description: userText(detail.list.description, 1000),
        by: detail.owner.username,
        yours: detail.isOwner ? { visibility: detail.list.visibility, ranked: detail.list.isRanked } : undefined,
        tags: detail.list.tags,
        url: site(`/lists/${detail.list.slug}`),
        summary: {
          titles: detail.items.length,
          difficulty: info.difficulty,
          user_progress: info.progress,
          // From the user's library, so it's current: what they're on and the next title after it.
          user_on: place.current.length ? place.current.map((i) => i.title) : undefined,
          user_next_up: place.nextUp?.title,
        },
        items: detail.items.slice(0, a.limit ?? 60).map((i, n) => {
          const entry = byItem.get(i.mediaItemId);
          const medium = entry?.medium;
          return {
            position: n + 1,
            media_item_id: i.mediaItemId,
            title: i.title,
            title_native: i.titleNative,
            medium: typeLabel(i.type),
            difficulty: describeDifficulty(
              i.difficulty,
              medium ? levelFor(medium, l.levels) : l.levels.overall ? { value: l.levels.overall.level, source: "all media" } : null,
              entry?.difficultyAsOf ?? l.catalogAsOf,
            ),
            characters: i.characterCount,
            section: i.section ? userText(i.section) : undefined,
            note: userText(i.note),
            in_user_library: i.status,
            user_progress: i.status && i.progress ? `${i.progress}${i.totalAmount && i.totalUnit === i.progressUnit ? `/${i.totalAmount}` : ""} ${i.progressUnit}` : undefined,
          };
        }),
      });
    },
  );
}

function typeGroup(e: McpLearner["entries"][number]): "reading" | "listening" | "other" {
  return MEDIA_TYPE_META[e.type].group;
}

async function shelf(name: Shelf, l: McpLearner, viewer: CatalogViewer, limit: number, tz: string): Promise<{ about: string; titles: object[] }> {
  const opts = { mode: viewer.mode, mutedTags: viewer.mutedTags };
  const skip = new Set([...l.profile.owned, ...l.profile.dismissed]);
  const notDismissed = (p: LearnerPick) => !l.profile.dismissed.has(p.deckId) && !l.profile.dismissedKeys.has(`${p.result.source}:${p.result.sourceId}`);
  const fromPicks = async (picks: LearnerPick[]) => briefs(await hydrate(picks.filter(notDismissed).slice(0, limit).map(keyOfPick), viewer), l);
  const fromSearch = async (medium: DeckMedium, filters: Partial<CatalogFilters>) => {
    const { items } = await searchCatalog(medium, { hideOwned: true, ...filters, nsfw: viewer.mode === "safe" ? "safe" : "all" }, suggesting(l, viewer), { pageSize: limit, withTotal: false });
    return briefs(items.map((item) => ({ item, medium })), l);
  };
  switch (name) {
    case "next_in_series":
      return { about: "Sequels to titles the user finished.", titles: await briefs(await sequels(l, viewer, limit), l) };
    case "because_you_liked": {
      const { picks } = await recommend(l, viewer, { mode: "balanced", limit: limit * 2 });
      return { about: "Near their level, sharing the most with titles they rated highly or finished.", titles: await describePicks(picks.filter((p) => p.because).slice(0, limit), l) };
    }
    case "known_stories": {
      const known = await knownStories(l, viewer, limit);
      const pages = await briefs(known, l);
      return { about: "Stories they finished, in another medium. Knowing the plot makes these readable a little above their level.", titles: pages.map((b, i) => ({ ...b, known_from: known[i].from })) };
    }
    case "challenge":
      return l.levels.overall
        ? { about: "Titles they'd like, 0.2 to 1 above their level, in the media they use.", titles: await describePicks((await recommend(l, viewer, { mode: "challenge", limit })).picks, l) }
        : { about: "Needs a level: at least three finished titles with a difficulty score.", titles: [] };
    case "good_first_anime":
      return { about: "Easy language and slower speech, for a first anime in Japanese.", titles: await fromPicks(await goodFirstAnime(skip, undefined, opts)) };
    case "short_reads":
      return { about: "Manga, novels and visual novels under 50,000 characters: a weekend each.", titles: await fromPicks(await shortReads(skip, undefined, opts)) };
    case "starter_manga":
      return { about: "Well-rated series with a difficulty of 2.2 or less.", titles: await fromSearch("manga", { maxDiff: 2.2, sort: "rating" }) };
    case "slow_clear_anime":
      return { about: "Under 300 mora a minute at an approachable difficulty, for listening.", titles: await fromSearch("anime", { maxSpeechSpeed: 300, maxDiff: 2.5, sort: "rating" }) };
    case "short_voiced_visual_novels":
      return { about: "Under 150,000 characters, at least partly voiced.", titles: await fromSearch("visual_novel", { length: "short", voiced: "partial", sort: "popular" }) };
    case "this_season_anime": {
      const { season, year } = animeSeasonOf(new Date());
      return { about: `Anime that started in ${season.toLowerCase()} ${year} and already have subtitles to measure.`, titles: await fromSearch("anime", { season: `${year}-${season}`, includeSequels: true, hideOwned: false, sort: "popular" }) };
    }
    case "popular_with_members": {
      const month = presetRange("month", tz, new Date());
      const items = (await getCommunityTopItems(month.from, month.to, 40)).filter((c) => viewer.mode !== "safe" || !c.adult).slice(0, limit);
      return {
        about: "What members spent the most time on this month.",
        titles: items.map((c) => ({ media_item_id: c.mediaItemId, title: c.title, title_native: c.titleNative, medium: typeLabel(c.type), learners: c.learners, hours_this_month: hours(c.seconds), in_user_library: l.entries.find((e) => e.mediaItemId === c.mediaItemId)?.status, url: site(mediaPath({ id: c.mediaItemId, slug: c.slug })) })),
      };
    }
    case "recently_finished_by_members":
      return {
        about: "Titles members with public profiles finished lately.",
        titles: (await recentlyFinishedByCommunity(limit)).map((c) => ({ media_item_id: c.mediaItemId, title: c.title, medium: typeLabel(c.type), in_user_library: l.entries.find((e) => e.mediaItemId === c.mediaItemId)?.status, url: site(mediaPath({ id: c.mediaItemId, slug: c.slug })) })),
      };
    case "youtube_channels":
      return { about: "Japanese YouTube channels, easiest first. search_discover with media [\"youtube\"] finds more.", titles: await fromPicks(await getYouTubeLearnerPicks(undefined, undefined, limit)) };
  }
}

