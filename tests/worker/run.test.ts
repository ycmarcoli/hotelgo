import { test, beforeAll, beforeEach, afterAll, expect, vi } from "vitest";
import { createTestDb } from "~/lib/db/test-db";
import {
  alerts,
  users,
  watches,
  priceChecks,
  serpapiCalls,
} from "~/server/db/schema";
import { runOnce } from "~/worker/run";
import { endExpiredWatches, selectDueChecks } from "~/worker/schedule";
import type { SerpClient } from "~/lib/serpapi/client";
import type { AlertChannel } from "~/lib/email/channel";
import { eq, sql } from "drizzle-orm";
import { parseProperties } from "~/lib/serpapi/parse";
import area from "../fixtures/serpapi/area.json";
let db: Awaited<ReturnType<typeof createTestDb>>;
const now = new Date("2026-12-16T10:00:00Z");
const hours = (n: number) => new Date(+now + n * 3600000);
const stay = {
  checkIn: "2027-01-20",
  checkOut: "2027-01-22",
  placeQuery: "Patong",
  maxPricePerNight: 150,
  kind: "area" as const,
};
const offer = {
  ...parseProperties(area)[0]!,
  lowestPrice: 140,
  propertyToken: "test",
  bestSource: "Agoda",
  sources: [
    { price: 140, source: "Agoda", freeCancellation: true, link: null },
  ],
};
const send = vi.fn<AlertChannel["send"]>();
const searchArea = vi.fn<SerpClient["searchArea"]>();
const getAccount = vi.fn<SerpClient["getAccount"]>();
const serp: SerpClient = {
  getAccount,
  searchArea,
  checkHotel: async () => ({ ok: true, data: offer }),
  autocompleteHotel: vi.fn(),
};
const run = (time = now) => runOnce({ db, now: time, serp, channel: { send } });
async function add(
  id: string,
  plan: "nomad" | "traveler" = "nomad",
  lastCheckedAt: Date | null = null,
  freeAlertUsedAt: Date | null = null,
) {
  await db
    .insert(users)
    .values({ id, email: id + "@test.org", plan, freeAlertUsedAt });
  await db.insert(watches).values({ ...stay, id, userId: id, lastCheckedAt });
}
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db.$client.close();
});
beforeEach(async () => {
  await db.execute(
    sql`truncate hotelgo_user,hotelgo_price_check,hotelgo_serpapi_call cascade`,
  );
  send.mockReset();
  getAccount
    .mockReset()
    .mockResolvedValue({ searchesLeft: 250, resetAt: new Date("2027-01-01") });
  searchArea.mockReset().mockResolvedValue({ ok: true, data: [offer] });
});
test("priority, expiry and intervals", async () => {
  await add("nomad");
  await add("teaser", "nomad", hours(-49), hours(-50));
  await add("t", "traveler", hours(-13));
  await add("recent", "traveler", hours(-11));
  await add("recent2", "nomad", hours(-47), hours(-50));
  expect((await selectDueChecks(db, now)).map((r) => r.priority)).toEqual([
    1, 2, 3,
  ]);
  expect(await endExpiredWatches(db, stay.checkIn)).toBe(5);
  expect(await selectDueChecks(db, now)).toHaveLength(0);
});
test("expiry uses the local check-in day and overdue travelers are reported even at zero quota", async () => {
  await add("a", "traveler");
  await db
    .update(users)
    .set({ timezone: "America/Vancouver" })
    .where(eq(users.id, "a"));
  await db.update(watches).set({ createdAt: now }).where(eq(watches.id, "a"));
  getAccount.mockResolvedValue({ searchesLeft: 0, resetAt: null });
  expect((await run(new Date("2027-01-20T04:00Z"))).overdueTraveler).toBe(1);
  expect((await run(new Date("2027-01-20T08:00Z"))).overdueTraveler).toBe(0);
  expect((await db.select().from(watches))[0]?.status).toBe("ended");
});
test("identical searches run once across users and persist property and source history", async () => {
  await add("a", "traveler");
  await add("b", "traveler");
  expect(await run()).toMatchObject({
    searchesUsed: 1,
    emailsSent: 2,
    alertsCreated: 2,
  });
  expect(searchArea).toHaveBeenCalledTimes(1);
  expect(await db.select().from(priceChecks)).toHaveLength(4);
  await run();
  await run(hours(13));
  expect(send).toHaveBeenCalledTimes(2);
});
test("quota including restarts and reserve", async () => {
  await add("a");
  await db.insert(watches).values([
    { ...stay, userId: "a", placeQuery: "Tokyo" },
    { ...stay, userId: "a", placeQuery: "Paris" },
  ]);
  getAccount.mockResolvedValueOnce({ searchesLeft: 10, resetAt: null });
  expect((await run()).searchesUsed).toBe(0);
  getAccount.mockResolvedValue({ searchesLeft: 150, resetAt: null });
  expect((await run()).searchesUsed).toBe(1);
  await db.insert(serpapiCalls).values({
    engine: "google_hotels",
    calledAt: now,
    success: true,
    paramsHash: "p",
  });
  expect((await run()).searchesUsed).toBe(0);
});
test("first Nomad email is full, then a teaser, no repeats at same price", async () => {
  await add("a");
  await run();
  expect((await db.select().from(users))[0]?.freeAlertUsedAt).toEqual(now);
  searchArea.mockResolvedValue({
    ok: true,
    data: [{ ...offer, lowestPrice: 130 }],
  });
  await run(hours(25));
  expect(send).toHaveBeenCalledTimes(1);
  await run(hours(49));
  await run(hours(100));
  expect(send.mock.calls.map((c) => c[1][0]?.alerts[0]?.isTeaser)).toEqual([
    false,
    true,
  ]);
});
test("failed searches and empty results leave watch due", async () => {
  await add("a");
  searchArea
    .mockResolvedValueOnce({ ok: false, error: "offline" })
    .mockResolvedValueOnce({ ok: true, data: [] });
  expect((await run()).failures).toBe(1);
  expect((await run()).failures).toBe(1);
  expect((await db.select().from(watches))[0]?.lastCheckedAt).toBeNull();
  expect(send).not.toHaveBeenCalled();
});
test("group hotel and area into one email", async () => {
  await add("a", "traveler");
  await db.insert(watches).values({
    ...stay,
    userId: "a",
    kind: "hotel",
    propertyToken: "test",
    hotelName: offer.name,
  });
  expect(await run(hours(13))).toMatchObject({
    alertsCreated: 2,
    emailsSent: 1,
  });
  expect(send.mock.calls[0]?.[1]).toHaveLength(2);
});
test("disabled emails are recorded and never sent later", async () => {
  await add("a");
  await db
    .update(users)
    .set({ emailAlertsEnabled: false })
    .where(eq(users.id, "a"));
  await run();
  await db
    .update(users)
    .set({ emailAlertsEnabled: true })
    .where(eq(users.id, "a"));
  await run();
  expect(send).not.toHaveBeenCalled();
  expect(await db.select().from(alerts)).toHaveLength(1);
});
test("a pending delivery is retried with the same idempotency key", async () => {
  await add("a");
  send.mockRejectedValueOnce(new Error("unavailable"));
  expect((await run()).failures).toBe(1);
  expect((await run()).emailsSent).toBe(1);
  expect(send.mock.calls[0]?.[2]).toBeTruthy();
  expect(send.mock.calls[1]?.[2]).toBe(send.mock.calls[0]?.[2]);
  expect(searchArea).toHaveBeenCalledTimes(1);
});
