import { beforeAll, expect, it, vi } from "vitest";
import {
  createWatchAction,
  lookupHotelAction,
  parseQueryAction,
} from "~/app/watches/actions";
import type { WatchFilter } from "~/lib/filter/schema";
import { db } from "~/lib/db/client";
import { hotelLookups, users, watches } from "~/server/db/schema";
import { requireUser } from "~/lib/session";

const mock = vi.hoisted(() => ({
  lookup: vi.fn(),
  parse: vi.fn(),
  removeCookie: vi.fn(),
}));

vi.mock("~/env", () => ({
  env: { ANTHROPIC_API_KEY: "testing", SERPAPI_API_KEY: "testing" },
}));
vi.mock("next/headers", () => ({
  cookies: () => ({ delete: mock.removeCookie }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error("redirect: " + url);
  },
}));
vi.mock("~/lib/ai/parse-query", () => ({ parseSearchQuery: mock.parse }));
vi.mock("~/lib/serpapi/client", () => ({
  createSerpClient: () => ({ autocompleteHotel: mock.lookup }),
}));
vi.mock("~/lib/session", () => ({ requireUser: vi.fn() }));
vi.mock("~/lib/db/client", async () => {
  const { createTestDb } = await import("~/lib/db/test-db");
  return { db: await createTestDb() };
});

const hotel: WatchFilter = {
  kind: "hotel",
  place_query: "Amari Phuket",
  check_in: "2099-01-20",
  check_out: "2099-01-22",
  adults: 2,
  children_ages: [],
  max_price_per_night: { amount: 150, currency: "USD" },
  min_hotel_class: null,
  min_guest_rating: null,
  amenities: [],
  free_cancellation_only: false,
  missing: [],
  unsupported: [],
};
beforeAll(async () => {
  await db.insert(users).values([
    { email: "nomad@example.com", plan: "nomad" },
    { email: "traveler@example.com", plan: "traveler" },
  ]);
});
async function signIn(plan: "nomad" | "traveler") {
  const user = (await db.select().from(users)).find(
    (row) => row.plan === plan,
  )!;
  vi.mocked(requireUser).mockResolvedValue(user);
}

it("returns a preview without creating a watch or spending a hotel search", async () => {
  await signIn("nomad");
  mock.parse.mockResolvedValue({ ok: true, filter: hotel });
  expect(await parseQueryAction("Amari Phuket", "America/Vancouver")).toEqual({
    ok: true,
    filter: hotel,
  });
  expect(mock.removeCookie).toHaveBeenCalledOnce();
  expect(
    (await db.select().from(users)).find((row) => row.plan === "nomad")
      ?.timezone,
  ).toBe("America/Vancouver");
  expect((await lookupHotelAction(hotel.place_query)).ok).toBe(false);
  expect(mock.lookup).not.toHaveBeenCalled();
  expect(await db.select().from(watches)).toHaveLength(0);
});

it("uses the cached suggestion for the confirmed query and rejects mismatched selections", async () => {
  await signIn("traveler");
  const opts = {
    createdVia: "form",
    propertyToken: "t1",
    hotelName: "stale selection",
  } as const;
  await db
    .insert(hotelLookups)
    .values({
      query: "amari phuket",
      suggestions: [
        {
          name: "Amari Phuket",
          propertyToken: "t1",
          location: "Phuket",
          thumbnail: null,
        },
      ],
    });
  expect(
    (
      await createWatchAction(
        { ...hotel, place_query: "Different hotel" },
        opts,
      )
    ).ok,
  ).toBe(false);
  await expect(createWatchAction(hotel, opts)).rejects.toThrow(
    "redirect: /dashboard",
  );
  expect(await db.select().from(watches)).toMatchObject([
    { hotelName: "Amari Phuket", propertyToken: "t1" },
  ]);
  expect(mock.lookup).not.toHaveBeenCalled();
});
