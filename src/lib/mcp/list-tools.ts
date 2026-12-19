/**
 * List tools for the MCP server: the user's own lists, private ones included, and adding
 * titles to their library as planned. Registered only for connections granted the `lists`
 * scope, which the consent screen spells out. Every write goes through list-service.ts with
 * the token's user, the same checks the site uses. There is no tool to delete a list.
 */
import "server-only";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { LIST_VISIBILITIES, mediaItems, mediaListItems, mediaLists, type MediaType } from "@/db/schema";
import { myLists } from "@/lib/list-queries";
import { refreshLists } from "@/lib/list-revalidate";
import { addItemsFor, cloneListFor, createListFor, type List, removeItemFor, reorderFor, updateListFor, updateNoteFor, updateSectionFor } from "@/lib/list-service";
import { LIST_DESCRIPTION_MAX, LIST_NOTE_MAX, LIST_SECTION_MAX, LIST_TAGS_MAX, LIST_TITLE_MAX, listPath } from "@/lib/lists";
import { MEDIA_TYPE_META } from "@/lib/media";
import { ensureEntry, upsertExternalItem } from "@/lib/media-upsert";
import type { McpPrincipal } from "@/lib/oauth";
import { createRateLimiter } from "@/lib/rate-limit";
import { type LookupSource, lookupExternal, searchExternal } from "@/lib/sources";
import { rememberedHit, rememberHits, upsertPending } from "@/lib/pending-details";
import { vnSeries } from "@/lib/vn-series";
import { getVnRecords, vndbIdOf } from "@/lib/vndb-catalog";
import { loadLearner, type McpLearner, viewerFor } from "./learner";
import { matchListRefs } from "./list-refs";
import { failure, READ_ONLY, round, titleResult, typeLabel, userText } from "./shared";
import { type Found, resolveTitle, site } from "./titles";

const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
/** Changes what the user wrote or takes titles off: clients that ask before such calls should. */
const CHANGES = { ...WRITE, destructiveHint: true } as const;
const MAX_TITLES = 30;

const limiter = createRateLimiter({ limit: 30, windowMs: 60_000 });
/** These go out to other sites, so fewer of them. */
const searchLimiter = createRateLimiter({ limit: 12, windowMs: 60_000 });
const SLOW_DOWN = "That's a lot of changes at once. Wait a minute, then go on.";

const slugArg = z.string().trim().min(1).max(200).describe("The list's slug, from get_my_lists or create_list.");
const refArg = z.string().trim().min(1).max(200).describe('A `key` from another tool ("deck:123", "vndb:v11", "book:google_books:…"), a media_item_id, or a title. Prefer keys: a name can match several titles.');
const titlesArg = z
  .array(
    z.object({
      title: refArg,
      note: z.string().trim().max(LIST_NOTE_MAX).optional().describe("Shown under the title, e.g. why it's here."),
      section: z
        .string()
        .trim()
        .max(LIST_SECTION_MAX)
        .optional()
        .describe('A heading shown above this title, starting a section that runs to the next heading, e.g. "Phase 1". Set it on the first title of each section only.'),
      whole_series: z
        .boolean()
        .optional()
        .describe("Add every part of its series in release order (prequels and sequels, not fandiscs), from any one part. Visual novels only for now."),
    }),
  )
  .min(1)
  .max(MAX_TITLES);
const adultArg = z.boolean().optional().describe("Allow 18+ titles. Only when the user asks for them; has no effect unless they also turned them on in immersionlog's settings.");
const visibilityArg = z.enum(LIST_VISIBILITIES).optional();

/** What search_new_titles looks up, and the sources that answer for it. */
const SEARCHABLE = ["book", "graded_reader", "light_novel", "anime", "manga", "visual_novel", "series", "movie"] as const satisfies readonly MediaType[];
const SOURCE_KEY = new RegExp(`^(${SEARCHABLE.join("|")}):(google_books|ndl|jiten|anilist|jikan|syosetu|vndb|tmdb):(.{1,120})$`);
const sourceKey = (r: { mediaType: string; source: string; sourceId: string }) => `${r.mediaType}:${r.source}:${r.sourceId}`;

type TitleInput = { title: string; note?: string; section?: string; whole_series?: boolean };
interface Rejected {
  title: string;
  reason: string;
  did_you_mean?: { key: string; title: string; medium: string }[];
}

const ADULT = "An 18+ title; left out unless the user asks for those and turned them on.";

