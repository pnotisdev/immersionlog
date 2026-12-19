import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { asc, eq } from "drizzle-orm";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { migratedDb } from "./jiten-test-helpers";
import { exploreLists, getList, listComments, listInsights, listsWithTitle, myListsFor, popularListTags, profileLists, savedLists, sitemapLists } from "./list-queries";
import {
  addCommentFor,
  addItemsFor,
  bulkAddFor,
  cloneListFor,
  createListFor,
  deleteCommentFor,
  deleteListFor,
  planListFor,
  proposeListFor,
  removeItemFor,
  reorderFor,
  toggleBookmarkFor,
  toggleLikeFor,
  updateListFor,
  updateNoteFor,
} from "./list-service";
import { listPlace, type ListInput, sectionRuns, sectionsOf } from "./lists";

let db: Db;
/** Media item ids by name. */
const M: Record<string, string> = {};
const owner = { id: "owner", mode: "safe" } as const;
const safe = { id: "safe", mode: "safe" } as const;
const grown = { id: "grown", mode: "show" } as const;
const admin = { id: "admin", mode: "safe", isAdmin: true } as const;
const anon = { id: null, mode: "safe" } as const;

const row = async (id: string) => (await db.select().from(schema.mediaLists).where(eq(schema.mediaLists.id, id)))[0];
const titles = async (slug: string, viewer: Parameters<typeof getList>[1] = owner) => (await getList(slug, viewer, db))?.items.map((i) => i.title);

async function make(over: Partial<ListInput> = {}, items: string[] = []) {
  const res = await createListFor(db, "owner", { title: "Manga ladder", ...over });
  if (!res.ok) throw new Error(res.error);
  if (items.length) {
    const added = await addItemsFor(db, "owner", res.data.id, items.map((n) => M[n]));
    if (!added.ok) throw new Error(added.error);
  }
  return res.data;
}

beforeAll(async () => {
  db = await migratedDb();
  await db.insert(schema.user).values(
    ["owner", "safe", "grown", "admin", "recluse"].map((id) => ({ id, name: id, email: `${id}@example.com`, username: id, publicProfile: id !== "recluse" })),
  );
  const items = await db
    .insert(schema.mediaItems)
    .values([
      { type: "manga", title: "A", source: "anilist", sourceId: "1", coverUrl: "https://s4.anilist.co/a.jpg", metadata: { jiten: { deckId: 1, difficulty: 1.5, characterCount: 30_000 } } },
      { type: "manga", title: "B", source: "anilist", sourceId: "2", metadata: { jiten: { deckId: 2, difficulty: 2.5, characterCount: 50_000 } } },
      { type: "light_novel", title: "C", source: "anilist", sourceId: "3" },
      { type: "anime", title: "Anime Sub", source: "anilist", sourceId: "4", metadata: { jiten: { deckId: 4, difficulty: 2.0, characterCount: 120_000 } } },
      { type: "visual_novel", title: "Eroge", source: "vndb", sourceId: "v9", coverUrl: "https://t.vndb.org/9.jpg#r18", metadata: { adult: true, explicitCover: false } },
      { type: "manga", title: "By hand", source: "manual", createdBy: "owner" },
    ])
    .returning({ id: schema.mediaItems.id, title: schema.mediaItems.title });
  for (const i of items) M[i.title] = i.id;
}, 60_000);

beforeEach(async () => {
  await db.delete(schema.mediaLists);
  await db.delete(schema.libraryEntries);
});

describe("creating and editing", () => {
  it("normalizes tags and gives same-named lists their own slugs", async () => {
    const a = await make({ title: "Beginner Manga Ladder!", tags: ["Slice of Life", "slice-of-life", " Manga "] });
    const b = await make({ title: "Beginner Manga Ladder!" });
    expect(a.slug).toMatch(/^beginner-manga-ladder-[0-9a-f]{6}$/);
    expect(a.slug).not.toBe(b.slug);
    expect((await row(a.id)).tags).toEqual(["slice-of-life", "manga"]);
    expect((await make({ title: "よつばと！" })).slug).toMatch(/^よつばと-/);
  });

  it("rejects a title that's too short or too long", async () => {
    expect((await createListFor(db, "owner", { title: " x " })).ok).toBe(false);
    expect((await createListFor(db, "owner", { title: "x".repeat(121) })).ok).toBe(false);
  });

  it("lets only the owner change or delete it, and keeps the slug on a rename", async () => {
    const l = await make({}, ["A", "B"]);
    const item = (await getList(l.slug, owner, db))!.items[0];
    for (const res of [
      await updateListFor(db, "safe", l.id, { title: "Mine now" }),
      await deleteListFor(db, "admin", l.id),
      await addItemsFor(db, "safe", l.id, [M.C]),
      await removeItemFor(db, "safe", l.id, M.A),
      await updateNoteFor(db, "safe", item.id, "hi"),
      await reorderFor(db, "safe", l.id, []),
      await bulkAddFor(db, "safe", l.id, {}),
    ])
      expect(res.ok).toBe(false);
    expect(await titles(l.slug)).toEqual(["A", "B"]);
    expect(await updateListFor(db, "owner", l.id, { title: "Renamed" })).toMatchObject({ ok: true, data: { slug: l.slug } });
    expect((await deleteListFor(db, "owner", l.id)).ok).toBe(true);
    expect(await db.$count(schema.mediaListItems)).toBe(0);
  });
});

