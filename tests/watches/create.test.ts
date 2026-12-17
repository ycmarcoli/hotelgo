import { eq } from "drizzle-orm";
import { beforeAll, expect, it } from "vitest";
import type { Db } from "~/lib/db/client";
import { createTestDb } from "~/lib/db/test-db";
import type { WatchFilter } from "~/lib/filter/schema";
import { createWatch } from "~/lib/watches/create";
import { users, watches } from "~/server/db/schema";

const area: WatchFilter = {
  kind: "area",
  place_query: "Patong, Phuket",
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
const hotel: WatchFilter = {
  ...area,
  kind: "hotel",
  place_query: "Amari Phuket",
  amenities: [],
  min_hotel_class: null,
};
const opts = { createdVia: "ai" } as const;
const today = "2026-12-16";
let db: Db;
beforeAll(async () => {
  db = await createTestDb();
});
async function makeUser(plan: "nomad" | "traveler" = "nomad") {
  const [user] = await db
    .insert(users)
    .values({ email: crypto.randomUUID() + "@example.com", plan })
    .returning();
  return user!;
}

it("requires missing fields to be resolved and validates dates before insertion", async () => {
  const user = await makeUser();
  expect(
    await createWatch(
      db,
      user,
      { ...area, missing: ["check_in"] },
      opts,
      today,
    ),
  ).toMatchObject({ ok: false, errors: ["missing: check_in"] });
  expect(
    (
      await createWatch(
        db,
        user,
        { ...area, check_in: "2026-12-11" },
        opts,
        today,
      )
    ).ok,
  ).toBe(false);
  expect(
    await db.select().from(watches).where(eq(watches.userId, user.id)),
  ).toHaveLength(0);
});
it("enforces active area limits under concurrent saves, freeing a slot on end", async () => {
  const user = await makeUser();
  const results = await Promise.all(
    [1, 2].map(() => createWatch(db, user, area, opts, today)),
  );
  expect(results).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ ok: true }),
      expect.objectContaining({ ok: false, reason: "limit_reached" }),
    ]),
  );
  const rows = await db
    .select()
    .from(watches)
    .where(eq(watches.userId, user.id));
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    kind: "area",
    status: "active",
    createdVia: "ai",
    amenities: ["pool"],
    maxPricePerNight: 150,
  });
  await db
    .update(watches)
    .set({ status: "ended" })
    .where(eq(watches.userId, user.id));
  expect((await createWatch(db, user, area, opts, today)).ok).toBe(true);
});
it("checks the current plan and requires a hotel selection", async () => {
  const user = await makeUser();
  expect(
    await createWatch(db, { ...user, plan: "traveler" }, hotel, opts, today),
  ).toMatchObject({ ok: false, reason: "upgrade_required" });
  const traveler = await makeUser("traveler");
  expect(await createWatch(db, traveler, hotel, opts, today)).toMatchObject({
    ok: false,
    errors: ["hotel must be selected"],
  });
  expect(
    (
      await createWatch(
        db,
        traveler,
        hotel,
        { ...opts, hotelName: "Amari", propertyToken: "t1" },
        today,
      )
    ).ok,
  ).toBe(true);
});