const suggestions = (found: Found[] | undefined) => found?.slice(0, 5).map((f) => ({ key: f.item.key, title: f.item.result.title, medium: f.medium }));

/** The shared row for each title, made from its source if nobody added it here yet. */
async function resolveAll(titles: TitleInput[], learner: McpLearner, includeAdult: boolean | undefined) {
  const viewer = viewerFor(learner, includeAdult);
  const items: { id: string; title: string; note?: string; section?: string; type: keyof typeof MEDIA_TYPE_META; totalUnit: Parameters<typeof ensureEntry>[4]; pending?: boolean }[] = [];
  const rejected: Rejected[] = [];
  for (const { title: ref, note, section } of titles) {
    const key = SOURCE_KEY.exec(ref);
    if (key) {
      const [, type, source, sourceId] = key as unknown as [string, MediaType, LookupSource, string];
      const existing = await db.query.mediaItems.findFirst({ where: and(eq(mediaItems.source, source), eq(mediaItems.sourceId, sourceId)) });
      // Looked up by id at its source, so nothing the caller says about the title is stored.
      const hit = existing ? null : await lookupExternal(source, sourceId, type).catch(() => undefined);
      // Down now, but it answered the search that handed out this key: add it from that answer,
      // and the nightly refresh fills in the rest.
      const remembered = !existing && hit === undefined ? await rememberedHit(ref) : undefined;
      const metadata = existing?.metadata ?? hit?.metadata ?? remembered?.metadata;
      if (!existing && !hit && !remembered) rejected.push({ title: ref, reason: hit === undefined ? "Its source didn't answer. Try again in a moment." : "Its source has no such title. Use a key from search_new_titles." });
      else if (metadata?.adult === true && viewer.mode === "safe") rejected.push({ title: ref, reason: ADULT });
      else if (remembered) {
        const row = await upsertPending(db, remembered, learner.userId);
        items.push({ id: row.id, title: remembered.title, note, section, type: remembered.mediaType, totalUnit: remembered.totalUnit ?? null, pending: true });
      } else {
        const row = existing ?? { ...hit!, ...(await upsertExternalItem(db, hit!, learner.userId)), type: hit!.mediaType };
        items.push({ id: row.id, title: row.title, note, section, type: row.type, totalUnit: row.totalUnit ?? null });
      }
      continue;
    }
    const r = await resolveTitle(ref, learner, viewer);
    if (!r.ok) {
      rejected.push({ title: ref, reason: r.matches ? r.error : `${r.error} If it's a book or very new, try search_new_titles.`, did_you_mean: suggestions(r.matches) });
      continue;
    }
    const { media, found } = r.title;
    if (media) {
      if (media.source === "manual") rejected.push({ title: ref, reason: "The user typed this title in by hand; those can't go on a list." });
      else if (media.metadata?.adult === true && viewer.mode === "safe") rejected.push({ title: ref, reason: ADULT });
      else items.push({ id: media.id, title: media.title, note, section, type: media.type, totalUnit: media.totalUnit });
      continue;
    }
    if (!found) {
      rejected.push({ title: ref, reason: "Not in the catalogue." });
      continue;
    }
    const hit = found.item.result;
    // Its source has more detail than the catalogue row; the row does when the source is down.
    const full = (await lookupExternal(hit.source as LookupSource, hit.sourceId, hit.mediaType).catch(() => null)) ?? hit;
    const row = await upsertExternalItem(db, full, learner.userId);
    items.push({ id: row.id, title: full.title, note, section, type: full.mediaType, totalUnit: full.totalUnit ?? null });
  }
  return { items, rejected };
}

const header = (l: Pick<List, "slug" | "title" | "visibility">) => ({ slug: l.slug, title: userText(l.title), visibility: l.visibility, url: site(listPath(l.slug)) });

