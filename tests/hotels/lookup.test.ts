import { expect, it, vi } from "vitest";
import { createTestDb } from "~/lib/db/test-db";
import { lookupHotel } from "~/lib/hotels/lookup";
it("retries failed or empty lookups and caches successful ones by normalized query", async () => {
  const db = await createTestDb();
  const success = {
    ok: true,
    data: [
      {
        name: "Amari",
        propertyToken: "t",
        location: "Phuket",
        thumbnail: null,
      },
    ],
  };
  const autocompleteHotel = vi
    .fn()
    .mockResolvedValueOnce({ ok: false, error: "failed" })
    .mockResolvedValueOnce({ ok: true, data: [] })
    .mockResolvedValue(success);
  const serp = { autocompleteHotel };
  expect((await lookupHotel(db, serp, "Amari Phuket")).ok).toBe(false);
  expect(await lookupHotel(db, serp, "AMARI PHUKET")).toEqual({
    ok: true,
    data: [],
  });
  expect(await lookupHotel(db, serp, " Amari Phuket ")).toEqual(success);
  expect(await lookupHotel(db, serp, "amari phuket")).toEqual(success);
  expect(autocompleteHotel).toHaveBeenCalledTimes(3);
});
