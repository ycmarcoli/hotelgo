import { eq } from "drizzle-orm";
import type { Db } from "~/lib/db/client";
import type { SerpClient, SerpResult } from "~/lib/serpapi/client";
import type { HotelSuggestion } from "~/lib/types";
import { hotelLookups } from "~/server/db/schema";

export async function cachedSuggestions(db: Db, text: string) {
  const [row] = await db
    .select()
    .from(hotelLookups)
    .where(eq(hotelLookups.query, text.trim().toLowerCase()));
  return row?.suggestions;
}

export async function lookupHotel(
  db: Db,
  serp: Pick<SerpClient, "autocompleteHotel">,
  text: string,
): Promise<SerpResult<HotelSuggestion[]>> {
  const query = text.trim().toLowerCase();
  const cached = await cachedSuggestions(db, query);
  if (cached) return { ok: true, data: cached };
  const result = await serp.autocompleteHotel(text.trim());
  if (result.ok && result.data.length) {
    await db
      .insert(hotelLookups)
      .values({ query, suggestions: result.data })
      .onConflictDoNothing();
  }
  return result;
}
