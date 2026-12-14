import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { migratedDb } from "./jiten-test-helpers";
import { generateUniqueSlug } from "./media-slug";

let db: Db;
beforeAll(async () => {
  db = await migratedDb();
}, 30_000);

describe("generateUniqueSlug (PGlite)", () => {
  it("generates clean canonical slugs, handles collisions with type/year, and never squats manual items", async () => {

    const first = await generateUniqueSlug(db, {
      title: "Senpai is an Otokonoko",
      titleNative: "先輩はおとこのこ",
      type: "anime",
      year: 2024,
      source: "anilist",
    });
    expect(first).toBe("senpai-is-an-otokonoko");

    await db.insert(schema.mediaItems).values({
      slug: first,
      type: "anime",
      title: "Senpai is an Otokonoko",
      source: "anilist",
      sourceId: "163133",
    });

    const second = await generateUniqueSlug(db, {
      title: "Senpai is an Otokonoko",
      titleNative: "先輩はおとこのこ",
      type: "manga",
      year: 2019,
      source: "anilist",
    });
    expect(second).toBe("senpai-is-an-otokonoko-manga");

    await db.insert(schema.mediaItems).values({
      slug: second,
      type: "manga",
      title: "Senpai is an Otokonoko",
      source: "anilist",
      sourceId: "130000",
    });

    const third = await generateUniqueSlug(db, {
      title: "Senpai is an Otokonoko",
      titleNative: "先輩はおとこのこ",
      type: "manga",
      year: 2025,
      source: "jikan",
    });
    expect(third).toBe("senpai-is-an-otokonoko-2025");

    const jpOnly = await generateUniqueSlug(db, {
      title: "先輩はおとこのこ",
      titleNative: "先輩はおとこのこ",
      type: "anime",
      year: 2024,
      source: "jiten",
    });
    expect(jpOnly).toBe("先輩はおとこのこ");

    const manualSlug = await generateUniqueSlug(db, {
      id: "0381acba-5577-4bc8-8839-1145e70904c1",
      title: "Unique Personal Book",
      type: "book",
      source: "manual",
    });
    expect(manualSlug).toBe("unique-personal-book-0381acba");
  });
});
