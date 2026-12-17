import { test, expect } from "vitest";
import {
  evaluateOffers,
  applyNomadGating,
  type NewAlert,
} from "~/lib/alerts/rules";
import type { HotelOffer } from "~/lib/types";

const offer = (o: Partial<HotelOffer>): HotelOffer => ({
  propertyToken: "t1",
  name: "Courtyard Patong",
  hotelClass: 4,
  guestRating: 4.6,
  reviewCount: 2242,
  lat: null,
  lng: null,
  amenities: [],
  imageUrl: null,
  lowestPrice: 138,
  lowestPriceBeforeTaxes: 120,
  sources: [
    { source: "Agoda", price: 138, freeCancellation: true, link: null },
  ],
  bestSource: "Agoda",
  link: null,
  ...o,
});
const rules = { maxPricePerNight: 150, minHotelClass: 4, minGuestRating: null };
const [a, b] = evaluateOffers(
  rules,
  [offer({}), offer({ propertyToken: "t2" })],
  new Map(),
) as [NewAlert, NewAlert];
test("first time under budget alerts", () =>
  expect(evaluateOffers(rules, [offer({})], new Map())).toHaveLength(1));
test("at budget alerts, over budget does not", () => {
  expect(
    evaluateOffers(rules, [offer({ lowestPrice: 150 })], new Map()),
  ).toHaveLength(1);
  expect(
    evaluateOffers(rules, [offer({ lowestPrice: 151 })], new Map()),
  ).toHaveLength(0);
});
test("re-alert only at 5% below last alerted", () => {
  expect(
    evaluateOffers(
      rules,
      [offer({ lowestPrice: 132 })],
      new Map([["t1", 138]]),
    ),
  ).toHaveLength(0); // 132 > 131.1
  expect(
    evaluateOffers(
      rules,
      [offer({ lowestPrice: 131 })],
      new Map([["t1", 138]]),
    ),
  ).toHaveLength(1);
});
test("null price, null class with min class, low rating are excluded", () => {
  expect(
    evaluateOffers(rules, [offer({ lowestPrice: null })], new Map()),
  ).toHaveLength(0);
  expect(
    evaluateOffers(rules, [offer({ hotelClass: null })], new Map()),
  ).toHaveLength(0);
  expect(
    evaluateOffers(
      { ...rules, minGuestRating: 4.5 },
      [offer({ guestRating: 4.4 })],
      new Map(),
    ),
  ).toHaveLength(0);
});
test("gating: traveler always full", () =>
  expect(applyNomadGating("traveler", null, [a]).alerts[0]!.isTeaser).toBe(
    false,
  ));
test("gating: nomad first alert is full and consumes free alert", () =>
  expect(applyNomadGating("nomad", null, [a, b])).toEqual({
    alerts: [
      { ...a, isTeaser: false },
      { ...b, isTeaser: false },
    ],
    consumesFreeAlert: true,
  }));
test("gating: nomad after free alert gets teasers", () =>
  expect(applyNomadGating("nomad", new Date(), [a]).alerts[0]!.isTeaser).toBe(
    true,
  ));
test("gating: no alerts never consumes free alert", () =>
  expect(applyNomadGating("nomad", null, []).consumesFreeAlert).toBe(false));

test("only offers with a matching cancellable rate count", () => {
  const filter = { ...rules, freeCancellationOnly: true };
  expect(
    evaluateOffers(filter, [offer({ sources: [] })], new Map()),
  ).toHaveLength(0);
  expect(
    evaluateOffers(
      filter,
      [
        offer({
          sources: [
            { source: "X", price: 145, freeCancellation: true, link: null },
          ],
        }),
      ],
      new Map(),
    )[0]?.price,
  ).toBe(145);
});
test("deduplicates properties and handles a 5% drop to the cent", () => {
  const row = offer({ lowestPrice: 94.81 });
  expect(
    evaluateOffers(rules, [row, row], new Map([["t1", 99.8]])),
  ).toHaveLength(1);
});
