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
import { LIST_VISIBILITIES, mediaListItems, mediaLists } from "@/db/schema";
import { myLists } from "@/lib/list-queries";
import { refreshLists } from "@/lib/list-revalidate";
import { addItemsFor, cloneListFor, createListFor, type List, removeItemFor, reorderFor, updateListFor, updateNoteFor } from "@/lib/list-service";
import { LIST_DESCRIPTION_MAX, LIST_NOTE_MAX, LIST_TAGS_MAX, LIST_TITLE_MAX, listPath } from "@/lib/lists";
import { MEDIA_TYPE_META } from "@/lib/media";
import { ensureEntry, upsertExternalItem } from "@/lib/media-upsert";
import type { McpPrincipal } from "@/lib/oauth";
import { createRateLimiter } from "@/lib/rate-limit";
import { type LookupSource, lookupExternal } from "@/lib/sources";
import { loadLearner, type McpLearner, viewerFor } from "./learner";
import { failure, READ_ONLY, round, titleResult, userText } from "./shared";
import { type Found, resolveTitle, site } from "./titles";

const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
/** Changes what the user wrote or takes titles off: clients that ask before such calls should. */
const CHANGES = { ...WRITE, destructiveHint: true } as const;
const MAX_TITLES = 30;

const limiter = createRateLimiter({ limit: 30, windowMs: 60_000 });
const SLOW_DOWN = "That's a lot of changes at once. Wait a minute, then go on.";

const slugArg = z.string().trim().min(1).max(200).describe("The list's slug, from get_my_lists or create_list.");
const refArg = z.string().trim().min(1).max(200).describe('A `key` from another tool ("deck:123", "vndb:v11"), a media_item_id, or a title. Prefer keys: a name can match several titles.');
const titlesArg = z.array(z.object({ title: refArg, note: z.string().trim().max(LIST_NOTE_MAX).optional().describe("Shown under the title, e.g. why it's here.") })).min(1).max(MAX_TITLES);
const adultArg = z.boolean().optional().describe("Allow 18+ titles. Only when the user asks for them; has no effect unless they also turned them on in immersionlog's settings.");
const visibilityArg = z.enum(LIST_VISIBILITIES).optional();

type TitleInput = { title: string; note?: string };
interface Rejected {
  title: string;
  reason: string;
  did_you_mean?: { key: string; title: string; medium: string }[];
}

const suggestions = (found: Found[] | undefined) => found?.slice(0, 5).map((f) => ({ key: f.item.key, title: f.item.result.title, medium: f.medium }));

