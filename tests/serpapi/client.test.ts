import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { sql } from "drizzle-orm";
import { createTestDb } from "~/lib/db/test-db";
import { serpapiCalls } from "~/server/db/schema";
import { createSerpClient } from "~/lib/serpapi/client";
import error from "../fixtures/serpapi/error.json";
import autocomplete from "../fixtures/serpapi/autocomplete.json";

let db: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => {
  db = await createTestDb();
});
beforeEach(async () => {
  await db.delete(serpapiCalls).where(sql`true`);
});
afterAll(async () => db.$client.close());
const apiKey = "private-key";
const sleep = vi.fn(async (_ms: number) => undefined);
const client = (fetchImpl: typeof fetch) =>
  createSerpClient({ apiKey, db, fetchImpl, sleep });

test("provider errors are logged as failures", async () => {
  const serp = client(async () => Response.json(error));
  expect(await serp.autocompleteHotel("Phuket")).toEqual({
    ok: false,
    error: error.error,
  });
  expect(await db.select().from(serpapiCalls)).toMatchObject([
    { success: false, pending: false },
  ]);
});
test("one hour cache survives a client restart, never persists raw response or key", async () => {
  const fetchImpl = vi.fn(async () =>
    Response.json({ ...autocomplete, private: apiKey }),
  );
  const first = await client(fetchImpl).autocompleteHotel("Phuket");
  expect(first.ok).toBe(true);
  expect(await client(fetchImpl).autocompleteHotel("Phuket")).toEqual({
    ...first,
    cached: true,
  });
  const calls = await db.select().from(serpapiCalls);
  expect(calls).toMatchObject([
    {
      engine: "google_hotels_autocomplete",
      paramsHash: expect.stringMatching(/^[a-f0-9]{64}$/) as unknown,
      success: true,
      cached: false,
    },
  ]);
  expect(JSON.stringify(calls)).not.toContain(apiKey);
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  await db
    .update(serpapiCalls)
    .set({ calledAt: new Date(Date.now() - 3_601_000) })
    .where(sql`true`);
  await client(fetchImpl).autocompleteHotel("Phuket");
  expect(fetchImpl).toHaveBeenCalledTimes(2);
});
test.each([401, 503, "offline"])("retry policy: %s", async (status) => {
  const fetchImpl = vi.fn(async () => {
    if (typeof status === "string") throw new Error();
    return new Response(null, { status });
  });
  sleep.mockClear();
  expect((await client(fetchImpl).autocompleteHotel("Phuket")).ok).toBe(false);
  expect(fetchImpl).toHaveBeenCalledTimes(status === 401 ? 1 : 3);
  expect(sleep.mock.calls).toEqual(status === 401 ? [] : [[500], [1500]]);
});
test("the account endpoint is free and decodes renewal date", async () => {
  expect(
    await client(async () =>
      Response.json({
        total_searches_left: 25,
        plan_renewal_date: "2027-02-20",
      }),
    ).getAccount(),
  ).toEqual({ searchesLeft: 25, resetAt: new Date("2027-02-20") });
  expect(
    await client(async () => new Response(null, { status: 503 })).getAccount(),
  ).toBeNull();
  expect(await db.select().from(serpapiCalls)).toHaveLength(0);
});
test("in-flight request reserves the final credit", async () => {
  const fetchImpl = vi.fn(async () => Response.json(autocomplete));
  await db.insert(serpapiCalls).values(
    Array.from({ length: 49 }, (_, i) => ({
      paramsHash: String(i),
      success: true,
      engine: "google_hotels",
    })),
  );
  const results = await Promise.all(
    ["Patong", "Paris"].map((q) => client(fetchImpl).autocompleteHotel(q)),
  );
  expect(results.filter((r) => r.ok)).toHaveLength(1);
  expect(fetchImpl).toHaveBeenCalledTimes(1);
});
