import { expect, test } from "vitest";
import { matchesAmenities } from "~/lib/serpapi/config";
import { areaParams, hotelParams } from "~/lib/serpapi/params";
const stay = {
  checkIn: "2027-01-20",
  checkOut: "2027-01-22",
  adults: 2,
  childrenAges: [5, 9],
};
const area = {
  ...stay,
  placeQuery: "Patong, Phuket",
  maxPricePerNight: 149.5,
  minHotelClass: 4,
  minGuestRating: 4,
  amenities: ["pool", "airport_shuttle", "free_wifi"],
  freeCancellationOnly: true,
};
test("area filters use provider IDs and USD", () => {
  expect(areaParams(area)).toEqual({
    engine: "google_hotels",
    q: "Patong, Phuket",
    check_in_date: stay.checkIn,
    check_out_date: stay.checkOut,
    adults: "2",
    children: "2",
    children_ages: "5,9",
    currency: "USD",
    gl: "us",
    hl: "en",
    sort_by: "3",
    max_price: "150",
    hotel_class: "4,5",
    rating: "8",
    free_cancellation: "true",
    amenities: "6,35",
  });
});
test.each([
  [3.5, "7"],
  [4, "8"],
  [4.5, "9"],
  [null, undefined],
])("rating %s", (rating, id) => {
  expect(areaParams({ ...area, minGuestRating: rating }).rating).toBe(id);
});
test("hotel query has no area filters or child ages if no children", () => {
  expect(
    hotelParams({ ...stay, propertyToken: "TOKEN", childrenAges: [] }),
  ).toEqual({
    engine: "google_hotels",
    property_token: "TOKEN",
    check_in_date: stay.checkIn,
    check_out_date: stay.checkOut,
    adults: "2",
    children: "0",
    currency: "USD",
    gl: "us",
    hl: "en",
  });
});
test("local checks handle variants, including amenities with no ID", () => {
  expect(
    matchesAmenities(
      ["pool", "kitchen", "airport_shuttle", "free_wifi"],
      [
        "Outdoor pool",
        "Kitchen in some rooms",
        "Airport shuttle",
        "Free Wi-Fi",
      ],
    ),
  ).toBe(true);
  expect(matchesAmenities(["free_wifi"], ["Wi-Fi"])).toBe(false);
});
