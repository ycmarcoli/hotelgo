import { expect, test, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb } from "~/lib/db/test-db";
import { createWatch } from "~/lib/watches/create";
import {
  applyUnsubscribe,
  deleteWatch,
  watchThisHotel,
} from "~/lib/watches/manage";
import { getDashboard } from "~/lib/dashboard/queries";
import { createSerpClient } from "~/lib/serpapi/client";
import { renderAlertEmail } from "~/lib/email/render";
import { verifyUnsubscribeToken } from "~/lib/email/unsubscribe";
import { applySubscriptionChange } from "~/lib/billing/subscription";
import { users, priceChecks } from "~/server/db/schema";
import { runOnce } from "~/worker/run";
import area from "../fixtures/serpapi/area.json";
import type { WatchFilter } from "~/lib/filter/schema";

test("real area fixture through grouped email, re-creation, upgrade, hotel watch, downgrade and unsubscribe", async () => {
  const db = await createTestDb();
  try {
    const [user] = await db
      .insert(users)
      .values({ email: "smoke@example.test", stripeCustomerId: "cus_smoke" })
      .returning();
    if (!user) throw Error("user missing");
    const today = "2026-12-16";
    const now = new Date(today + "T08:00:00Z");
    const filter: WatchFilter = {
      kind: "area",
      place_query: "Patong, Phuket, Thailand",
      check_in: "2099-01-20",
      check_out: "2099-01-22",
      adults: 2,
      children_ages: [],
      max_price_per_night: { amount: 200, currency: "USD" },
      min_hotel_class: null,
      min_guest_rating: null,
      amenities: [],
      free_cancellation_only: false,
      missing: [],
      unsupported: [],
    };
    const save = () =>
      createWatch(db, user, filter, { createdVia: "form" }, today);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
    const first = await save();
    if (!first.ok) throw Error(first.errors.join(", "));
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) =>
      Response.json(
        (input instanceof Request ? input.url : input.toString()).includes(
          "account.json",
        )
          ? { total_searches_left: 245 }
          : area,
      ),
    );
    const serp = createSerpClient({ db, apiKey: "offline", fetchImpl });
    const messages: string[] = [];
    const run = (at: Date) =>
      runOnce({
        db,
        serp,
        now: at,
        channel: {
          async send(recipient, groups) {
            messages.push(
              renderAlertEmail({
                appUrl: "https://hotel.test",
                user: recipient,
                groups,
              }).text,
            );
          },
        },
      });
    expect(await run(now)).toMatchObject({
      alertsCreated: 18,
      emailsSent: 1,
      failures: 0,
    });
    expect(messages[0]).toContain("Salika Hostel");
    expect(messages[0]).toContain("$16 per night, incl. taxes & fees");
    expect((await db.select().from(priceChecks)).length).toBeGreaterThanOrEqual(
      18,
    );
    expect((await run(now)).emailsSent).toBe(0);
    await deleteWatch(db, user.id, first.watchId);
    expect(
      (
        await db
          .select()
          .from(priceChecks)
          .where(
            eq(priceChecks.propertyToken, area.properties[0]!.property_token),
          )
      )[0]?.watchId,
    ).toBeNull();
    expect((await save()).ok).toBe(true);
    const later = new Date(+now + 3600000);
    vi.setSystemTime(later);
    expect((await run(later)).emailsSent).toBe(1);
    expect(messages[1]).not.toContain("Salika Hostel");
    expect(messages[1]).toContain("/upgrade");
    expect(
      (await getDashboard(db, user.id)).watches[0]?.alerts.every(
        (a) => a.hidden,
      ),
    ).toBe(true);
    const change = (status: string) =>
      applySubscriptionChange(
        db,
        { stripeCustomerId: "cus_smoke", status },
        today,
      );
    await change("active");
    const dashboard = await getDashboard(db, user.id);
    const a = dashboard.watches[0]!.alerts[0]!;
    expect(a.hidden).toBe(false);
    expect(
      (await watchThisHotel(db, { id: user.id, plan: dashboard.plan }, a.id))
        .ok,
    ).toBe(true);
    await change("canceled");
    expect(
      (await getDashboard(db, user.id)).watches.find((w) => w.kind === "hotel")
        ?.status,
    ).toBe("paused");
    const token = /unsubscribe\?token=(\S+)/.exec(messages[1]!)![1]!;
    const payload = verifyUnsubscribeToken(token, process.env.AUTH_SECRET!);
    expect(payload?.userId).toBe(user.id);
    await applyUnsubscribe(db, payload!);
    expect(
      (await getDashboard(db, user.id)).watches.every(
        (w) => w.status === "paused",
      ),
    ).toBe(true);
  } finally {
    vi.useRealTimers();
    await db.$client.close();
  }
});
