import { expect, test } from "vitest";
import {
  parseProperties,
  parseProperty,
  parseSuggestions,
} from "~/lib/serpapi/parse";
import area from "../fixtures/serpapi/area.json";
import hotel from "../fixtures/serpapi/hotel.json";
import autocomplete from "../fixtures/serpapi/autocomplete.json";

const property = {
  name: "Palm",
  property_token: "x",
  rate_per_night: { extracted_lowest: 138 },
};
test("area and detail responses identify a hotel with a nightly price", () => {
  for (const offer of [parseProperties(area)[0], parseProperty(hotel)]) {
    expect(offer).toMatchObject({
      propertyToken: expect.any(String) as unknown,
      name: expect.any(String) as unknown,
      lowestPrice: expect.any(Number) as unknown,
    });
  }
});
test("suggestions require a usable property token", () => {
  expect(parseSuggestions(autocomplete)).toEqual([]);
  expect(
    parseSuggestions({
      suggestions: [{ value: "Amari Phuket", property_token: "amari" }],
    }),
  ).toMatchObject([{ propertyToken: "amari", name: "Amari Phuket" }]);
  expect(
    parseSuggestions({ suggestions: [{ value: "generic term" }] }),
  ).toEqual([]);
});
test("Patong live results use the inclusive rate and detail booking site", () => {
  expect(parseProperties(area)[0]).toMatchObject({
    lowestPrice: 16,
    lowestPriceBeforeTaxes: 15,
  });
  expect(parseProperty(hotel)).toMatchObject({
    bestSource: "Booking.com",
    lowestPrice: 16,
    link: "https://www.google.com/",
  });
});
test("missing data, invalid rates and priceless properties are skipped", () => {
  for (const body of [
    {},
    null,
    {
      properties: [
        null,
        { name: "X", property_token: "t" },
        { ...property, rate_per_night: { extracted_lowest: 0 } },
      ],
    },
  ])
    expect(parseProperties(body)).toEqual([]);
});
test("hotel class and explicit inclusive rates", () => {
  expect(
    parseProperty({ ...property, hotel_class: "4-star hotel" })?.hotelClass,
  ).toBe(4);
  expect(
    parseProperty({
      ...property,
      extracted_hotel_class: 4,
      rate_per_night: {
        extracted_lowest: 99,
        extracted_after_taxes_fees: 120,
        extracted_before_taxes_fees: 99,
      },
    }),
  ).toMatchObject({
    hotelClass: 4,
    lowestPrice: 120,
    lowestPriceBeforeTaxes: 99,
  });
});
test("cheapest source wins and unsafe links are never returned", () => {
  const prices = [
    { source: "expensive", rate_per_night: { extracted_lowest: 153 } },
    {
      source: "better",
      rate_per_night: { extracted_lowest: 138 },
      link: "javascript:hello",
      free_cancellation: true,
    },
  ];
  expect(
    parseProperty({ ...property, prices, link: "https://example.test/" }),
  ).toMatchObject({
    bestSource: "better",
    link: "https://example.test/",
    sources: [
      { source: "better", link: null, freeCancellation: true },
      { source: "expensive" },
    ],
  });
});
test("a higher site price is not attributed to a lower quote", () => {
  expect(
    parseProperty({
      ...property,
      prices: [{ source: "costly", rate_per_night: { extracted_lowest: 148 } }],
    }),
  ).toMatchObject({ bestSource: null, lowestPrice: 138 });
});
