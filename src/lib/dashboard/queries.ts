import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import type { Db } from "~/lib/db/client";
import { watchLabel } from "~/lib/email/render";
import {
  alerts,
  hotels,
  users,
  priceChecks,
  watches,
} from "~/server/db/schema";

export async function getDashboard(db: Db, userId: string) {
  const [owner] = await db
    .select({ plan: users.plan })
    .from(users)
    .where(eq(users.id, userId));
  if (!owner) throw new Error("Account not found");
  const rows = await db
    .select()
    .from(watches)
    .where(eq(watches.userId, userId))
    .orderBy(desc(watches.createdAt));
  const ids = rows.map((w) => w.id);
  const rates = await db
    .selectDistinctOn([priceChecks.watchId], {
      watchId: priceChecks.watchId,
      price: priceChecks.pricePerNight,
    })
    .from(priceChecks)
    .where(and(inArray(priceChecks.watchId, ids), isNull(priceChecks.source)))
    .orderBy(
      priceChecks.watchId,
      desc(priceChecks.checkedAt),
      asc(priceChecks.pricePerNight),
    );
  const matches = await db
    .select({ alert: alerts, name: hotels.name })
    .from(alerts)
    .innerJoin(hotels, eq(alerts.propertyToken, hotels.propertyToken))
    .where(inArray(alerts.watchId, ids))
    .orderBy(desc(alerts.createdAt));
  const plan = owner.plan;
  return {
    plan,
    watches: rows.map((w) => {
      const history = matches
        .filter((m) => m.alert.watchId === w.id)
        .map(({ alert: a, name }) => {
          const hidden = a.isTeaser && plan === "nomad";
          return {
            id: a.id,
            createdAt: a.createdAt,
            hidden,
            name: hidden ? null : name,
            price: hidden ? null : a.price,
            source: hidden ? null : a.source,
            link: hidden ? null : a.link,
            propertyToken: hidden ? null : a.propertyToken,
            freeCancellation: !hidden && a.freeCancellation,
          };
        });
      // Don't expose a teaser's price through the watch summary.
      const latestLowestPrice = history[0]?.hidden
        ? null
        : (rates.find((r) => r.watchId === w.id)?.price ?? null);
      return {
        id: w.id,
        kind: w.kind,
        label: watchLabel(w),
        title: w.placeQuery ?? w.hotelName,
        checkIn: w.checkIn,
        checkOut: w.checkOut,
        adults: w.adults,
        children: w.childrenAges.length,
        budget: w.maxPricePerNight,
        status: w.status,
        pauseReason: w.pauseReason,
        lastCheckedAt: w.lastCheckedAt,
        latestLowestPrice,
        alerts: history,
      };
    }),
  };
}