export function registerListTools(server: McpServer, user: McpPrincipal["user"]) {
  const userId = user.id;
  let loading: Promise<McpLearner> | null = null;
  const learnerOf = () => (loading ??= loadLearner(user));
  const own = async (slug: string): Promise<List | null> => (await db.query.mediaLists.findFirst({ where: and(eq(mediaLists.slug, slug), eq(mediaLists.userId, userId)) })) ?? null;
  const NOT_YOURS = "The user has no list with that slug. See get_my_lists. Someone else's list can be copied with copy_list.";
  const busy = () => !limiter(userId).allowed;
  const rowsOf = (listId: string) =>
    db.select({ id: mediaListItems.id, mediaItemId: mediaListItems.mediaItemId }).from(mediaListItems).where(eq(mediaListItems.listId, listId)).orderBy(asc(mediaListItems.position));

  /**
   * Turn keys, media_item_ids or exact titles into the list's own media_item_ids. Matched on
   * the list first; a catalogue key the row was saved under another source falls back to the
   * catalogue. Unmatched refs come back with why.
   */
  async function onList(listId: string, refs: string[]) {
    const rows = await db
      .select({
        mediaItemId: mediaListItems.mediaItemId,
        type: mediaItems.type,
        source: mediaItems.source,
        sourceId: mediaItems.sourceId,
        title: mediaItems.title,
        titleNative: mediaItems.titleNative,
        metadata: mediaItems.metadata,
      })
      .from(mediaListItems)
      .innerJoin(mediaItems, eq(mediaItems.id, mediaListItems.mediaItemId))
      .where(eq(mediaListItems.listId, listId));
    const { found, unmatched } = matchListRefs(refs, rows);
    const ids = new Set(rows.map((r) => r.mediaItemId));
    const problems: { title: string; reason: string }[] = [];
    for (const u of unmatched) {
      if (u.ambiguous) {
        problems.push({ title: u.ref, reason: `Several titles on the list are called that (${u.ambiguous.slice(0, 4).join(", ")}). Use a key or media_item_id.` });
        continue;
      }
      const r = await resolveTitle(u.ref, await learnerOf(), viewerFor(await learnerOf(), true));
      const id = r.ok ? (r.title.media?.id ?? r.title.entry?.mediaItemId) : undefined;
      if (id && ids.has(id)) found.set(u.ref, id);
      else problems.push({ title: u.ref, reason: "Not on this list." });
    }
    return { found, problems };
  }

  /**
   * Stand in each `whole_series` title for every part of its run, in release order, where the
   * named part keeps its own reference and note. Only visual novels have series data yet.
   */
  async function expandSeries(titles: TitleInput[], includeAdult: boolean | undefined) {
    const out: TitleInput[] = [];
    const series: { title: string; parts: number }[] = [];
    const noSeries: string[] = [];
    for (const t of titles) {
      if (!t.whole_series) {
        out.push(t);
        continue;
      }
      const { items } = await resolveAll([t], await learnerOf(), includeAdult);
      const media = items[0] ? await db.query.mediaItems.findFirst({ where: eq(mediaItems.id, items[0].id) }) : undefined;
      const vnId = media && (media.type === "visual_novel" || media.type === "game") ? await vndbIdOf(media) : null;
      const parts = vnId ? await vnSeries(vnId, (ids) => getVnRecords(ids)) : [];
      if (!vnId || parts.length <= 1) {
        out.push(t);
        if (items[0]) noSeries.push(items[0].title);
        continue;
      }
      series.push({ title: items[0].title, parts: parts.length });
      for (const id of parts) out.push(id === vnId ? t : { title: `visual_novel:vndb:${id}` });
    }
    return { titles: out, series, noSeries };
  }

  async function add(list: List, input: TitleInput[], includeAdult: boolean | undefined) {
    const { titles, series, noSeries } = await expandSeries(input, includeAdult);
    const { items, rejected } = await resolveAll(titles, await learnerOf(), includeAdult);
    const before = new Set((await rowsOf(list.id)).map((r) => r.mediaItemId));
    if (items.length) {
      const res = await addItemsFor(db, userId, list.id, items.map((i) => i.id), new Map(items.flatMap((i) => (i.note ? [[i.id, i.note] as const] : []))),
        new Map(items.flatMap((i) => (i.section ? [[i.id, i.section] as const] : []))),
      );
      if (!res.ok) return { error: res.error };
    }
    const after = new Set((await rowsOf(list.id)).map((r) => r.mediaItemId));
    const unique = [...new Map(items.map((i) => [i.id, i])).values()];
    return {
      added: unique.filter((i) => after.has(i.id) && !before.has(i.id)).map((i) => i.title),
      already_on_it: unique.filter((i) => before.has(i.id)).map((i) => i.title),
      not_added: [...rejected, ...unique.filter((i) => !after.has(i.id)).map((i) => ({ title: i.title, reason: "The list is full." }))],
      titles_on_list: after.size,
      series: series.length ? series : undefined,
      no_series_found: noSeries.length ? noSeries : undefined,
      // Added from the search's answer while the source was down; details follow overnight.
      details_pending: unique.some((i) => i.pending) ? unique.filter((i) => i.pending).map((i) => i.title) : undefined,
    };
  }

  server.registerTool(
    "get_my_lists",
    {
      title: "The user's own lists",
      description: "Every list the user made, private ones included, latest change first. Open one with get_community_list to see its titles, notes and media_item_ids.",
      inputSchema: {},
      annotations: READ_ONLY,
    },
    async () =>
      titleResult({
        lists: (await myLists(userId)).map((l) => ({
          ...header(l),
          description: userText(l.description, 300),
          titles: l.itemCount,
          difficulty: l.difficulty && [round(l.difficulty.min), round(l.difficulty.max)],
          tags: l.tags,
          likes: l.likeCount,
          updated: l.updatedAt.toISOString().slice(0, 10),
        })),
      }),
  );

  server.registerTool(
    "search_new_titles",
    {
      title: "Find a title outside the catalogue",
      description:
        "Search Google Books, the National Diet Library, AniList, VNDB and TMDB for a title the catalogue tools don't have: most novels and children's books, and anything brand new. Returns keys for create_list, add_to_list and plan_titles. For recommendations use the catalogue tools, which know difficulty. For Japanese books search the Japanese title, an author, or both.",
      inputSchema: {
        query: z.string().trim().min(2).max(120),
        medium: z.enum(SEARCHABLE).describe("What to look for. Use book for novels and non-fiction."),
        limit: z.number().int().min(1).max(20).optional().describe("Default 8."),
        include_adult: adultArg,
      },
      annotations: { ...READ_ONLY, openWorldHint: true },
    },
    async (a) => {
      if (!searchLimiter(userId).allowed) return failure("That's a lot of searches at once. Wait a minute, then go on.");
      const learner = await learnerOf();
      const allowAdult = viewerFor(learner, a.include_adult).mode !== "safe";
      const res = await searchExternal(a.medium, a.query, { allowAdult }).catch(() => null);
      if (!res) return failure("The search didn't answer. Try again in a moment.");
      const shown = res.results.slice(0, a.limit ?? 8);
      // So a key still adds its title if the source stops answering before add_to_list.
      await rememberHits(shown.map((r) => ({ key: sourceKey(r), result: r })));
      return titleResult({
        titles: shown.map((r) => ({
          key: sourceKey(r),
          title: r.title,
          title_native: r.titleNative,
          authors: Array.isArray(r.metadata?.authors) ? r.metadata.authors.slice(0, 3) : undefined,
          medium: typeLabel(r.mediaType),
          year: r.year,
          length: r.totalAmount && r.totalUnit ? `${r.totalAmount} ${r.totalUnit}` : undefined,
          about: r.description?.slice(0, 240),
          in_user_library: learner.profile.ownedKeys.has(`${r.source}:${r.sourceId}`) || undefined,
        })),
        note: res.results.length ? undefined : (res.warning ?? "Nothing found. Try the Japanese title, the author, or fewer words."),
      });
    },
  );

  server.registerTool(
    "create_list",
    {
      title: "Create a list",
      description:
        "Make a new list on immersionlog and fill it, in order. It starts private, so the user can look it over first; pass another visibility only if they asked for it. Pick titles with the recommendation and search tools and pass their keys. Check `not_added` in the answer and sort those out with add_to_list.",
      inputSchema: {
        name: z.string().trim().min(2).max(LIST_TITLE_MAX).describe("What the list is called."),
        description: z.string().trim().max(LIST_DESCRIPTION_MAX).optional(),
        visibility: visibilityArg.describe("private (default): only the user. unlisted: anyone with the link. public: listed on immersionlog."),
        ranked: z.boolean().optional().describe("Number the titles, for a ranking or a path to follow. Default true."),
        tags: z.array(z.string().trim().min(1).max(30)).max(LIST_TAGS_MAX).optional(),
        titles: titlesArg.optional().describe(`Up to ${MAX_TITLES}; add more with add_to_list.`),
        include_adult: adultArg,
      },
      annotations: WRITE,
    },
    async (a) => {
      if (busy()) return failure(SLOW_DOWN);
      const created = await createListFor(db, userId, { title: a.name, description: a.description ?? "", visibility: a.visibility ?? "private", isRanked: a.ranked ?? true, tags: a.tags ?? [] });
      if (!created.ok) return failure(created.error);
      const list = (await own(created.data.slug))!;
      const filled = a.titles ? await add(list, a.titles, a.include_adult) : {};
      await refreshLists(list.slug);
      return titleResult({ created: header(list), edit_url: site(`${listPath(list.slug)}/edit`), ...filled });
    },
  );

  server.registerTool(
    "add_to_list",
    {
      title: "Add titles to a list",
      description: "Put titles at the end of one of the user's own lists, with an optional note each. Titles already on it are left as they are.",
      inputSchema: { slug: slugArg, titles: titlesArg, include_adult: adultArg },
      annotations: WRITE,
    },
    async (a) => {
      if (busy()) return failure(SLOW_DOWN);
      const list = await own(a.slug);
      if (!list) return failure(NOT_YOURS);
      const res = await add(list, a.titles, a.include_adult);
      if (res.error) return failure(res.error);
      await refreshLists(list.slug);
      return titleResult({ list: header(list), ...res });
    },
  );

  server.registerTool(
    "update_list",
    {
      title: "Change a list's details",
      description: "Rename one of the user's own lists or change its description, tags, numbering or who can see it. Only what you pass changes. Make a list unlisted or public only when the user says so.",
      inputSchema: {
        slug: slugArg,
        name: z.string().trim().min(2).max(LIST_TITLE_MAX).optional(),
        description: z.string().trim().max(LIST_DESCRIPTION_MAX).optional(),
        visibility: visibilityArg,
        ranked: z.boolean().optional(),
        tags: z.array(z.string().trim().min(1).max(30)).max(LIST_TAGS_MAX).optional().describe("Replaces all tags."),
      },
      annotations: CHANGES,
    },
    async (a) => {
      if (busy()) return failure(SLOW_DOWN);
      const list = await own(a.slug);
      if (!list) return failure(NOT_YOURS);
      const res = await updateListFor(db, userId, list.id, {
        title: a.name ?? list.title,
        description: a.description ?? list.description ?? "",
        visibility: a.visibility ?? list.visibility,
        isRanked: a.ranked ?? list.isRanked,
        isNsfw: list.isNsfw,
        tags: a.tags ?? list.tags,
      });
      if (!res.ok) return failure(res.error);
      await refreshLists(list.slug);
      const now = (await own(list.slug))!;
      return titleResult({ updated: { ...header(now), description: userText(now.description), ranked: now.isRanked, tags: now.tags } });
    },
  );

  const listRef = z.string().trim().min(1).max(200);
  server.registerTool(
    "arrange_list",
    {
      title: "Reorder a list and edit its notes and sections",
      description:
        "For one of the user's own lists: put titles in a new order and set the notes under them and the section headings above them (a heading starts a section that runs to the next one). Name titles the way you added them: their keys (\"deck:123\", \"vndb:v11\", \"book:google_books:…\"), media_item_ids, or exact titles. No need to call get_community_list first.",
      inputSchema: {
        slug: slugArg,
        order: z.array(listRef).max(500).optional().describe("Titles in the order wanted, as keys, media_item_ids or exact titles. Titles left out keep their order after these."),
        notes: z
          .array(
            z.object({
              title: listRef.optional().describe("A key, media_item_id or exact title."),
              media_item_id: listRef.optional().describe("Older name for `title`."),
              note: z.string().trim().max(LIST_NOTE_MAX).optional().describe("Empty removes the note; left out keeps it."),
              section: z.string().trim().max(LIST_SECTION_MAX).optional().describe('A heading above this title, e.g. "Phase 1". Empty removes it; left out keeps it.'),
            }),
          )
          .max(60)
          .optional(),
      },
      annotations: CHANGES,
    },
    async (a) => {
      if (busy()) return failure(SLOW_DOWN);
      const list = await own(a.slug);
      if (!list) return failure(NOT_YOURS);
      const notes = (a.notes ?? []).map((n) => ({ ref: n.title ?? n.media_item_id ?? "", note: n.note, section: n.section }));
      if (notes.some((n) => !n.ref)) return failure("Each note needs the title it goes under. Nothing was changed.");
      const { found, problems } = await onList(list.id, [...new Set([...(a.order ?? []), ...notes.map((n) => n.ref)])]);
      if (problems.length) return failure(`Nothing was changed. ${problems.slice(0, 10).map((p) => `${p.title}: ${p.reason}`).join(" ")}`);
      const rows = await rowsOf(list.id);
      const rowId = new Map(rows.map((r) => [r.mediaItemId, r.id]));
      if (a.order?.length) {
        const first = [...new Set(a.order.map((ref) => found.get(ref)!))];
        const rest = rows.map((r) => r.mediaItemId).filter((id) => !first.includes(id));
        const res = await reorderFor(db, userId, list.id, [...first, ...rest].map((id) => rowId.get(id)!));
        if (!res.ok) return failure(res.error);
      }
      for (const n of notes) {
        const row = rowId.get(found.get(n.ref)!)!;
        const res = n.note === undefined ? null : await updateNoteFor(db, userId, row, n.note);
        if (res && !res.ok) return failure(res.error);
        const sec = n.section === undefined ? null : await updateSectionFor(db, userId, row, n.section);
        if (sec && !sec.ok) return failure(sec.error);
      }
      await refreshLists(list.slug);
      return titleResult({
        list: header(list),
        reordered: Boolean(a.order?.length),
        notes_set: notes.filter((n) => n.note !== undefined).length,
        sections_set: notes.filter((n) => n.section !== undefined).length,
      });
    },
  );

  server.registerTool(
    "remove_from_list",
    {
      title: "Take titles off a list",
      description: "Remove titles from one of the user's own lists, named by key, media_item_id or exact title. Their library and logged time are not touched. Only when the user asked for it.",
      inputSchema: {
        slug: slugArg,
        titles: z.array(listRef).min(1).max(MAX_TITLES).optional().describe("Keys, media_item_ids or exact titles."),
        media_item_ids: z.array(listRef).min(1).max(MAX_TITLES).optional().describe("Older name for `titles`."),
      },
      annotations: CHANGES,
    },
    async (a) => {
      if (busy()) return failure(SLOW_DOWN);
      const list = await own(a.slug);
      if (!list) return failure(NOT_YOURS);
      const refs = [...(a.titles ?? []), ...(a.media_item_ids ?? [])];
      if (!refs.length) return failure("Name the titles to take off with `titles`.");
      const { found, problems } = await onList(list.id, refs);
      const going = [...new Set(found.values())];
      let left = (await rowsOf(list.id)).length;
      for (const id of going) {
        const res = await removeItemFor(db, userId, list.id, id);
        if (!res.ok) return failure(res.error);
        left = res.data.itemCount;
      }
      await refreshLists(list.slug);
      return titleResult({ list: header(list), removed: going.length, were_not_on_it: problems.length, not_found: problems.length ? problems.slice(0, 10) : undefined, titles_on_list: left });
    },
  );

  server.registerTool(
    "copy_list",
    {
      title: "Copy a list",
      description: "Make a private copy of a community list (or one of the user's own) for the user to change, notes included.",
      inputSchema: { slug: z.string().trim().min(1).max(200), include_adult: adultArg },
      annotations: WRITE,
    },
    async (a) => {
      if (busy()) return failure(SLOW_DOWN);
      const source = await db.query.mediaLists.findFirst({ where: eq(mediaLists.slug, a.slug), columns: { id: true } });
      const res = source && (await cloneListFor(db, { id: userId, mode: viewerFor(await learnerOf(), a.include_adult).mode }, source.id));
      if (!res) return failure("No such list.");
      if (!res.ok) return failure(res.error);
      await refreshLists(res.data.slug);
      const list = (await own(res.data.slug))!;
      return titleResult({ created: header(list), titles_on_list: list.itemCount });
    },
  );

  server.registerTool(
    "plan_titles",
    {
      title: "Add titles to the library as planned",
      description: 'Put titles in the user\'s library with the status "planning". Titles they already have keep their status.',
      inputSchema: { titles: z.array(refArg).min(1).max(MAX_TITLES), include_adult: adultArg },
      annotations: WRITE,
    },
    async (a) => {
      if (busy()) return failure(SLOW_DOWN);
      const learner = await learnerOf();
      const { items, rejected } = await resolveAll(a.titles.map((title) => ({ title })), learner, a.include_adult);
      const have = new Set(learner.entries.map((e) => e.mediaItemId));
      const fresh = [...new Map(items.map((i) => [i.id, i])).values()].filter((i) => !have.has(i.id));
      for (const i of fresh) await ensureEntry(db, userId, i.id, "planning", i.totalUnit ?? MEDIA_TYPE_META[i.type].defaultUnit);
      return titleResult({ planned: fresh.map((i) => i.title), already_in_library: items.filter((i) => have.has(i.id)).map((i) => i.title), not_added: rejected });
    },
  );
}
