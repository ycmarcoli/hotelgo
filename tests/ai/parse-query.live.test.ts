import { it, expect } from "vitest";
import { parseSearchQuery } from "~/lib/ai/parse-query";

it.skipIf(!process.env.ANTHROPIC_API_KEY).each([
  [
    "Patong Phuket Jan 20 to 22, 2 adults, 4 star, pool, under $150",
    {
      check_in: "2027-01-20",
      check_out: "2027-01-22",
      min_hotel_class: 4,
      amenities: ["pool"],
      max_price_per_night: { amount: 150 },
      missing: [],
    },
  ],
  [
    "Phuket next month",
    { missing: expect.arrayContaining(["check_in", "check_out"]) as unknown },
  ],
  [
    "Lisbon March 3-6 under $600 total",
    { max_price_per_night: { amount: 200 } },
  ],
  ["Amari Phuket Jan 20-22", { kind: "hotel" }],
  [
    "Tokyo Feb 1-3 near the night market, 2 rooms",
    { unsupported: expect.arrayContaining(["multiple rooms"]) as unknown },
  ],
] as const)(
  "interprets %s",
  async (query, expected) => {
    const result = await parseSearchQuery(query, {
      today: "2026-12-16",
      timezone: "America/Vancouver",
    });
    expect(result).toMatchObject({ ok: true, filter: expected });
  },
  60_000,
);
