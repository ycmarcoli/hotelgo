import { and, eq, gte, lte, count, sql } from "drizzle-orm";
import type { Db } from "~/lib/db/client";
import { serpapiCalls as calls } from "~/server/db/schema";
import type { SerpClient } from "~/lib/serpapi/client";

export const FREE_PLAN_MONTHLY = 250;
export const DAILY_RESERVE = 10;
export function dailyAllowance({
  creditsLeft,
  now,
  resetAt,
  reserve = DAILY_RESERVE,
}: {
  creditsLeft: number;
  now: Date;
  resetAt: Date;
  reserve?: number;
}) {
  const days = Math.max(1, Math.ceil((+resetAt - +now) / 86400000));
  return Math.max(0, Math.floor((creditsLeft - reserve) / days));
}
export function hourlyBudget({
  daily,
  usedToday,
  now,
}: {
  daily: number;
  usedToday: number;
  now: Date;
}) {
  return Math.max(0, Math.ceil((daily - usedToday) / (24 - now.getUTCHours())));
}
export async function getQuotaState(
  db: Db,
  serp: Pick<SerpClient, "getAccount">,
  now: Date,
) {
  const y = now.getUTCFullYear(),
    m = now.getUTCMonth();
  const start = new Date(Date.UTC(y, m, 1));
  const day = new Date(Date.UTC(y, m, now.getUTCDate()));
  const hour = new Date(day.getTime() + now.getUTCHours() * 3600000);
  const account = await serp.getAccount();
  const [usage] = await db
    .select({
      total: count(),
      today:
        sql<number>`count(*) filter (where ${gte(calls.calledAt, day)})`.mapWith(
          Number,
        ),
      thisHour:
        sql<number>`count(*) filter (where ${gte(calls.calledAt, hour)} and ${calls.engine}='google_hotels')`.mapWith(
          Number,
        ),
    })
    .from(calls)
    .where(
      and(
        eq(calls.success, true),
        eq(calls.cached, false),
        gte(calls.calledAt, start),
        lte(calls.calledAt, now),
      ),
    );
  return {
    creditsLeft: Math.max(
      0,
      account?.searchesLeft ?? FREE_PLAN_MONTHLY - (usage?.total ?? 0),
    ),
    resetAt: account?.resetAt ?? new Date(Date.UTC(y, m + 1, 1)),
    usedToday: usage?.today ?? 0,
    usedThisHour: usage?.thisHour ?? 0,
  };
}
