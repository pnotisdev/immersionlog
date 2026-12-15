import "server-only";
import { desc, eq } from "drizzle-orm";
import { db as defaultDb, type Db } from "@/db";
import { userSavedFilters } from "@/db/schema";
import { type CatalogMedium, isCatalogMedium } from "@/lib/discover-filters";

export interface SavedFilter {
  id: string;
  name: string;
  medium: CatalogMedium;
  query: string;
}

export async function getSavedFilters(userId: string, database: Db = defaultDb): Promise<SavedFilter[]> {
  const rows = await database.select().from(userSavedFilters).where(eq(userSavedFilters.userId, userId)).orderBy(desc(userSavedFilters.createdAt));
  return rows.flatMap((r) => (isCatalogMedium(r.medium) ? [{ id: r.id, name: r.name, medium: r.medium, query: r.query }] : []));
}