describe("titles", () => {
  it("appends in order, skips duplicates, refuses hand-typed ones and keeps the count", async () => {
    const l = await make({}, ["A", "B"]);
    expect(await addItemsFor(db, "owner", l.id, [M.B, M.C])).toMatchObject({ ok: true, data: { added: 1, itemCount: 3 } });
    expect((await addItemsFor(db, "owner", l.id, [M["By hand"]])).ok).toBe(false);
    expect(await titles(l.slug)).toEqual(["A", "B", "C"]);
    expect((await row(l.id)).itemCount).toBe(3);
  });

  it("closes the gap when one is removed", async () => {
    const l = await make({}, ["A", "B", "C"]);
    expect(await removeItemFor(db, "owner", l.id, M.A)).toMatchObject({ ok: true, data: { itemCount: 2 } });
    const rows = await db.select().from(schema.mediaListItems).orderBy(asc(schema.mediaListItems.position));
    expect(rows.map((r) => r.position)).toEqual([0, 1]);
  });

  it("reorders only with the complete current set of rows", async () => {
    const l = await make({}, ["A", "B", "C"]);
    const ids = (await getList(l.slug, owner, db))!.items.map((i) => i.id);
    for (const bad of [ids.slice(1), [ids[0], ids[0], ids[1]], [...ids, "00000000-0000-4000-8000-000000000000"]]) expect((await reorderFor(db, "owner", l.id, bad)).ok).toBe(false);
    expect((await reorderFor(db, "owner", l.id, [ids[2], ids[0], ids[1]])).ok).toBe(true);
    expect(await titles(l.slug)).toEqual(["C", "A", "B"]);
    expect((await getList(l.slug, owner, db))!.items.map((i) => i.position)).toEqual([0, 1, 2]);
  });

  it("saves, caps and clears notes", async () => {
    const l = await make({}, ["A"]);
    const { id } = (await getList(l.slug, owner, db))!.items[0];
    await updateNoteFor(db, "owner", id, "  Start here  ");
    expect((await getList(l.slug, owner, db))!.items[0].note).toBe("Start here");
    expect((await updateNoteFor(db, "owner", id, "x".repeat(601))).ok).toBe(false);
    await updateNoteFor(db, "owner", id, "");
    expect((await getList(l.slug, owner, db))!.items[0].note).toBeNull();
  });

  it("fills from the owner's library, best rated first", async () => {
    await db.insert(schema.libraryEntries).values([
      { userId: "owner", mediaItemId: M.A, status: "finished", rating: 8 },
      { userId: "owner", mediaItemId: M.B, status: "finished", rating: 10 },
      { userId: "owner", mediaItemId: M.C, status: "finished", rating: 9 },
      { userId: "owner", mediaItemId: M["By hand"], status: "finished", rating: 10 },
    ]);
    const l = await make();
    expect(await bulkAddFor(db, "owner", l.id, { status: "finished", type: "manga", minRating: 8 })).toMatchObject({ ok: true, data: { added: 2 } });
    expect(await titles(l.slug)).toEqual(["B", "A"]);
    expect((await bulkAddFor(db, "owner", l.id, { status: "dropped" })).ok).toBe(false);
  });

  it("knows which of your lists a title is already on", async () => {
    const on = await make({ title: "On it" }, ["A"]);
    const off = await make({ title: "Not on it" }, ["B"]);
    const mine = await myListsFor("owner", M.A, db);
    expect(Object.fromEntries(mine.map((l) => [l.id, l.has]))).toEqual({ [on.id]: true, [off.id]: false });
  });
});

