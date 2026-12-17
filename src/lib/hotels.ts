export type Hotel = {
  id: string;
  name: string;
  area: string;
  distanceMi: number;
  pricePerNight: number;
  /** Second-lowest price found across the booking sites we compared. */
  nextBestPrice: number;
  sitesCompared: number;
  rating: number;
  dealUrl: string;
};

export type SortKey = "price" | "distance" | "rating";

export const SORT_OPTIONS: { key: SortKey; label: string; phrase: string }[] = [
  { key: "price", label: "Cheapest", phrase: "lowest price" },
  { key: "distance", label: "Closest", phrase: "distance" },
  { key: "rating", label: "Top rated", phrase: "guest rating" },
];

export const DEFAULT_QUERY = "Cheapest hotel near me";

export const SEARCH_SUGGESTIONS = [
  "Under $100 tonight",
  "Pet-friendly this weekend",
  "Free cancellation, 2 nights",
  "Walkable to downtown",
];

// Placeholder data until real price sources are connected.
export const SAMPLE_HOTELS: Hotel[] = [
  {
    id: "linden",
    name: "The Linden",
    area: "Old Town",
    distanceMi: 0.4,
    pricePerNight: 79,
    nextBestPrice: 94,
    sitesCompared: 6,
    rating: 8.6,
    dealUrl: "#",
  },
  {
    id: "harbor-inn",
    name: "Harbor Inn",
    area: "Waterfront",
    distanceMi: 1.1,
    pricePerNight: 92,
    nextBestPrice: 101,
    sitesCompared: 5,
    rating: 8.1,
    dealUrl: "#",
  },
  {
    id: "union-lofts",
    name: "Union Lofts",
    area: "Station District",
    distanceMi: 0.6,
    pricePerNight: 104,
    nextBestPrice: 127,
    sitesCompared: 7,
    rating: 9.0,
    dealUrl: "#",
  },
  {
    id: "maple-court",
    name: "Maple Court",
    area: "Midtown",
    distanceMi: 0.8,
    pricePerNight: 118,
    nextBestPrice: 129,
    sitesCompared: 4,
    rating: 7.9,
    dealUrl: "#",
  },
  {
    id: "parkside",
    name: "Parkside Hotel",
    area: "Riverside Park",
    distanceMi: 2.3,
    pricePerNight: 131,
    nextBestPrice: 158,
    sitesCompared: 6,
    rating: 8.8,
    dealUrl: "#",
  },
  {
    id: "northgate",
    name: "Northgate Suites",
    area: "Northgate",
    distanceMi: 1.7,
    pricePerNight: 149,
    nextBestPrice: 163,
    sitesCompared: 5,
    rating: 9.2,
    dealUrl: "#",
  },
];

const comparators: Record<SortKey, (a: Hotel, b: Hotel) => number> = {
  price: (a, b) => a.pricePerNight - b.pricePerNight,
  distance: (a, b) => a.distanceMi - b.distanceMi,
  rating: (a, b) => b.rating - a.rating,
};

export function sortHotels(hotels: Hotel[], key: SortKey): Hotel[] {
  return [...hotels].sort(comparators[key]);
}

export type ParsedQuery = { sort: SortKey; maxPrice: number | null };

/**
 * Pulls the parts of a plain-language search we can act on today:
 * a price cap ("under $100") and what to sort by. Everything else
 * falls back to cheapest first.
 */
export function parseQuery(query: string): ParsedQuery {
  const text = query.toLowerCase();
  const cap = /(?:under|below|less than|max|up to)\s*\$?\s*(\d+)/.exec(text);
  const maxPrice = cap?.[1] ? Number(cap[1]) : null;

  let sort: SortKey = "price";
  if (/\b(closest|nearest|walk(?:able|ing)?)\b/.test(text)) sort = "distance";
  else if (/\b(best|top|highest)[- ]?rated\b|\bbest reviewed\b/.test(text))
    sort = "rating";

  return { sort, maxPrice };
}

export type HotelBadge = {
  kind: "cheapest" | "closest" | "savings";
  label: string;
};

export function getBadge(hotel: Hotel, shown: Hotel[]): HotelBadge {
  const cheapest = Math.min(...shown.map((h) => h.pricePerNight));
  const closest = Math.min(...shown.map((h) => h.distanceMi));
  if (hotel.pricePerNight === cheapest)
    return { kind: "cheapest", label: "Cheapest nearby" };
  if (hotel.distanceMi === closest)
    return { kind: "closest", label: "Closest to you" };
  return {
    kind: "savings",
    label: `Save $${hotel.nextBestPrice - hotel.pricePerNight}`,
  };
}
