import { and, desc, eq, gt, inArray, isNull, lte, or } from "drizzle-orm";

import { type Db } from "~/lib/db/client";
import { todayInZone } from "~/lib/filter/schema";
import { canCreateWatch, planForStatus } from "~/lib/plans";
import { subscriptions, users, watches } from "~/server/db/schema";

export async function pauseExcessWatches(db: Db, userId: string) {
  const active = await db
    .select({ id: watches.id, kind: watches.kind })
    .from(watches)
    .where(and(eq(watches.userId, userId), eq(watches.status, "active")))
    .orderBy(desc(watches.createdAt), desc(watches.id))
    .for("update");
  const keep = active.find((w) => w.kind === "area");
  const excess = active.filter((w) => w !== keep).map((w) => w.id);
  if (excess.length) {
    await db
      .update(watches)
      .set({ status: "paused", pauseReason: "plan" })
      .where(inArray(watches.id, excess));
  }
}

export async function resumePausedWatches(
  db: Db,
  userId: string,
  today: string,
) {
  const rows = await db
    .select({ id: watches.id, kind: watches.kind, status: watches.status })
    .from(watches)
    .where(
      and(
        eq(watches.userId, userId),
        gt(watches.checkIn, today),
        or(
          eq(watches.status, "active"),
          and(
            eq(watches.status, "paused"),
            or(isNull(watches.pauseReason), eq(watches.pauseReason, "plan")),
          ),
        ),
      ),
    )
    .orderBy(desc(watches.createdAt), desc(watches.id))
    .for("update");
  const counts = { area: 0, hotel: 0 };
  for (const watch of rows) if (watch.status === "active") counts[watch.kind]++;
  const resume: string[] = [];
  for (const watch of rows) {
    if (
      watch.status === "paused" &&
      canCreateWatch("traveler", watch.kind, counts).ok
    ) {
      counts[watch.kind]++;
      resume.push(watch.id);
    }
  }
  if (resume.length) {
    await db
      .update(watches)
      .set({ status: "active", pauseReason: null })
      .where(inArray(watches.id, resume));
  }
}

type SubscriptionChange = Pick<
  typeof subscriptions.$inferInsert,
  | "stripeCustomerId"
  | "stripeSubscriptionId"
  | "stripePriceId"
  | "currentPeriodEnd"
  | "cancelAtPeriodEnd"
> & { status: string | null };

// The same user lock serializes plan changes and watch creation. The Stripe
// snapshot and the plan used by the worker become visible together.
export async function applySubscriptionChange(
  db: Db,
  change: SubscriptionChange,
  today?: string,
) {
  await db.transaction(async (tx) => {
    const [user] = await tx
      .select()
      .from(users)
      .where(eq(users.stripeCustomerId, change.stripeCustomerId))
      .for("update");
    if (!user) return;
    const plan = planForStatus(change.status);
    await tx
      .insert(subscriptions)
      .values({ userId: user.id, ...change })
      .onConflictDoUpdate({ target: subscriptions.userId, set: change });
    await tx
      .update(users)
      .set({ plan, subscriptionStatus: change.status })
      .where(eq(users.id, user.id));
    if (plan === user.plan) return;
    const date = today ?? todayInZone(user.timezone);
    await tx
      .update(watches)
      .set({ status: "ended" })
      .where(
        and(
          eq(watches.userId, user.id),
          eq(watches.status, "active"),
          lte(watches.checkIn, date),
        ),
      );
    if (plan === "traveler") await resumePausedWatches(tx, user.id, date);
    else await pauseExcessWatches(tx, user.id);
  });
}