describe("who sees what", () => {
  it("private lists don't exist for others, admins included", async () => {
    const l = await make({ visibility: "private" }, ["A", "B", "C"]);
    for (const v of [anon, safe, admin]) expect(await getList(l.slug, v, db)).toBeNull();
    expect(await getList(l.slug, owner, db)).toMatchObject({ isOwner: true, indexable: false });
    expect((await toggleLikeFor(db, safe, l.id)).ok).toBe(false);
    expect((await cloneListFor(db, safe, l.id)).ok).toBe(false);
  });

  it("unlisted lists open by link but are never listed or indexed", async () => {
    const l = await make({ visibility: "unlisted", tags: ["quiet"] }, ["A", "B", "C"]);
    expect(await getList(l.slug, anon, db)).toMatchObject({ indexable: false, gated: false });
    expect((await exploreLists(grown, {}, db)).total).toBe(0);
    expect(await popularListTags(grown, 10, db)).toEqual([]);
    expect(await profileLists("owner", owner, db)).toEqual([]);
    expect((await listsWithTitle(M.A, grown, 6, db)).total).toBe(0);
    expect(await sitemapLists(10, db)).toEqual([]);
  });

  it("moderated lists are left to their owner and admins", async () => {
    const l = await make({}, ["A", "B", "C"]);
    await toggleBookmarkFor(db, safe, l.id);
    await db.update(schema.mediaLists).set({ hidden: true }).where(eq(schema.mediaLists.id, l.id));
    expect(await getList(l.slug, safe, db)).toBeNull();
    expect(await getList(l.slug, owner, db)).not.toBeNull();
    expect(await getList(l.slug, admin, db)).toMatchObject({ indexable: false });
    expect((await exploreLists(admin, {}, db)).total).toBe(0);
    expect(await savedLists(safe, db)).toEqual([]);
    expect(await sitemapLists(10, db)).toEqual([]);
  });

  it("a member who turned their profile off takes their lists with them", async () => {
    const res = await createListFor(db, "recluse", { title: "Mine" });
    if (!res.ok) throw new Error();
    await addItemsFor(db, "recluse", res.data.id, [M.A]);
    expect(await getList(res.data.slug, safe, db)).toBeNull();
    expect((await exploreLists(safe, {}, db)).total).toBe(0);
  });
});

describe("18+ lists", () => {
  it("flags itself when an 18+ title is added, and can't be unflagged while it's there", async () => {
    const l = await make({}, ["A", "B"]);
    expect(await addItemsFor(db, "owner", l.id, [M.Eroge])).toMatchObject({ ok: true, data: { isNsfw: true } });
    expect(await updateListFor(db, "owner", l.id, { title: "Still", isNsfw: false })).toMatchObject({ ok: true, data: { isNsfw: true } });
    await removeItemFor(db, "owner", l.id, M.Eroge);
    expect(await updateListFor(db, "owner", l.id, { title: "Clean", isNsfw: false })).toMatchObject({ ok: true, data: { isNsfw: false } });
  });

  it("is listed only for members who turned 18+ titles on, and gated by link for the rest", async () => {
    const l = await make({ tags: ["eroge"] }, ["A", "B", "Eroge"]);
    for (const v of [anon, safe]) {
      expect((await exploreLists(v, {}, db)).total).toBe(0);
      expect(await popularListTags(v, 10, db)).toEqual([]);
      expect((await listsWithTitle(M.A, v, 6, db)).total).toBe(0);
      expect(await getList(l.slug, v, db)).toMatchObject({ gated: true, items: [], indexable: false });
    }
    // "show" without an account is still a visitor.
    expect((await exploreLists({ id: null, mode: "show" }, {}, db)).total).toBe(0);
    expect((await exploreLists(grown, {}, db)).total).toBe(1);
    expect(await titles(l.slug, grown)).toEqual(["A", "B", "Eroge"]);
    expect((await toggleLikeFor(db, safe, l.id)).ok).toBe(false);
    expect(await sitemapLists(10, db)).toEqual([]);
  });

  it("stays hidden when a title turned 18+ after it was added, even with the flag still off", async () => {
    const l = await make({}, ["A", "B", "Eroge"]);
    await db.update(schema.mediaLists).set({ isNsfw: false }).where(eq(schema.mediaLists.id, l.id));
    expect((await exploreLists(anon, {}, db)).total).toBe(0);
    expect(await sitemapLists(10, db)).toEqual([]);
    expect(await getList(l.slug, anon, db)).toMatchObject({ gated: true, items: [], indexable: false });
  });
});