/** The shared row for each title, made from its source if nobody added it here yet. */
async function resolveAll(titles: TitleInput[], learner: McpLearner, includeAdult: boolean | undefined) {
  const viewer = viewerFor(learner, includeAdult);
  const items: { id: string; title: string; note?: string; type: keyof typeof MEDIA_TYPE_META; totalUnit: Parameters<typeof ensureEntry>[4] }[] = [];
  const rejected: Rejected[] = [];
  for (const { title: ref, note } of titles) {
    const r = await resolveTitle(ref, learner, viewer);
    if (!r.ok) {
      rejected.push({ title: ref, reason: r.error, did_you_mean: suggestions(r.matches) });
      continue;
    }
    const { media, found } = r.title;
    if (media) {
      if (media.source === "manual") rejected.push({ title: ref, reason: "The user typed this title in by hand; those can't go on a list." });
      else if (media.metadata?.adult === true && viewer.mode === "safe") rejected.push({ title: ref, reason: "An 18+ title; left out unless the user asks for those and turned them on." });
      else items.push({ id: media.id, title: media.title, note, type: media.type, totalUnit: media.totalUnit });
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
    items.push({ id: row.id, title: full.title, note, type: full.mediaType, totalUnit: full.totalUnit ?? null });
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

  async function add(list: List, titles: TitleInput[], includeAdult: boolean | undefined) {
    const { items, rejected } = await resolveAll(titles, await learnerOf(), includeAdult);
    const before = new Set((await rowsOf(list.id)).map((r) => r.mediaItemId));
    if (items.length) {
      const res = await addItemsFor(db, userId, list.id, items.map((i) => i.id), new Map(items.flatMap((i) => (i.note ? [[i.id, i.note] as const] : []))));
      if (!res.ok) return { error: res.error };
    }
    const after = new Set((await rowsOf(list.id)).map((r) => r.mediaItemId));
    const unique = [...new Map(items.map((i) => [i.id, i])).values()];
    return {
      added: unique.filter((i) => after.has(i.id) && !before.has(i.id)).map((i) => i.title),
      already_on_it: unique.filter((i) => before.has(i.id)).map((i) => i.title),
      not_added: [...rejected, ...unique.filter((i) => !after.has(i.id)).map((i) => ({ title: i.title, reason: "The list is full." }))],
      titles_on_list: after.size,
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

  const itemIds = z.array(z.string().uuid());
  server.registerTool(
    "arrange_list",
    {
      title: "Reorder a list and edit its notes",
      description: "For one of the user's own lists: put titles in a new order and set the notes under them. Takes media_item_ids from get_community_list.",
      inputSchema: {
        slug: slugArg,
        order: itemIds.max(500).optional().describe("media_item_ids in the order wanted. Titles left out keep their order after these."),
        notes: z.array(z.object({ media_item_id: z.string().uuid(), note: z.string().trim().max(LIST_NOTE_MAX).describe("Empty removes the note.") })).max(60).optional(),
      },
      annotations: CHANGES,
    },
    async (a) => {
      if (busy()) return failure(SLOW_DOWN);
      const list = await own(a.slug);
      if (!list) return failure(NOT_YOURS);
      const rows = await rowsOf(list.id);
      const rowId = new Map(rows.map((r) => [r.mediaItemId, r.id]));
      const missing = [...new Set([...(a.order ?? []), ...(a.notes ?? []).map((n) => n.media_item_id)])].filter((id) => !rowId.has(id));
      if (missing.length) return failure(`Not on this list: ${missing.slice(0, 10).join(", ")}. Nothing was changed.`);
      if (a.order?.length) {
        const first = [...new Set(a.order)];
        const rest = rows.map((r) => r.mediaItemId).filter((id) => !first.includes(id));
        const res = await reorderFor(db, userId, list.id, [...first, ...rest].map((id) => rowId.get(id)!));
        if (!res.ok) return failure(res.error);
      }
      for (const n of a.notes ?? []) {
        const res = await updateNoteFor(db, userId, rowId.get(n.media_item_id)!, n.note);
        if (!res.ok) return failure(res.error);
      }
      await refreshLists(list.slug);
      return titleResult({ list: header(list), reordered: Boolean(a.order?.length), notes_set: a.notes?.length ?? 0 });
    },
  );

  server.registerTool(
    "remove_from_list",
    {
      title: "Take titles off a list",
      description: "Remove titles from one of the user's own lists. Their library and logged time are not touched. Only when the user asked for it.",
      inputSchema: { slug: slugArg, media_item_ids: itemIds.min(1).max(MAX_TITLES).describe("From get_community_list.") },
      annotations: CHANGES,
    },
    async (a) => {
      if (busy()) return failure(SLOW_DOWN);
      const list = await own(a.slug);
      if (!list) return failure(NOT_YOURS);
      const on = new Set((await rowsOf(list.id)).map((r) => r.mediaItemId));
      const going = [...new Set(a.media_item_ids)].filter((id) => on.has(id));
      let left = on.size;
      for (const id of going) {
        const res = await removeItemFor(db, userId, list.id, id);
        if (!res.ok) return failure(res.error);
        left = res.data.itemCount;
      }
      await refreshLists(list.slug);
      return titleResult({ list: header(list), removed: going.length, were_not_on_it: a.media_item_ids.length - going.length, titles_on_list: left });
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
