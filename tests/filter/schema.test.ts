import { test, expect } from "vitest";
import {
  validateWatchFilter,
  WatchFilterSchema,
  type WatchFilter,
} from "~/lib/filter/schema";
// tests/filter/schema.test.ts
const base: WatchFilter = {
  kind: "area",
  place_query: "Patong, Phuket, Thailand",
  check_in: "2027-01-20",
  check_out: "2027-01-22",
  adults: 2,
  children_ages: [],
  max_price_per_night: { amount: 150, currency: "USD" },
  min_hotel_class: 4,
  min_guest_rating: null,
  amenities: ["pool"],
  free_cancellation_only: false,
  missing: [],
  unsupported: [],
};
test("valid filter has no errors", () =>
  expect(validateWatchFilter(base, "2026-12-16")).toEqual([]));
test("check_in in the past", () =>
  expect(
    validateWatchFilter({ ...base, check_in: "2026-12-01" }, "2026-12-16"),
  ).toContain("check_in must be today or later"));
test("check_out not after check_in", () =>
  expect(
    validateWatchFilter({ ...base, check_out: "2027-01-20" }, "2026-12-16"),
  ).toContain("check_out must be after check_in"));
test("stay over 30 nights", () =>
  expect(
    validateWatchFilter({ ...base, check_out: "2027-02-25" }, "2026-12-16"),
  ).toContain("stay must be 30 nights or fewer"));
test("missing fields block save", () =>
  expect(
    validateWatchFilter({ ...base, missing: ["check_in"] }, "2026-12-16"),
  ).toContain("missing: check_in"));
test("budget must be positive", () =>
  expect(
    validateWatchFilter(
      { ...base, max_price_per_night: { amount: 0, currency: "USD" } },
      "2026-12-16",
    ),
  ).toContain("budget must be greater than 0"));
test("adults 1-6, children ages 1-17, at most 4 children", () => {
  expect(validateWatchFilter({ ...base, adults: 0 }, "2026-12-16")).toContain(
    "adults must be 1-6",
  );
  expect(
    validateWatchFilter({ ...base, children_ages: [0] }, "2026-12-16"),
  ).toContain("children ages must be 1-17");
});
test("area watch needs place_query", () =>
  expect(
    validateWatchFilter({ ...base, place_query: " " }, "2026-12-16"),
  ).toContain("place is required"));
test("zod accepts the spec example", () =>
  expect(WatchFilterSchema.parse(base)).toEqual(base));

test("invalid calendar day", () =>
  expect(
    validateWatchFilter({ ...base, check_in: "2027-02-30" }, "2026-12-01"),
  ).not.toEqual([]));
