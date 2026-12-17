import { test, expect } from "vitest";
import {
  dailyAllowance,
  hourlyBudget,
  getQuotaState,
} from "~/lib/quota/budget";
import { createTestDb } from "~/lib/db/test-db";
import { serpapiCalls } from "~/server/db/schema";

test("spreads credits over remaining days", () =>
  expect(
    dailyAllowance({
      creditsLeft: 160,
      now: new Date("2026-12-16T00:00Z"),
      resetAt: new Date("2027-01-01T00:00Z"),
    }),
  ).toBe(9)); // (160-10)/16
test("allowance is zero at or below reserve", () =>
  expect(
    dailyAllowance({
      creditsLeft: 10,
      now: new Date("2026-12-16T00:00Z"),
      resetAt: new Date("2027-01-01T00:00Z"),
    }),
  ).toBe(0));
test("last day gets everything above reserve", () =>
  expect(
    dailyAllowance({
      creditsLeft: 30,
      now: new Date("2026-12-31T20:00Z"),
      resetAt: new Date("2027-01-01T00:00Z"),
    }),
  ).toBe(20));
test("hourly budget spreads remaining daily allowance", () =>
  expect(
    hourlyBudget({
      daily: 8,
      usedToday: 2,
      now: new Date("2026-12-16T18:30Z"),
    }),
  ).toBe(1)); // 6 left over 6 hours
test("hourly budget is zero when daily used up", () =>
  expect(
    hourlyBudget({
      daily: 8,
      usedToday: 8,
      now: new Date("2026-12-16T03:00Z"),
    }),
  ).toBe(0));

test("local quota ignores failures, cache hits and other months", async () => {
  const db = await createTestDb();
  const now = new Date("2026-12-16T18:00Z");
  const call = {
    engine: "google_hotels",
    paramsHash: "abc",
    success: true,
    calledAt: now,
  };
  await db
    .insert(serpapiCalls)
    .values([
      call,
      call,
      { ...call, calledAt: new Date("2026-12-01") },
      { ...call, success: false },
      { ...call, cached: true },
      { ...call, calledAt: new Date("2026-11-30") },
    ]);
  expect(
    await getQuotaState(db, { getAccount: async () => null }, now),
  ).toMatchObject({
    usedToday: 2,
    creditsLeft: 247,
    resetAt: new Date("2027-01-01"),
  });
  await db.$client.close();
});
