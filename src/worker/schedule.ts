import { and, eq, inArray, lte, sql } from "drizzle-orm";
import type { Db } from "~/lib/db/client";
import { users, watches } from "~/server/db/schema";
export const INTERVAL_HOURS = {
  traveler: 12,
  nomadBeforeFree: 24,
  nomadTeaser: 48,
};
export const HOUR = 3600000;
export async function endExpiredWatches(db: Db, today: string | Date) {
  const localDate =
    typeof today === "string"
      ? today
      : sql`(select (${today.toISOString()}::timestamptz at time zone ${users.timezone})::date from ${users} where ${users.id}=${watches.userId})`;
  const rows = await db
    .update(watches)
    .set({ status: "ended" })
    .where(
      and(
        inArray(watches.status, ["active", "paused"]),
        lte(watches.checkIn, localDate),
      ),
    )
    .returning({ id: watches.id });
  return rows.length;
}
export async function selectDueChecks(db: Db, now: Date) {
  const rows = await db
    .select({ watch: watches, plan: users.plan, used: users.freeAlertUsedAt })
    .from(watches)
    .innerJoin(users, eq(watches.userId, users.id))
    .where(eq(watches.status, "active"));
  return rows
    .flatMap(({ watch, plan, used }) => {
      const priority = plan === "traveler" ? 1 : used ? 3 : 2;
      const hours =
        priority === 1
          ? INTERVAL_HOURS.traveler
          : priority === 2
            ? INTERVAL_HOURS.nomadBeforeFree
            : INTERVAL_HOURS.nomadTeaser;
      if (watch.lastCheckedAt && +now - +watch.lastCheckedAt < hours * HOUR)
        return [];
      return [
        { watchId: watch.id, userId: watch.userId, priority, watch } as const,
      ];
    })
    .sort(
      (a, b) =>
        a.priority - b.priority ||
        Number(a.watch.lastCheckedAt) - Number(b.watch.lastCheckedAt) ||
        +a.watch.createdAt - +b.watch.createdAt,
    );
}
