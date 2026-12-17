import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "~/lib/db/client";
import type { HotelOffer } from "~/lib/types";
import {
  applyNomadGating,
  evaluateOffers,
  type NewAlert,
} from "~/lib/alerts/rules";
import {
  alerts,
  alertState,
  hotels,
  priceChecks,
  users,
  watches,
} from "~/server/db/schema";
type Watch = typeof watches.$inferSelect;
export type Checked = { watch: Watch; offers: HotelOffer[] };

async function saveHistory(
  db: Db,
  watch: Watch,
  offers: HotelOffer[],
  checkedAt: Date,
) {
  const unique = [...new Map(offers.map((o) => [o.propertyToken, o])).values()];
  await db
    .insert(hotels)
    .values(
      unique.map((o) => ({
        propertyToken: o.propertyToken,
        name: o.name,
        hotelClass: o.hotelClass,
        guestRating: o.guestRating,
        reviewCount: o.reviewCount,
        lat: o.lat,
        lng: o.lng,
        amenities: o.amenities,
        imageUrl: o.imageUrl,
        lastSeenAt: checkedAt,
      })),
    )
    .onConflictDoUpdate({
      target: hotels.propertyToken,
      set: {
        name: sql`excluded.name`,
        hotelClass: sql`excluded."hotelClass"`,
        guestRating: sql`excluded."guestRating"`,
        reviewCount: sql`excluded."reviewCount"`,
        lat: sql`excluded.lat`,
        lng: sql`excluded.lng`,
        amenities: sql`excluded.amenities`,
        imageUrl: sql`excluded."imageUrl"`,
        lastSeenAt: checkedAt,
      },
    });
  const { checkIn, checkOut, adults, childrenAges } = watch;
  await db.insert(priceChecks).values(
    offers.flatMap((o) => {
      const stay = {
        watchId: watch.id,
        propertyToken: o.propertyToken,
        checkIn,
        checkOut,
        adults,
        childrenAges,
        checkedAt,
      };
      return [
        {
          ...stay,
          source: null,
          pricePerNight: o.lowestPrice!,
          pricePerNightBeforeTaxes: o.lowestPriceBeforeTaxes,
          freeCancellation: o.sources.some(
            (s) => s.price === o.lowestPrice && s.freeCancellation,
          ),
        },
        ...o.sources.flatMap((s) =>
          s.price === null
            ? []
            : [
                {
                  ...stay,
                  source: s.source,
                  pricePerNight: s.price,
                  pricePerNightBeforeTaxes: s.priceBeforeTaxes,
                  freeCancellation: s.freeCancellation,
                },
              ],
        ),
      ];
    }),
  );
}

// A watch only advances with its history, notification state and outbox rows.
export function recordChecks(
  db: Db,
  userId: string,
  checks: Checked[],
  now: Date,
) {
  return db.transaction(async (tx) => {
    const [user] = await tx
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .for("update");
    if (!user) return 0;
    const pending: (NewAlert & { watchId: string })[] = [];
    const current = await tx
      .select()
      .from(watches)
      .where(
        and(
          eq(watches.userId, userId),
          eq(watches.status, "active"),
          inArray(
            watches.id,
            checks.map((c) => c.watch.id),
          ),
        ),
      )
      .for("update");
    for (const { watch, offers } of checks) {
      const row = current.find((w) => w.id === watch.id);
      if (!row || Number(row.lastCheckedAt) !== Number(watch.lastCheckedAt))
        continue;
      await saveHistory(tx, row, offers, now);
      const previous = await tx
        .select()
        .from(alertState)
        .where(eq(alertState.watchId, row.id));
      const last = new Map(
        previous.map((s) => [s.propertyToken, s.lastAlertedPrice]),
      );
      const matches = evaluateOffers(row, offers, last);
      pending.push(...matches.map((a) => ({ ...a, watchId: row.id })));
      await tx
        .update(watches)
        .set({ lastCheckedAt: now })
        .where(eq(watches.id, row.id));
    }
    if (!pending.length) return 0;
    const gated = applyNomadGating(user.plan, user.freeAlertUsedAt, pending);
    const deliveryId = crypto.randomUUID();
    await tx
      .insert(alerts)
      .values(
        gated.alerts.map((a) => ({
          watchId: a.watchId,
          propertyToken: a.propertyToken,
          price: a.price,
          source: a.source,
          link: a.link,
          freeCancellation: a.freeCancellation,
          isTeaser: a.isTeaser,
          deliveryId,
          createdAt: now,
          emailedAt: user.emailAlertsEnabled ? null : now,
        })),
      );
    await tx
      .insert(alertState)
      .values(
        pending.map((a) => ({
          watchId: a.watchId,
          propertyToken: a.propertyToken,
          lastAlertedPrice: a.price,
        })),
      )
      .onConflictDoUpdate({
        target: [alertState.watchId, alertState.propertyToken],
        set: { lastAlertedPrice: sql`excluded."lastAlertedPrice"` },
      });
    if (gated.consumesFreeAlert)
      await tx
        .update(users)
        .set({ freeAlertUsedAt: now })
        .where(eq(users.id, userId));
    return pending.length;
  });
}
