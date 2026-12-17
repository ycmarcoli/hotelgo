import { test, expect } from "vitest";
import { renderAlertEmail, watchLabel } from "~/lib/email/render";
import {
  signUnsubscribeToken,
  verifyUnsubscribeToken,
} from "~/lib/email/unsubscribe";
import { LOWEST_INCLUDES_TAXES } from "~/lib/serpapi/config";
const user = { id: "u", email: "a@example.org" };
const full = {
  name: "Courtyard Patong",
  price: 138,
  hotelClass: 4,
  guestRating: 4.5,
  source: "Agoda",
  freeCancellation: true,
  isTeaser: false,
  link: "https://example.org/book",
};
const fullGroup = {
  watchId: "w",
  label: "Patong, Phuket · Jan 20–22 · under $150",
  alerts: [full],
};
const teaserGroupOf2 = {
  ...fullGroup,
  alerts: [
    { ...full, isTeaser: true },
    { ...full, isTeaser: true },
  ],
};

test("full alert shows hotel, price label, source, link", () => {
  const { html, text, subject } = renderAlertEmail({
    appUrl: "https://app.test",
    user,
    groups: [fullGroup],
  });
  expect(html).toContain("https://example.org/book");
  expect(text).toContain("Courtyard Patong");
  expect(text).toContain("$138");
  expect(text).toContain(
    LOWEST_INCLUDES_TAXES
      ? "per night, incl. taxes & fees"
      : "per night, before taxes & fees",
  );
  expect(text).toContain("Agoda");
  expect(text).toContain("Free cancellation");
  expect(subject).toBe("1 hotel dropped under your budget");
});
test("teaser hides names and prices and links to /upgrade", () => {
  const { text, html } = renderAlertEmail({
    appUrl: "https://app.test",
    user,
    groups: [teaserGroupOf2],
  });
  expect(text).toContain(
    "2 more hotels in Patong, Phuket dropped under $150. Upgrade to Traveler to see them.",
  );
  expect(text).not.toContain("Courtyard");
  expect(html).toContain("https://app.test/upgrade");
});
test("every email has global and per-watch unsubscribe links", () => {
  const { text } = renderAlertEmail({
    appUrl: "https://app.test",
    user,
    groups: [fullGroup],
  });
  const tokens = Array.from(text.matchAll(/unsubscribe\?token=(\S+)/g), (m) =>
    verifyUnsubscribeToken(m[1]!, process.env.AUTH_SECRET!),
  );
  expect(tokens).toEqual([
    { userId: "u", watchId: "w" },
    { userId: "u", watchId: null },
  ]);
});
test("watchLabel formats dates and budget", () =>
  expect(
    watchLabel({
      kind: "area",
      placeQuery: "Patong, Phuket",
      hotelName: null,
      checkIn: "2027-01-20",
      checkOut: "2027-01-22",
      maxPricePerNight: 150,
    }),
  ).toBe("Patong, Phuket · Jan 20–22 · under $150"));
test("tampered unsubscribe token is rejected", () => {
  const token = signUnsubscribeToken({ userId: "u", watchId: "w" }, "secret");
  expect(verifyUnsubscribeToken("A" + token.slice(1), "secret")).toBeNull();
  expect(verifyUnsubscribeToken(token, "bad")).toBeNull();
});

test("HTML is escaped and unsafe links are omitted", () => {
  const { html } = renderAlertEmail({
    appUrl: "https://app.test",
    user,
    groups: [
      {
        ...fullGroup,
        alerts: [{ ...full, name: "<img>", link: "javascript:test" }],
      },
    ],
  });
  expect(html).not.toContain("<img>");
  expect(html).not.toContain("javascript:");
});
