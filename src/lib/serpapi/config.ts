// https://serpapi.com/google-hotels-amenities
export const AMENITY_IDS: Readonly<Record<string, number>> = {
  free_parking: 1,
  pool: 6,
  fitness_center: 7,
  restaurant: 8,
  free_breakfast: 9,
  spa: 10,
  beach_access: 11,
  kid_friendly: 12,
  bar: 15,
  pet_friendly: 19,
  free_wifi: 35,
  air_conditioning: 40,
};

// Always prefer the explicit after-tax field. SerpApi's legacy examples
// also use the tax-inclusive amount in extracted_lowest.
export const LOWEST_INCLUDES_TAXES = true;

const aliases: Record<string, RegExp> = {
  pool: /^(indoor |outdoor |heated )?pool$/,
  kitchen: /^(kitchen|kitchenette)( in (some|all) rooms)?$/,
  air_conditioning: /^air condition(ing|ed)$/,
  free_wifi: /^free wi ?fi$/,
  kid_friendly: /^(kid|child) friendly$/,
};

export function matchesAmenities(
  requested: readonly string[],
  returned: readonly string[],
) {
  const labels = returned.map((s) =>
    s
      .trim()
      .toLowerCase()
      .replace(/[-_‐‑]/g, " "),
  );
  return requested.every((key) =>
    labels.some(
      (label) =>
        aliases[key]?.test(label) ?? label === key.replaceAll("_", " "),
    ),
  );
}
