export type Plan = "nomad" | "traveler";
export type WatchKind = "area" | "hotel";
export type WatchStatus = "active" | "ended" | "booked" | "paused";

// src/lib/types.ts — shapes other tasks rely on
export type HotelOffer = {
  propertyToken: string;
  name: string;
  hotelClass: number | null;
  guestRating: number | null;
  reviewCount: number | null;
  lat: number | null;
  lng: number | null;
  amenities: string[];
  imageUrl: string | null;
  lowestPrice: number | null; // rate_per_night.extracted_lowest
  lowestPriceBeforeTaxes: number | null; // rate_per_night.extracted_before_taxes_fees
  sources: {
    source: string;
    price: number | null;
    priceBeforeTaxes?: number | null;
    freeCancellation: boolean;
    link: string | null;
  }[];
  bestSource: string | null;
  link: string | null;
};
export type HotelSuggestion = {
  propertyToken: string;
  name: string;
  location: string | null;
  thumbnail: string | null;
};
export type AreaQuery = {
  placeQuery: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  childrenAges: number[];
  maxPricePerNight: number;
  minHotelClass: number | null;
  minGuestRating: number | null;
  amenities: string[];
  freeCancellationOnly: boolean;
};
export type HotelQuery = {
  propertyToken: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  childrenAges: number[];
};