describe("likes, saves and comments", () => {
  it("toggles and recounts", async () => {
    const l = await make({}, ["A"]);
    expect(await toggleLikeFor(db, safe, l.id)).toMatchObject({ ok: true, data: { on: true, count: 1 } });
    expect(await toggleLikeFor(db, grown, l.id)).toMatchObject({ data: { on: true, count: 2 } });
    expect(await toggleLikeFor(db, safe, l.id)).toMatchObject({ data: { on: false, count: 1 } });
    expect(await toggleBookmarkFor(db, safe, l.id)).toMatchObject({ data: { on: true, count: 1 } });
    expect(await row(l.id)).toMatchObject({ likeCount: 1, bookmarkCount: 1 });
    expect((await savedLists(safe, db)).map((s) => s.id)).toEqual([l.id]);
    expect(await getList(l.slug, safe, db)).toMatchObject({ liked: false, bookmarked: true });
  });

  it("threads replies one level deep and deletes them with their parent", async () => {
    const l = await make({}, ["A"]);
    const top = await addCommentFor(db, safe, l.id, { body: "Nice", hasSpoiler: true });
    if (!top.ok) throw new Error();
    const reply = await addCommentFor(db, owner, l.id, { body: "Thanks", parentId: top.data.id });
    if (!reply.ok) throw new Error();
    const nested = await addCommentFor(db, safe, l.id, { body: "np", parentId: reply.data.id });
    expect(nested).toMatchObject({ ok: true, data: { parentId: top.data.id } });
    expect((await listComments(l.id, db)).map((c) => [c.body, c.hasSpoiler])).toEqual([["Nice", true], ["Thanks", false], ["np", false]]);
    expect((await exploreLists(anon, {}, db)).lists[0].commentCount).toBe(3);

    expect((await deleteCommentFor(db, grown, top.data.id)).ok).toBe(false);
    expect((await deleteCommentFor(db, owner, top.data.id)).ok).toBe(true);
    expect(await listComments(l.id, db)).toEqual([]);
    expect((await addCommentFor(db, safe, l.id, { body: " " })).ok).toBe(false);
    expect((await addCommentFor(db, safe, l.id, { body: "x".repeat(1501) })).ok).toBe(false);
  });

  it("lets authors and admins delete a comment", async () => {
    const l = await make({}, ["A"]);
    for (const who of [safe, admin]) {
      const c = await addCommentFor(db, safe, l.id, { body: "hm" });
      if (!c.ok) throw new Error();
      expect((await deleteCommentFor(db, who, c.data.id)).ok).toBe(true);
    }
  });
});

describe("using someone else's list", () => {
  it("plans what isn't in the library and leaves the rest alone", async () => {
    const l = await make({}, ["A", "B", "C"]);
    await db.insert(schema.libraryEntries).values({ userId: "safe", mediaItemId: M.A, status: "finished" });
    expect(await planListFor(db, safe, l.id)).toEqual({ ok: true, data: { added: 2, remaining: 0 } });
    const entries = await db.select().from(schema.libraryEntries).where(eq(schema.libraryEntries.userId, "safe"));
    expect(Object.fromEntries(entries.map((e) => [e.mediaItemId, e.status]))).toEqual({ [M.A]: "finished", [M.B]: "planning", [M.C]: "planning" });
    expect(await planListFor(db, safe, l.id)).toMatchObject({ data: { added: 0 } });
  });

  it("takes at most fifty at a time", async () => {
    const many = await db
      .insert(schema.mediaItems)
      .values(Array.from({ length: 60 }, (_, i) => ({ type: "manga" as const, title: `Many ${i}`, source: "anilist" as const, sourceId: `9${i}` })))
      .returning({ id: schema.mediaItems.id });
    const l = await make();
    await addItemsFor(db, "owner", l.id, many.map((m) => m.id));
    expect(await planListFor(db, safe, l.id)).toEqual({ ok: true, data: { added: 50, remaining: 10 } });
    expect(await planListFor(db, safe, l.id)).toEqual({ ok: true, data: { added: 10, remaining: 0 } });
  });

  it("clones into a private copy with the notes", async () => {
    const l = await make({ title: "Source", tags: ["manga"] }, ["B", "A"]);
    await updateNoteFor(db, "owner", (await getList(l.slug, owner, db))!.items[0].id, "First");
    const copy = await cloneListFor(db, safe, l.id);
    if (!copy.ok) throw new Error();
    const mine = (await getList(copy.data.slug, safe, db))!;
    expect(mine.list).toMatchObject({ userId: "safe", visibility: "private", title: "Source", itemCount: 2, likeCount: 0 });
    expect(mine.items.map((i) => [i.title, i.note])).toEqual([["B", "First"], ["A", null]]);
  });

  it("turns a list into club proposals once, for members only, and never an 18+ one", async () => {
    const [club] = await db.insert(schema.clubs).values({ name: "Club", joinCode: "X", ownerId: "owner" }).returning();
    await db.insert(schema.clubMembers).values({ clubId: club.id, userId: "owner", role: "owner" });
    const l = await make({}, ["A", "B"]);
    expect((await proposeListFor(db, safe, club.id, l.id)).ok).toBe(false);
    expect(await proposeListFor(db, owner, club.id, l.id)).toMatchObject({ ok: true, data: { added: 2 } });
    expect(await proposeListFor(db, owner, club.id, l.id)).toMatchObject({ ok: true, data: { added: 0 } });
    const adult = await make({}, ["Eroge"]);
    expect((await proposeListFor(db, owner, club.id, adult.id)).ok).toBe(false);
  });
});

