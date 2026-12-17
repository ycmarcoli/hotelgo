import type { HotelOffer, Plan } from "~/lib/types";
import { matchesAmenities } from "~/lib/serpapi/config";
export type WatchRules = {
  maxPricePerNight: number;
  minHotelClass: number | null;
  minGuestRating: number | null;
  amenities?: string[];
  freeCancellationOnly?: boolean;
};
export type NewAlert = Pick<
  HotelOffer,
  "propertyToken" | "name" | "hotelClass" | "guestRating" | "link"
> & { price: number; source: string | null; freeCancellation: boolean };
export const REALERT_FACTOR = 0.95;
export function evaluateOffers(
  rules: WatchRules,
  offers: HotelOffer[],
  lastAlerted: Map<string, number>,
) {
  const matches = new Map<string, NewAlert>();
  for (const o of offers) {
    if (
      o.lowestPrice === null ||
      (o.hotelClass ?? 0) < (rules.minHotelClass ?? 0) ||
      (o.guestRating ?? 0) < (rules.minGuestRating ?? 0) ||
      !matchesAmenities(rules.amenities ?? [], o.amenities)
    )
      continue;
    const rate = rules.freeCancellationOnly
      ? o.sources
          .filter((s) => s.freeCancellation && s.price !== null)
          .sort((a, b) => a.price! - b.price!)[0]
      : o.sources.find(
          (s) => s.source === o.bestSource && s.price === o.lowestPrice,
        );
    if (rules.freeCancellationOnly && !rate) continue;
    const price = rate?.price ?? o.lowestPrice;
    const previous = lastAlerted.get(o.propertyToken);
    if (
      price <= 0 ||
      price > rules.maxPricePerNight ||
      (previous !== undefined &&
        Math.round(price * 100) * 100 >
          Math.round(previous * 100) * (REALERT_FACTOR * 100))
    )
      continue;
    const match = matches.get(o.propertyToken);
    if (!match || match.price > price)
      matches.set(o.propertyToken, {
        propertyToken: o.propertyToken,
        name: o.name,
        hotelClass: o.hotelClass,
        guestRating: o.guestRating,
        price,
        source: rate?.source ?? o.bestSource,
        link:
          rate?.link ??
          (rate && rate.source !== o.bestSource
            ? "https://www.google.com/travel/hotels/entity/" +
              encodeURIComponent(o.propertyToken)
            : o.link),
        freeCancellation: rate?.freeCancellation ?? false,
      });
  }
  return [...matches.values()];
}
export function applyNomadGating<T extends NewAlert>(
  plan: Plan,
  freeAlertUsedAt: Date | null,
  alerts: T[],
) {
  const isTeaser = plan === "nomad" && freeAlertUsedAt !== null;
  return {
    alerts: alerts.map((a) => ({ ...a, isTeaser })),
    consumesFreeAlert: plan === "nomad" && !isTeaser && alerts.length > 0,
  };
}
