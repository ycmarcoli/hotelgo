import { afterAll, beforeEach, beforeAll, test, expect } from "vitest";
import { createTestDb } from "~/lib/db/test-db";
import {
  alerts,
  users,
  watches,
  priceChecks,
  hotels,
} from "~/server/db/schema";
import { getDashboard } from "~/lib/dashboard/queries";
import {
  applyUnsubscribe,
  markBooked,
  deleteWatch,
  watchThisHotel,
} from "~/lib/watches/manage";
import { eq, sql } from "drizzle-orm";

let db: Awaited<ReturnType<typeof createTestDb>>;
const stay = {
  checkIn: "2099-02-14",
  checkOut: "2099-02-16",
  adults: 3,
  childrenAges: [5],
};
const user = { id: "a", plan: "nomad" as const };
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db.$client.close();
});
beforeEach(async () => {
  await db.execute(
    sql`truncate hotelgo_user,hotelgo_price_check,hotelgo_hotel cascade`,
  );
  await db.insert(users).values({ ...user, email: "a@example.test" });
  await db
    .insert(watches)
    .values({
      ...stay,
      id: "w",
      userId: "a",
      placeQuery: "Patong",
      maxPricePerNight: 142,
      kind: "area",
    });
  await db
    .insert(hotels)
    .values({ propertyToken: "token", name: "Secret Resort" });
  await db
    .insert(alerts)
    .values({
      id: "alert",
      watchId: "w",
      propertyToken: "token",
      price: 130,
      source: "Booking",
      link: "https://example.test/hotel",
      isTeaser: true,
    });
});
test("teasers hide every detail until a paid plan is active", async () => {
  const dashboard = await getDashboard(db, "a");
  expect(dashboard.watches[0]?.alerts[0]).toMatchObject({
    hidden: true,
    name: null,
    price: null,
    link: null,
    source: null,
    propertyToken: null,
  });
  expect(JSON.stringify(dashboard)).not.toContain("Secret Resort");
  await db.update(users).set({ plan: "traveler" }).where(eq(users.id, "a"));
  expect((await getDashboard(db, "a")).watches[0]?.alerts[0]).toMatchObject({
    hidden: false,
    name: "Secret Resort",
    price: 130,
  });
});
test("latest rate takes lowest overall at newest check, hides teaser rate", async () => {
  const base = {
    watchId: "w",
    propertyToken: "token",
    ...stay,
    checkedAt: new Date("2026-12-15"),
  };
  await db.insert(priceChecks).values([
    { ...base, pricePerNight: 130 },
    { ...base, pricePerNight: 90, checkedAt: new Date("2026-12-14") },
    { ...base, pricePerNight: 80, source: "other" },
  ]);
  expect(
    (await getDashboard(db, "a")).watches[0]?.latestLowestPrice,
  ).toBeNull();
  await db
    .update(alerts)
    .set({ isTeaser: false })
    .where(eq(alerts.id, "alert"));
  expect((await getDashboard(db, "a")).watches[0]?.latestLowestPrice).toBe(130);
});
test("watch this hotel uses verified owner, plan and trip details", async () => {
  expect(await watchThisHotel(db, user, "alert")).toMatchObject({
    reason: "upgrade_required",
  });
  await db.update(users).set({ plan: "traveler" }).where(eq(users.id, "a"));
  const created = await watchThisHotel(
    db,
    { ...user, plan: "traveler" },
    "alert",
  );
  expect(created.ok).toBe(true);
  expect(
    await db.select().from(watches).where(eq(watches.kind, "hotel")),
  ).toMatchObject([{ ...stay, propertyToken: "token", maxPricePerNight: 142 }]);
});
test("other users cannot book, copy, pause or delete this watch", async () => {
  await markBooked(db, "b", "w");
  await applyUnsubscribe(db, { userId: "b", watchId: "w" });
  await deleteWatch(db, "b", "w");
  expect(
    (await watchThisHotel(db, { id: "b", plan: "traveler" }, "alert")).ok,
  ).toBe(false);
  expect((await getDashboard(db, "a")).watches[0]?.status).toBe("active");
  await markBooked(db, "a", "w");
  expect((await getDashboard(db, "a")).watches[0]?.status).toBe("booked");
  await deleteWatch(db, "a", "w");
  expect(await db.select().from(alerts)).toEqual([]);
});
test("unsubscribe scopes are independent", async () => {
  await applyUnsubscribe(db, { userId: "a", watchId: "w" });
  expect((await db.select().from(watches))[0]).toMatchObject({
    status: "paused",
    pauseReason: "unsubscribe",
  });
  expect((await db.select().from(users))[0]?.emailAlertsEnabled).toBe(true);
  await applyUnsubscribe(db, { userId: "a", watchId: null });
  expect((await db.select().from(users))[0]?.emailAlertsEnabled).toBe(false);
});
