import { z } from "zod/v4";

export const AMENITIES = [
  "pool",
  "free_wifi",
  "free_breakfast",
  "free_parking",
  "air_conditioning",
  "fitness_center",
  "spa",
  "beach_access",
  "pet_friendly",
  "kid_friendly",
  "restaurant",
  "bar",
  "airport_shuttle",
  "kitchen",
] as const;
export type Amenity = (typeof AMENITIES)[number];

export const WatchFilterSchema = z.strictObject({
  kind: z.enum(["area", "hotel"]),
  place_query: z.string(),
  check_in: z.string(),
  check_out: z.string(),
  adults: z.number(),
  children_ages: z.array(z.number()),
  max_price_per_night: z.strictObject({
    amount: z.number(),
    currency: z.literal("USD"),
  }),
  min_hotel_class: z.literal([2, 3, 4, 5]).nullable(),
  min_guest_rating: z.literal([3.5, 4, 4.5]).nullable(),
  amenities: z.array(z.enum(AMENITIES)),
  free_cancellation_only: z.boolean(),
  missing: z.array(z.string()),
  unsupported: z.array(z.string()),
});
export type WatchFilter = z.infer<typeof WatchFilterSchema>;

export function todayInZone(timezone: string, now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function validateWatchFilter(f: WatchFilter, today: string) {
  const errors = f.missing.map((m) => "missing: " + m);
  if (!f.place_query.trim()) errors.push("place is required");
  if (f.place_query.length > 250)
    errors.push("place must be 250 characters or fewer");
  if (
    !z.iso.date().safeParse(f.check_in).success ||
    !z.iso.date().safeParse(f.check_out).success
  )
    errors.push("enter valid dates");
  else {
    if (f.check_in < today) errors.push("check_in must be today or later");
    if (f.check_out <= f.check_in)
      errors.push("check_out must be after check_in");
    if (Date.parse(f.check_out) - Date.parse(f.check_in) > 30 * 86400000)
      errors.push("stay must be 30 nights or fewer");
  }
  if (!Number.isInteger(f.adults) || f.adults < 1 || f.adults > 6)
    errors.push("adults must be 1-6");
  if (f.children_ages.length > 4) errors.push("at most 4 children");
  if (f.children_ages.some((a) => !Number.isInteger(a) || a < 1 || a > 17))
    errors.push("children ages must be 1-17");
  const amount = f.max_price_per_night.amount;
  if (!(amount > 0)) errors.push("budget must be greater than 0");
  else if (amount > 99999999 || Number(amount.toFixed(2)) !== amount)
    errors.push(
      "enter a nightly budget in dollars and cents up to $99,999,999",
    );
  return errors;
}
