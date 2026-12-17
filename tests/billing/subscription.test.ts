import { asc, eq } from "drizzle-orm";
import { beforeAll, expect, test } from "vitest";

import { applySubscriptionChange } from "~/lib/billing/subscription";
import { createTestDb } from "~/lib/db/test-db";
import { subscriptions, users, watches } from "~/server/db/schema";

const today = "2026-12-16";
let db: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => {
  db = await createTestDb();
});

async function setup(stripeCustomerId: string) {
  const id = crypto.randomUUID();
  await db
    .insert(users)
    .values({ id, email: id + "@example.com", stripeCustomerId });
  return {
    change: (status: string) =>
      applySubscriptionChange(db, { stripeCustomerId, status }, today),
    user: async () =>
      (await db.select().from(users).where(eq(users.id, id)))[0]!,
    watches: () =>
      db
        .select()
        .from(watches)
        .where(eq(watches.userId, id))
        .orderBy(asc(watches.createdAt)),
    watch: (n: number, kind: "area" | "hotel" = "area") => ({
      kind,
      userId: id,
      createdAt: new Date(2026, 0, n + 1),
      placeQuery: kind === "area" ? "Phuket" : null,
      hotelName: kind === "hotel" ? "Amari" : null,
      propertyToken: kind === "hotel" ? "ph" + n : null,
      adults: 2,
      childrenAges: [],
      maxPricePerNight: 100,
      checkIn: "2027-01-20",
      checkOut: "2027-01-22",
      createdVia: "form" as const,
    }),
  };
}

test("subscription and user stay in sync on upgrade, payment retry and cancellation", async () => {
  const customer = await setup("cus_state");
  for (const status of [
    "trialing",
    "active",
    "past_due",
    "unpaid",
    "canceled",
    "incomplete_expired",
  ]) {
    await customer.change(status);
    expect(await customer.user()).toMatchObject({
      plan: ["trialing", "active", "past_due"].includes(status)
        ? "traveler"
        : "nomad",
      subscriptionStatus: status,
    });
    expect(
      (
        await db
          .select()
          .from(subscriptions)
          .where(eq(subscriptions.stripeCustomerId, "cus_state"))
      )[0]?.status,
    ).toBe(status);
  }
});

test("downgrade keeps newest area, re-upgrade respects unsubscribes and expired watches", async () => {
  const customer = await setup("cus_pause");
  await customer.change("active");
  await db
    .insert(watches)
    .values([
      customer.watch(1),
      customer.watch(2),
      customer.watch(3),
      customer.watch(4, "hotel"),
      customer.watch(5, "hotel"),
      { ...customer.watch(6), status: "paused", pauseReason: "unsubscribe" },
      {
        ...customer.watch(7),
        status: "paused",
        pauseReason: "plan",
        checkIn: "2026-11-20",
        checkOut: "2026-11-21",
      },
    ]);
  await customer.change("canceled");
  await customer.change("canceled");
  const paused = await customer.watches();
  expect(paused.map((w) => w.status)).toEqual([
    "paused",
    "paused",
    "active",
    "paused",
    "paused",
    "paused",
    "paused",
  ]);
  expect(paused[0]?.pauseReason).toBe("plan");
  await customer.change("active");
  expect((await customer.watches()).map((w) => w.status)).toEqual([
    "active",
    "active",
    "active",
    "active",
    "active",
    "paused",
    "paused",
  ]);
});

test("restored watches never exceed Traveler limits", async () => {
  const customer = await setup("cus_limit");
  await db
    .insert(watches)
    .values([
      ...Array.from({ length: 5 }, (_, i) => ({
        ...customer.watch(i),
        status: "paused" as const,
        pauseReason: "plan" as const,
      })),
      customer.watch(6),
    ]);
  await customer.change("active");
  const restored = await customer.watches();
  expect(restored.filter((w) => w.status === "active")).toHaveLength(5);
  expect(restored[0]?.status).toBe("paused");
});

test("unknown customer is ignored", async () => {
  await expect(
    applySubscriptionChange(
      db,
      { stripeCustomerId: "cus_unknown", status: "active" },
      today,
    ),
  ).resolves.toBeUndefined();
});