describe("directory and insights", () => {
  it("filters by medium, level, tag and text, and sorts", async () => {
    const manga = await make({ title: "Easy manga", tags: ["beginner"] }, ["A"]);
    const mixed = await make({ title: "Mixed bag" }, ["B", "C"]);
    await make({ title: "Nothing on it yet" });
    await toggleLikeFor(db, safe, mixed.id);
    const ids = async (o: Parameters<typeof exploreLists>[1]) => (await exploreLists(anon, o, db)).lists.map((x) => x.id);
    expect(await ids({})).toEqual([mixed.id, manga.id]);
    expect(await ids({ medium: "manga" })).toEqual([manga.id]);
    expect(await ids({ medium: "mixed" })).toEqual([mixed.id]);
    expect(await ids({ band: "beginner" })).toEqual([manga.id]);
    expect(await ids({ band: "intermediate" })).toEqual([mixed.id]);
    expect(await ids({ tag: "beginner" })).toEqual([manga.id]);
    expect(await ids({ q: "EASY" })).toEqual([manga.id]);
    expect(await ids({ q: "%" })).toEqual([]);
    expect(await ids({ sort: "items" })).toEqual([mixed.id, manga.id]);
  });

  it("adds up difficulty, characters and the viewer's progress", async () => {
    await db.insert(schema.libraryEntries).values([
      { userId: "safe", mediaItemId: M.A, status: "finished" },
      { userId: "safe", mediaItemId: M.B, status: "paused" },
    ]);
    const l = await make({}, ["A", "B", "C", "Anime Sub"]);
    const insights = listInsights((await getList(l.slug, safe, db))!.items);
    expect(insights).toMatchObject({
      mix: [{ type: "manga", count: 2 }, { type: "light_novel", count: 1 }, { type: "anime", count: 1 }],
      difficulty: { median: 2, min: 1.5, max: 2.5, scored: 3 },
      characters: 200_000,
      counted: 3,
      readingCharacters: 80_000,
      readingCounted: 2,
      progress: { finished: 1, active: 1, planning: 0, none: 2 },
    });
  });
});

describe("listPlace", () => {
  const it3 = (statuses: (string | null)[]) => statuses.map((status, position) => ({ position, status, id: String(position) }));
  it("has no next title until something is started", () => {
    expect(listPlace(it3([null, "planning", null])).nextUp).toBeNull();
  });
  it("points past the furthest started title and lists what's in progress", () => {
    const place = listPlace(it3(["finished", "active", null, "finished", "planning", null]));
    expect(place.current.map((i) => i.id)).toEqual(["1"]);
    expect(place.nextUp?.id).toBe("4");
  });
  it("falls back to an earlier gap once the end is reached", () => {
    expect(listPlace(it3(["finished", null, "finished"])).nextUp?.id).toBe("1");
    expect(listPlace(it3(["finished", "dropped"])).nextUp).toBeNull();
  });
});

describe("sections", () => {
  const items = [
    { id: "a", section: null },
    { id: "b", section: "Phase 1" },
    { id: "c", section: null },
    { id: "d", section: " Phase 2 " },
    { id: "e", section: "" },
  ];

  it("runs each heading to the next one", () => {
    expect([...sectionsOf(items)]).toEqual([
      ["a", null],
      ["b", "Phase 1"],
      ["c", "Phase 1"],
      ["d", "Phase 2"],
      ["e", "Phase 2"],
    ]);
    expect(sectionRuns(items, sectionsOf(items)).map((r) => [r.heading, r.items.map((i) => i.id).join("")])).toEqual([
      [null, "a"],
      ["Phase 1", "bc"],
      ["Phase 2", "de"],
    ]);
  });

  it("repeats a heading over a filtered or later page that starts mid-section", () => {
    const shown = items.filter((i) => i.id === "c" || i.id === "e");
    expect(sectionRuns(shown, sectionsOf(items)).map((r) => r.heading)).toEqual(["Phase 1", "Phase 2"]);
  });
});
