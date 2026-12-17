import { test, expect } from "vitest";
import { createTestDb } from "~/lib/db/test-db";
import { users, alertState, watches } from "~/server/db/schema";
// tests/db/schema.test.ts
test("new user defaults", async () => {
  const db = await createTestDb();
  const [u] = await db
    .insert(users)
    .values({ email: "a@example.com" })
    .returning();
  expect(u!.plan).toBe("nomad");
  expect(u!.timezone).toBe("UTC");
  expect(u!.freeAlertUsedAt).toBeNull();
  expect(u!.emailAlertsEnabled).toBe(true);
});

test("alert_state is unique per watch+hotel", async () => {
  const db = await createTestDb();
  await db.insert(users).values({ id: "a", email: "b@example.com" });
  await db
    .insert(watches)
    .values({
      id: "w",
      userId: "a",
      kind: "area",
      placeQuery: "Patong",
      checkIn: "2027-01-20",
      checkOut: "2027-01-22",
      maxPricePerNight: 200,
    });
  const add = () =>
    db
      .insert(alertState)
      .values({ watchId: "w", propertyToken: "p", lastAlertedPrice: 150 })
      .execute();
  await add();
  await expect(add()).rejects.toThrow();
});
