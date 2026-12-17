import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { Db } from "~/lib/db/client";
import type { AlertChannel } from "~/lib/email/channel";
import { watchLabel, type AlertGroup } from "~/lib/email/render";
import { alerts, hotels, users, watches } from "~/server/db/schema";

export async function pendingRecipients(db: Db) {
  return db
    .selectDistinct({ userId: watches.userId })
    .from(alerts)
    .innerJoin(watches, eq(watches.id, alerts.watchId))
    .where(isNull(alerts.emailedAt));
}

// Serialize a recipient's deliveries. On failure, rollback leaves the original
// delivery ID in the outbox for an idempotent retry, including after a crash.
export function deliver(
  db: Db,
  channel: AlertChannel,
  userId: string,
  now: Date,
) {
  return db.transaction(async (tx) => {
    const [user] = await tx
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .for("update");
    if (!user) return false;
    const rows = await tx
      .select({ watch: watches, alert: alerts, hotel: hotels })
      .from(alerts)
      .innerJoin(watches, eq(watches.id, alerts.watchId))
      .innerJoin(hotels, eq(hotels.propertyToken, alerts.propertyToken))
      .where(and(isNull(alerts.emailedAt), eq(watches.userId, userId)))
      .orderBy(asc(alerts.createdAt), asc(alerts.id));
    const first = rows[0]?.alert;
    if (!first) return false;
    const batch = rows.filter((r) => r.alert.deliveryId === first.deliveryId);
    const groups = new Map<string, AlertGroup>();
    for (const { watch, alert, hotel } of batch) {
      if (!user.emailAlertsEnabled || watch.status !== "active") continue;
      const group: AlertGroup = groups.get(watch.id) ?? {
        watchId: watch.id,
        label: watchLabel(watch),
        alerts: [],
      };
      group.alerts.push({
        id: watch.kind === "area" ? alert.id : undefined,
        isTeaser: alert.isTeaser && user.plan === "nomad",
        name: hotel.name,
        price: alert.price,
        source: alert.source,
        link: alert.link,
        hotelClass: hotel.hotelClass,
        guestRating: hotel.guestRating,
        freeCancellation: alert.freeCancellation,
      });
      groups.set(watch.id, group);
    }
    if (groups.size)
      await channel.send(
        { id: user.id, email: user.email },
        [...groups.values()],
        first.deliveryId ?? first.id,
      );
    await tx
      .update(alerts)
      .set({ emailedAt: now })
      .where(
        inArray(
          alerts.id,
          batch.map((r) => r.alert.id),
        ),
      );
    return groups.size > 0;
  });
}
