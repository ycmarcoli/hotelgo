import "server-only";

import { z } from "zod";

/**
 * Thin client for SerpApi's Google Hotels engine.
 * Docs: https://serpapi.com/google-hotels-api
 */

const SERPAPI_URL = "https://serpapi.com/search.json";

export type HotelSearchParams = {
  /** Free text, e.g. "hotels in Vancouver" or "Kelowna downtown". */
  query: string;
  /** YYYY-MM-DD */
  checkIn: string;
  /** YYYY-MM-DD */
  checkOut: string;
  adults: number;
  currency: string;
  sort: "relevance" | "price" | "rating" | "reviews";
  maxPrice?: number;
};

export type HotelOffer = {
  /** SerpApi's property token: stable id for a property. */
  id: string;
  name: string;
  type: string | null;
  /** Lowest nightly price, taxes and fees included, in `currency`. */
  pricePerNight: number | null;
  /** Lowest total for the whole stay, in `currency`. */
  totalPrice: number | null;
  /** Google guest rating, out of 5. */
  rating: number | null;
  reviews: number | null;
  hotelClass: number | null;
  latitude: number | null;
  longitude: number | null;
  thumbnail: string | null;
  /** The hotel's own site when Google has it. */
  link: string | null;
  amenities: string[];
  /** Per-site prices, cheapest first, when Google lists them. */
  prices: { source: string; pricePerNight: number }[];
};

export type HotelSearchResult = {
  currency: string;
  hotels: HotelOffer[];
  /** Pass back to get the next page; null on the last page. */
  nextPageToken: string | null;
};

// Lenient on purpose: SerpApi adds and drops fields, and only a few matter here.
const rateSchema = z
  .object({ extracted_lowest: z.number().optional() })
  .partial()
  .optional();

const propertySchema = z
  .object({
    type: z.string().optional(),
    name: z.string(),
    link: z.string().optional(),
    property_token: z.string().optional(),
    gps_coordinates: z
      .object({ latitude: z.number(), longitude: z.number() })
      .optional(),
    rate_per_night: rateSchema,
    total_rate: rateSchema,
    prices: z
      .array(
        z.object({
          source: z.string(),
          rate_per_night: rateSchema,
        }),
      )
      .optional(),
    extracted_hotel_class: z.number().optional(),
    overall_rating: z.number().optional(),
    reviews: z.number().optional(),
    amenities: z.array(z.string()).optional(),
    images: z.array(z.object({ thumbnail: z.string().optional() })).optional(),
  })
  .passthrough();

const responseSchema = z
  .object({
    error: z.string().optional(),
    properties: z.array(z.unknown()).optional(),
    serpapi_pagination: z
      .object({ next_page_token: z.string().optional() })
      .partial()
      .optional(),
  })
  .passthrough();

const SORT_BY: Record<HotelSearchParams["sort"], string | undefined> = {
  relevance: undefined,
  price: "3",
  rating: "8",
  reviews: "13",
};

export class SerpApiError extends Error {}

export async function searchGoogleHotels(
  apiKey: string,
  params: HotelSearchParams,
  pageToken?: string,
): Promise<HotelSearchResult> {
  const url = new URL(SERPAPI_URL);
  const qs = url.searchParams;
  qs.set("engine", "google_hotels");
  qs.set("q", params.query);
  qs.set("check_in_date", params.checkIn);
  qs.set("check_out_date", params.checkOut);
  qs.set("adults", String(params.adults));
  qs.set("currency", params.currency);
  qs.set("hl", "en");
  const sortBy = SORT_BY[params.sort];
  if (sortBy) qs.set("sort_by", sortBy);
  if (params.maxPrice) qs.set("max_price", String(params.maxPrice));
  if (pageToken) qs.set("next_page_token", pageToken);
  qs.set("api_key", apiKey);

  const res = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const body: unknown = await res.json().catch(() => null);
  const parsed = responseSchema.safeParse(body);

  if (!res.ok || !parsed.success || parsed.data.error) {
    const message = parsed.success ? parsed.data.error : undefined;
    // "Google hasn't returned any results" is an empty search, not a failure.
    if (message && /hasn't returned any results/i.test(message)) {
      return { currency: params.currency, hotels: [], nextPageToken: null };
    }
    throw new SerpApiError(
      message ?? `SerpApi request failed with HTTP ${res.status}`,
    );
  }

  const hotels = (parsed.data.properties ?? []).flatMap((raw) => {
    const p = propertySchema.safeParse(raw);
    return p.success ? [toOffer(p.data)] : [];
  });

  return {
    currency: params.currency,
    hotels,
    nextPageToken: parsed.data.serpapi_pagination?.next_page_token ?? null,
  };
}

function toOffer(p: z.infer<typeof propertySchema>): HotelOffer {
  const prices = (p.prices ?? [])
    .flatMap((x) =>
      x.rate_per_night?.extracted_lowest != null
        ? [
            {
              source: x.source,
              pricePerNight: x.rate_per_night.extracted_lowest,
            },
          ]
        : [],
    )
    .sort((a, b) => a.pricePerNight - b.pricePerNight);

  return {
    id: p.property_token ?? p.name,
    name: p.name,
    type: p.type ?? null,
    pricePerNight: p.rate_per_night?.extracted_lowest ?? null,
    totalPrice: p.total_rate?.extracted_lowest ?? null,
    rating: p.overall_rating ?? null,
    reviews: p.reviews ?? null,
    hotelClass: p.extracted_hotel_class ?? null,
    latitude: p.gps_coordinates?.latitude ?? null,
    longitude: p.gps_coordinates?.longitude ?? null,
    thumbnail: p.images?.[0]?.thumbnail ?? null,
    link: p.link ?? null,
    amenities: p.amenities ?? [],
    prices,
  };
}
