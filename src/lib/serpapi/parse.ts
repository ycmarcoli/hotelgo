import { z } from "zod";
import type { HotelOffer, HotelSuggestion } from "~/lib/types";

const name = z.string().trim().min(1);
const link = z
  .string()
  .url()
  .regex(/^https?:\/\//i)
  .nullable()
  .catch(null);
const number = z.number().finite().nullable().catch(null);
const price = z.number().finite().positive().nullable().catch(null);
const rate = z
  .object({
    extracted_lowest: price,
    extracted_before_taxes_fees: price,
    extracted_after_taxes_fees: price,
  })
  .nullable()
  .catch(null);

const source = z.object({
  source: name,
  link,
  rate_per_night: rate,
  free_cancellation: z.boolean().catch(false),
});
const property = z.object({
  property_token: name,
  name,
  link,
  hotel_class: z.string().catch(""),
  extracted_hotel_class: number,
  rate_per_night: rate,
  overall_rating: number,
  reviews: number,
  gps_coordinates: z
    .object({ latitude: number, longitude: number })
    .nullable()
    .catch(null),
  amenities: z.array(z.string()).catch([]),
  images: z
    .array(z.object({ thumbnail: link, original_image: link }))
    .catch([]),
  prices: z.array(z.unknown()).catch([]),
});
const envelope = z.object({
  properties: z.array(z.unknown()).catch([]),
  search_parameters: z
    .object({ property_token: name })
    .optional()
    .catch(undefined),
  search_metadata: z
    .object({ google_hotels_url: link })
    .optional()
    .catch(undefined),
});

function nightly(input: z.infer<typeof rate>) {
  return input?.extracted_after_taxes_fees ?? input?.extracted_lowest ?? null;
}

function offer(raw: unknown, fallback: string | null): HotelOffer | null {
  const parsed = property.safeParse(raw);
  if (!parsed.success) return null;
  const p = parsed.data;
  const sources = p.prices
    .flatMap((item) => {
      const parsed = source.safeParse(item);
      if (!parsed.success) return [];
      const s = parsed.data;
      const price = nightly(s.rate_per_night);
      return price === null
        ? []
        : [
            {
              source: s.source,
              price,
              priceBeforeTaxes:
                s.rate_per_night?.extracted_before_taxes_fees ?? null,
              freeCancellation: s.free_cancellation,
              link: s.link,
            },
          ];
    })
    .sort((a, b) => a.price - b.price);
  const quoted = nightly(p.rate_per_night);
  const cheapest = sources[0];
  const best =
    cheapest && (quoted === null || cheapest.price <= quoted) ? cheapest : null;
  const lowestPrice = best?.price ?? quoted;
  if (lowestPrice === null) return null;
  const image = p.images[0];
  const googleHotel =
    "https://www.google.com/travel/hotels/entity/" +
    encodeURIComponent(p.property_token);
  return {
    propertyToken: p.property_token,
    name: p.name,
    hotelClass:
      p.extracted_hotel_class ??
      (Number(/([1-5])[- ]star/i.exec(p.hotel_class)?.[1]) || null),
    guestRating: p.overall_rating,
    reviewCount: p.reviews,
    lat: p.gps_coordinates?.latitude ?? null,
    lng: p.gps_coordinates?.longitude ?? null,
    amenities: p.amenities,
    imageUrl: image?.thumbnail ?? image?.original_image ?? null,
    lowestPrice,
    lowestPriceBeforeTaxes:
      best?.priceBeforeTaxes ??
      (lowestPrice === quoted
        ? (p.rate_per_night?.extracted_before_taxes_fees ?? null)
        : null),
    sources,
    bestSource: best?.source ?? null,
    // An area property's website may not sell the quoted rate.
    link: best?.link ?? fallback ?? (best ? p.link : null) ?? googleHotel,
  };
}

export function parseProperties(json: unknown): HotelOffer[] {
  const result = envelope.safeParse(json);
  if (!result.success) return [];
  return result.data.properties.flatMap((item) => offer(item, null) ?? []);
}

export function parseProperty(
  json: unknown,
  requestedToken?: string,
): HotelOffer | null {
  const result = envelope.safeParse(json);
  if (!result.success || !json || typeof json !== "object") return null;
  const token = result.data.search_parameters?.property_token ?? requestedToken;
  const item = offer(
    { property_token: token, ...json },
    result.data.search_metadata?.google_hotels_url ?? null,
  );
  if (requestedToken && item?.propertyToken !== requestedToken) return null;
  return item;
}

const suggestion = z.object({
  property_token: name,
  value: name,
  location: name.nullable().catch(null),
  thumbnail: link,
});
export function parseSuggestions(json: unknown): HotelSuggestion[] {
  const result = z
    .object({ suggestions: z.array(z.unknown()) })
    .safeParse(json);
  if (!result.success) return [];
  return result.data.suggestions.flatMap((item) => {
    const parsed = suggestion.safeParse(item);
    if (!parsed.success) return [];
    const s = parsed.data;
    return [
      {
        name: s.value,
        propertyToken: s.property_token,
        location: s.location,
        thumbnail: s.thumbnail,
      },
    ];
  });
}
