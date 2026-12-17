import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { env } from "~/env";
import { createTRPCRouter, publicProcedure } from "~/server/api/trpc";
import {
  type HotelSearchResult,
  SerpApiError,
  searchGoogleHotels,
} from "~/server/serpapi/google-hotels";

/**
 * Results stay fresh for a few hours, so repeat searches for the same place and
 * dates don't spend SerpApi credits (the free plan has 250 a month).
 */
const CACHE_TTL_MS = 3 * 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 500;

type CacheEntry = { expires: number; value: Promise<HotelSearchResult> };

// Kept on globalThis so dev hot reloads don't empty it.
const globalForCache = globalThis as unknown as {
  hotelSearchCache: Map<string, CacheEntry> | undefined;
};
const cache = (globalForCache.hotelSearchCache ??= new Map<
  string,
  CacheEntry
>());

function cached(
  key: string,
  load: () => Promise<HotelSearchResult>,
): Promise<HotelSearchResult> {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.expires > now) return hit.value;

  if (cache.size >= CACHE_MAX_ENTRIES) {
    for (const [k, v] of cache) if (v.expires <= now) cache.delete(k);
    // Still full: drop the oldest entries (Map keeps insertion order).
    for (const k of cache.keys()) {
      if (cache.size < CACHE_MAX_ENTRIES) break;
      cache.delete(k);
    }
  }

  // Store the promise itself so identical searches in flight share one request.
  const value = load();
  cache.set(key, { expires: now + CACHE_TTL_MS, value });
  value.catch(() => cache.delete(key)); // never cache failures
  return value;
}

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .refine((d) => !Number.isNaN(Date.parse(d)), "Not a real date");

const DAY_MS = 24 * 60 * 60 * 1000;

const searchInput = z
  .object({
    query: z.string().trim().min(2).max(200),
    checkIn: isoDate,
    checkOut: isoDate,
    adults: z.number().int().min(1).max(10).default(2),
    currency: z
      .string()
      .length(3)
      .transform((c) => c.toUpperCase())
      .default("USD"),
    sort: z.enum(["relevance", "price", "rating", "reviews"]).default("price"),
    maxPrice: z.number().int().positive().optional(),
    pageToken: z.string().optional(),
  })
  .superRefine((v, ctx) => {
    const checkIn = Date.parse(v.checkIn);
    const nights = (Date.parse(v.checkOut) - checkIn) / DAY_MS;
    // A day of slack so "today" works in every time zone.
    if (checkIn < Date.now() - 2 * DAY_MS)
      ctx.addIssue({
        code: "custom",
        path: ["checkIn"],
        message: "Check-in is in the past",
      });
    if (nights < 1)
      ctx.addIssue({
        code: "custom",
        path: ["checkOut"],
        message: "Check-out must be after check-in",
      });
    if (nights > 30)
      ctx.addIssue({
        code: "custom",
        path: ["checkOut"],
        message: "Stays are limited to 30 nights",
      });
  });

export const hotelsRouter = createTRPCRouter({
  /** Live hotel prices from Google Hotels, via SerpApi. */
  search: publicProcedure.input(searchInput).query(async ({ input }) => {
    const apiKey = env.SERPAPI_API_KEY;
    if (!apiKey) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "Hotel search isn't set up: SERPAPI_API_KEY is missing.",
      });
    }

    const { pageToken, ...params } = input;
    const key = JSON.stringify({
      ...params,
      query: params.query.toLowerCase(),
      pageToken,
    });

    try {
      const result = await cached(key, () =>
        searchGoogleHotels(apiKey, params, pageToken),
      );
      if (params.sort !== "price") return result;
      // Google's "lowest price" order is only approximate; make it exact
      // (within this page). Copy so the cached result stays untouched.
      const hotels = [...result.hotels].sort(
        (a, b) => (a.pricePerNight ?? Infinity) - (b.pricePerNight ?? Infinity),
      );
      return { ...result, hotels };
    } catch (err) {
      if (err instanceof SerpApiError) {
        throw new TRPCError({
          code: "BAD_GATEWAY",
          message: `Hotel search failed: ${err.message}`,
          cause: err,
        });
      }
      throw err;
    }
  }),
});
