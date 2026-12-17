import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "~/lib/db/client";
import { todayInZone } from "~/lib/filter/schema";
import type { Plan } from "~/lib/types";
import { alerts, hotels, users, watches } from "~/server/db/schema";
import { createWatch } from "./create";
function owned(userId: string, id: string) {
  return and(eq(watches.id, id), eq(watches.userId, userId));
}
export async function markBooked(db: Db, userId: string, watchId: string) {
  await db
    .update(watches)
    .set({ status: "booked", pauseReason: null })
    .where(
      and(
        owned(userId, watchId),
        inArray(watches.status, ["active", "paused"]),
      ),
    );
}
export async function deleteWatch(db: Db, userId: string, watchId: string) {
  await db.delete(watches).where(owned(userId, watchId));
}
export async function applyUnsubscribe(
  db: Db,
  { userId, watchId }: { userId: string; watchId: string | null },
) {
  if (watchId === null)
    await db
      .update(users)
      .set({ emailAlertsEnabled: false })
      .where(eq(users.id, userId));
  else
    await db
      .update(watches)
      .set({ status: "paused", pauseReason: "unsubscribe" })
      .where(
        and(
          owned(userId, watchId),
          inArray(watches.status, ["active", "paused"]),
        ),
      );
}

export async function watchThisHotel(
  db: Db,
  user: { id: string; plan: Plan },
  alertId: string,
) {
  if (user.plan !== "traveler")
    return { ok: false, reason: "upgrade_required" } as const;
  const [match] = await db
    .select({ watch: watches, hotel: hotels, zone: users.timezone })
    .from(alerts)
    .innerJoin(watches, eq(watches.id, alerts.watchId))
    .innerJoin(users, eq(users.id, watches.userId))
    .innerJoin(hotels, eq(hotels.propertyToken, alerts.propertyToken))
    .where(and(eq(watches.userId, user.id), eq(alerts.id, alertId)));
  if (!match) return { ok: false, reason: "not_found" } as const;
  const { watch: w, hotel, zone } = match;
  const today = todayInZone(zone);
  if (w.checkIn <= today) return { ok: false, reason: "expired" } as const;
  const result = await createWatch(
    db,
    user,
    {
      kind: "hotel",
      place_query: hotel.name,
      check_in: w.checkIn,
      check_out: w.checkOut,
      adults: w.adults,
      children_ages: w.childrenAges,
      max_price_per_night: { amount: w.maxPricePerNight, currency: "USD" },
      min_hotel_class: null,
      min_guest_rating: null,
      amenities: [],
      free_cancellation_only: false,
      missing: [],
      unsupported: [],
    },
    {
      createdVia: "form",
      propertyToken: hotel.propertyToken,
      hotelName: hotel.name,
    },
    today,
  );
  return result.ok
    ? result
    : ({ ok: false, reason: result.reason ?? "not_found" } as const);
}
