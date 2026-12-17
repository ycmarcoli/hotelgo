import { test, expect } from "vitest";
import { canCreateWatch } from "~/lib/plans";
// tests/plans.test.ts
test("nomad: one area, no hotels", () => {
  expect(canCreateWatch("nomad", "area", { area: 0, hotel: 0 })).toEqual({
    ok: true,
  });
  expect(canCreateWatch("nomad", "area", { area: 1, hotel: 0 })).toEqual({
    ok: false,
    reason: "limit_reached",
  });
  expect(canCreateWatch("nomad", "hotel", { area: 0, hotel: 0 })).toEqual({
    ok: false,
    reason: "upgrade_required",
  });
});
test("traveler: 5 area, 20 hotel", () => {
  expect(canCreateWatch("traveler", "area", { area: 5, hotel: 0 })).toEqual({
    ok: false,
    reason: "limit_reached",
  });
  expect(canCreateWatch("traveler", "hotel", { area: 0, hotel: 19 })).toEqual({
    ok: true,
  });
});
