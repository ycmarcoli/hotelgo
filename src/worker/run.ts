import type { Db } from "~/lib/db/client";
import type { AlertChannel } from "~/lib/email/channel";
import type { SerpClient } from "~/lib/serpapi/client";
import { areaParams, hotelParams } from "~/lib/serpapi/params";
import {
  getQuotaState,
  hourlyBudget,
  dailyAllowance,
} from "~/lib/quota/budget";
import { recordChecks, type Checked } from "./checks";
import { endExpiredWatches, selectDueChecks, HOUR } from "./schedule";
import { deliver, pendingRecipients } from "./delivery";

export type RunReport = {
  searchesUsed: number;
  failures: number;
  creditsLeft: number;
  alertsCreated: number;
  emailsSent: number;
  overdueTraveler: number;
};
type Deps = {
  db: Db;
  serp: SerpClient;
  channel: AlertChannel;
  now: Date;
  log?: (msg: string, data?: object) => void;
};
function request(w: Checked["watch"], serp: SerpClient) {
  const stay = {
    adults: w.adults,
    childrenAges: w.childrenAges,
    checkIn: w.checkIn,
    checkOut: w.checkOut,
  };
  if (w.kind === "hotel") {
    const q = { ...stay, propertyToken: w.propertyToken! };
    return {
      key: JSON.stringify(hotelParams(q)),
      fetch: () => serp.checkHotel(q),
    };
  }
  const q = {
    ...stay,
    placeQuery: w.placeQuery!,
    maxPricePerNight: w.maxPricePerNight,
    minHotelClass: w.minHotelClass,
    minGuestRating: w.minGuestRating,
    amenities: w.amenities,
    freeCancellationOnly: w.freeCancellationOnly,
  };
  return {
    key: JSON.stringify(areaParams(q)),
    fetch: () => serp.searchArea(q),
  };
}

export async function runOnce({
  db,
  serp,
  channel,
  now,
  log = () => undefined,
}: Deps): Promise<RunReport> {
  const report = {
    searchesUsed: 0,
    failures: 0,
    creditsLeft: 0,
    alertsCreated: 0,
    emailsSent: 0,
    overdueTraveler: 0,
  };
  await endExpiredWatches(db, now);
  const attempted = new Set<string>();
  async function send(userId: string) {
    if (attempted.has(userId)) return;
    attempted.add(userId);
    try {
      if (await deliver(db, channel, userId, now)) report.emailsSent++;
    } catch {
      report.failures++;
      log("Email delivery failed. Will retry on the next run.");
    }
  }
  for (const { userId } of await pendingRecipients(db)) await send(userId);

  const quota = await getQuotaState(db, serp, now);
  report.creditsLeft = quota.creditsLeft;
  const daily = dailyAllowance({ ...quota, now });
  const budget =
    Math.min(
      50,
      hourlyBudget({
        daily,
        usedToday: quota.usedToday - quota.usedThisHour,
        now,
      }),
    ) - quota.usedThisHour;
  if (budget <= 0) log("quota: no searches this hour");
  const groups = new Map<
    string,
    { fetch: ReturnType<typeof request>["fetch"]; watches: Checked["watch"][] }
  >();
  for (const { watch } of await selectDueChecks(db, now)) {
    if (budget <= 0) break;
    const { key, fetch } = request(watch, serp);
    const existing = groups.get(key);
    if (existing) existing.watches.push(watch);
    else if (groups.size < budget) groups.set(key, { fetch, watches: [watch] });
  }
  const checked = new Map<string, Checked[]>();
  for (const group of groups.values()) {
    const result = await group.fetch();
    if (!result.ok) {
      report.failures++;
      log("Hotel search failed");
      continue;
    }
    if (!result.cached) {
      report.searchesUsed++;
      report.creditsLeft--;
    }
    const offers = (
      Array.isArray(result.data)
        ? result.data
        : result.data
          ? [result.data]
          : []
    ).filter((o) => o.lowestPrice !== null && o.lowestPrice > 0);
    if (!offers.length) {
      report.failures++;
      continue;
    }
    for (const watch of group.watches) {
      const list = checked.get(watch.userId) ?? [];
      list.push({ watch, offers });
      checked.set(watch.userId, list);
    }
  }
  for (const [userId, checks] of checked) {
    const created = await recordChecks(db, userId, checks, now);
    report.alertsCreated += created;
    if (created) await send(userId);
  }
  report.overdueTraveler = (await selectDueChecks(db, now)).filter(
    ({ priority, watch }) =>
      priority === 1 &&
      +now - +(watch.lastCheckedAt ?? watch.createdAt) > 36 * HOUR,
  ).length;
  if (report.overdueTraveler)
    log("Traveler watches overdue — consider a paid SerpApi plan");
  log("Run complete", report);
  return report;
}
