import type { AreaQuery, HotelQuery } from "~/lib/types";
import { AMENITY_IDS } from "./config";
export const locale = { gl: "us", hl: "en", currency: "USD" };
function stayParams(q: AreaQuery | HotelQuery) {
  return {
    engine: "google_hotels",
    ...locale,
    check_in_date: q.checkIn,
    check_out_date: q.checkOut,
    adults: String(q.adults),
    children: String(q.childrenAges.length),
    ...(q.childrenAges.length
      ? { children_ages: q.childrenAges.join(",") }
      : {}),
  };
}

export function areaParams(q: AreaQuery): Record<string, string> {
  const ids = q.amenities
    .map((amenity) => AMENITY_IDS[amenity])
    .filter((id): id is number => typeof id === "number")
    .sort((a, b) => a - b);
  const params: Record<string, string> = {
    ...stayParams(q),
    q: q.placeQuery.trim(),
    sort_by: "3",
    max_price: String(Math.ceil(q.maxPricePerNight)),
  };
  if (q.minHotelClass != null)
    params.hotel_class = [2, 3, 4, 5]
      .filter((n) => n >= Number(q.minHotelClass))
      .join(",");
  if (q.minGuestRating != null) params.rating = String(q.minGuestRating * 2);
  if (ids.length) params.amenities = ids.join(",");
  if (q.freeCancellationOnly) params.free_cancellation = "true";
  return params;
}

export function hotelParams(q: HotelQuery): Record<string, string> {
  return { ...stayParams(q), property_token: q.propertyToken };
}
