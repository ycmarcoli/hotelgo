// Operator-only. Run with node --env-file=.env --import tsx scripts/verify-serpapi.ts
// Uses a disposable database. Never save account JSON, request URLs, or booking
// tracking parameters. At most four search requests, including retries.
import { writeFile } from "node:fs/promises";
import { isNotNull } from "drizzle-orm";
import { createTestDb } from "~/lib/db/test-db";
import { createSerpClient } from "~/lib/serpapi/client";
import { serpapiCalls } from "~/server/db/schema";

const allowed = new Set([
  "properties",
  "suggestions",
  "search_parameters",
  "search_metadata",
  "google_hotels_url",
  "property_token",
  "name",
  "value",
  "location",
  "thumbnail",
  "overall_rating",
  "reviews",
  "hotel_class",
  "extracted_hotel_class",
  "amenities",
  "prices",
  "source",
  "link",
  "free_cancellation",
  "rate_per_night",
  "total_rate",
  "extracted_after_taxes_fees",
  "extracted_before_taxes_fees",
  "extracted_lowest",
  "extracted_display_price",
  "check_in_date",
  "check_out_date",
  "max_price",
  "currency",
  "gl",
  "hl",
  "q",
  "adults",
  "children",
]);

function trimField(key: string, value: unknown): unknown {
  if (key && !/^\d+$/.test(key) && !allowed.has(key)) return undefined;
  if (Array.isArray(value) && key === "prices") return value.slice(0, 5);
  if (typeof value === "string" && /^https?:\/\//i.test(value))
    return new URL(value).origin + "/";
  return value;
}

async function verify(apiKey: string) {
  const db = await createTestDb();
  let count = 0;
  const fixtures = new Map<string, string>();
  let fixture = "area";
  const serp = createSerpClient({
    apiKey,
    db,
    fetchImpl: async (input, init) => {
      if (
        (input instanceof Request ? input.url : input.toString()).includes(
          "/account.json?",
        )
      )
        return fetch(input, init);
      if (count >= 4) return new Response(null, { status: 400 });
      count++;
      const response = await fetch(input, init);
      if (response.ok) {
        const body: unknown = await response.clone().json();
        const saved = JSON.stringify(body, trimField, 2);
        if (saved.includes(apiKey))
          throw new Error("Unexpected key in fixture");
        fixtures.set(fixture, saved + "\n");
      }
      return response;
    },
  });
  try {
    const before = await serp.getAccount();
    if (!before || before.searchesLeft < 4)
      throw new Error("Could not confirm four remaining searches.");
    const stay = {
      checkIn: "2027-01-20",
      checkOut: "2027-01-22",
      adults: 2,
      childrenAges: [],
    };
    const query = {
      ...stay,
      placeQuery: "Patong, Phuket, Thailand",
      maxPricePerNight: 200,
      minHotelClass: null,
      minGuestRating: null,
      amenities: [],
      freeCancellationOnly: false,
    };
    const area = await serp.searchArea(query);
    if (!area.ok || !area.data[0])
      throw new Error("No priced hotels found in Patong.");
    fixture = "hotel";
    const hotel = await serp.checkHotel({
      ...stay,
      propertyToken: area.data[0].propertyToken,
    });
    fixture = "autocomplete";
    const suggestions = await serp.autocompleteHotel("Amari Phuket");
    // Clear only the disposable local cache to test SerpApi's own one-hour cache.
    await db
      .update(serpapiCalls)
      .set({ response: null })
      .where(isNotNull(serpapiCalls.response));
    fixture = "repeat";
    const repeated = await serp.searchArea(query);
    const after = await serp.getAccount();
    console.log({
      searchRequests: count,
      creditsBefore: before.searchesLeft,
      creditsAfter: after?.searchesLeft,
      resetAt: before.resetAt,
      areaHotels: area.data.length,
      detailFound: hotel.ok && !!hotel.data,
      suggestions: suggestions.ok ? suggestions.data.length : 0,
      repeated: repeated.ok,
    });
    for (const [name, data] of fixtures)
      await writeFile("tests/fixtures/serpapi/" + name + ".json", data);
    if (
      !hotel.ok ||
      !hotel.data ||
      !suggestions.ok ||
      !suggestions.data.length ||
      !repeated.ok
    )
      throw new Error(
        "Some responses did not parse. Inspect trimmed fixtures.",
      );
  } finally {
    await db.$client.close();
  }
}

const key = process.env.SERPAPI_API_KEY;
if (!key) throw new Error("Set SERPAPI_API_KEY before running verification.");
await verify(key);
