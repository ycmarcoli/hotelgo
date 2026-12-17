import "server-only";

import { eq } from "drizzle-orm";
import Stripe from "stripe";

import { env } from "~/env";
import { applySubscriptionChange } from "~/lib/billing/subscription";
import { type Db } from "~/lib/db/client";
import {
  planForStatus,
  TRAVELER_PRICE_LOOKUP_KEY,
  type PlanId,
} from "~/lib/plans";
import { db } from "~/server/db";
import { subscriptions, users } from "~/server/db/schema";

/** Marks the billing portal configuration that `pnpm stripe:setup` creates. */
export const PORTAL_CONFIG_METADATA_KEY = "hotelgo_portal";

export class BillingNotConfiguredError extends Error {
  constructor(what: string) {
    super(`${what} is not set. See "Stripe billing" in the README.`);
    this.name = "BillingNotConfiguredError";
  }
}

let stripeClient: Stripe | undefined;

export function isBillingConfigured() {
  return Boolean(env.STRIPE_SECRET_KEY);
}

export function getStripe(): Stripe {
  if (!env.STRIPE_SECRET_KEY) {
    throw new BillingNotConfiguredError("STRIPE_SECRET_KEY");
  }
  stripeClient ??= new Stripe(env.STRIPE_SECRET_KEY, {
    appInfo: { name: "HotelGo" },
  });
  return stripeClient;
}

let travelerPriceId: string | undefined;

/** An explicit Traveler price overrides the lookup key from stripe:setup. */
export async function getTravelerPriceId(): Promise<string> {
  if (env.STRIPE_PRICE_TRAVELER) return env.STRIPE_PRICE_TRAVELER;
  if (travelerPriceId) return travelerPriceId;
  const { data } = await getStripe().prices.list({
    lookup_keys: [TRAVELER_PRICE_LOOKUP_KEY],
    active: true,
    limit: 1,
  });
  const price = data[0];
  if (!price) {
    throw new Error(
      `No active Stripe price has the lookup key "${TRAVELER_PRICE_LOOKUP_KEY}". Run \`pnpm stripe:setup\`.`,
    );
  }
  travelerPriceId = price.id;
  return price.id;
}

let portalConfigId: string | null | undefined;

/**
 * The portal configuration made by `pnpm stripe:setup`, or undefined to fall
 * back to the account's default configuration from the dashboard.
 */
export async function getPortalConfigurationId(): Promise<string | undefined> {
  if (portalConfigId === undefined) {
    const { data } = await getStripe().billingPortal.configurations.list({
      active: true,
      limit: 100,
    });
    portalConfigId =
      data.find((c) => c.metadata?.[PORTAL_CONFIG_METADATA_KEY] === "true")
        ?.id ?? null;
  }
  return portalConfigId ?? undefined;
}

/**
 * Returns the user's Stripe customer, creating it (and their billing row) the
 * first time. The idempotency key stops two quick checkout clicks from
 * creating two customers.
 */
export async function getOrCreateStripeCustomer(
  database: Db,
  user: {
    id: string;
    email?: string | null;
    name?: string | null;
  },
): Promise<string> {
  const existing = await database.query.subscriptions.findFirst({
    where: eq(subscriptions.userId, user.id),
    columns: { stripeCustomerId: true },
  });
  if (existing) return existing.stripeCustomerId;

  const customer = await getStripe().customers.create(
    {
      email: user.email ?? undefined,
      name: user.name ?? undefined,
      metadata: { userId: user.id },
    },
    { idempotencyKey: `hotelgo-customer-${user.id}` },
  );

  return database.transaction(async (tx) => {
    const [owner] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, user.id))
      .for("update");
    if (!owner) throw new Error("Account no longer exists.");
    await tx
      .insert(subscriptions)
      .values({ userId: user.id, stripeCustomerId: customer.id })
      .onConflictDoNothing({ target: subscriptions.userId });
    // Another request may have inserted the row first; the stored one wins.
    const [row] = await tx
      .select({ stripeCustomerId: subscriptions.stripeCustomerId })
      .from(subscriptions)
      .where(eq(subscriptions.userId, user.id));
    if (!row) throw new Error("Could not save Stripe customer.");
    await tx.update(users).set(row).where(eq(users.id, user.id));
    return row.stripeCustomerId;
  });
}

const PAID_FIRST: Record<string, number> = {
  active: 0,
  trialing: 0,
  past_due: 1,
};

/** The subscription that decides the plan: paid ones first, then newest. */
function pickSubscription(subs: Stripe.Subscription[]) {
  return [...subs].sort(
    (a, b) =>
      (PAID_FIRST[a.status] ?? 2) - (PAID_FIRST[b.status] ?? 2) ||
      b.created - a.created,
  )[0];
}

/**
 * Copies a customer's current subscription from Stripe into the database.
 *
 * Every webhook calls this instead of applying the event's own payload, so
 * events arriving late, twice or out of order can't leave stale state.
 */
export async function syncStripeCustomer(customerId: string) {
  const { data } = await getStripe().subscriptions.list({
    customer: customerId,
    status: "all",
    limit: 10,
  });
  const priceId = await getTravelerPriceId();
  const sub = pickSubscription(
    data.filter((sub) =>
      sub.items.data.some((item) => item.price.id === priceId),
    ),
  );

  const periodEnds = sub?.items.data.map((i) => i.current_period_end) ?? [];
  const values = sub
    ? {
        stripeSubscriptionId: sub.id,
        stripePriceId: priceId,
        status: sub.status,
        currentPeriodEnd: periodEnds.length
          ? new Date(Math.max(...periodEnds) * 1000)
          : null,
        // The portal may cancel with a date (`cancel_at`) instead of the flag.
        cancelAtPeriodEnd: sub.cancel_at_period_end || sub.cancel_at !== null,
      }
    : {
        stripeSubscriptionId: null,
        stripePriceId: null,
        status: null,
        currentPeriodEnd: null,
        cancelAtPeriodEnd: false,
      };

  await applySubscriptionChange(db, {
    stripeCustomerId: customerId,
    ...values,
  });
}

export async function syncStripeForUser(userId: string) {
  const row = await db.query.subscriptions.findFirst({
    where: eq(subscriptions.userId, userId),
    columns: { stripeCustomerId: true },
  });
  if (row) await syncStripeCustomer(row.stripeCustomerId);
}

export type BillingStatus = {
  plan: PlanId;
  status: string | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  /** Has a Stripe customer, so the billing portal can open. */
  hasBillingAccount: boolean;
};

export async function getBillingStatus(userId: string): Promise<BillingStatus> {
  const row = await db.query.subscriptions.findFirst({
    where: eq(subscriptions.userId, userId),
  });
  return {
    plan: planForStatus(row?.status),
    status: row?.status ?? null,
    currentPeriodEnd: row?.currentPeriodEnd ?? null,
    cancelAtPeriodEnd: row?.cancelAtPeriodEnd ?? false,
    hasBillingAccount: Boolean(row),
  };
}

/** Base URL for Stripe redirects: APP_URL, else this request's origin. */
export function appOrigin(headers: Headers): string {
  if (env.APP_URL) return env.APP_URL.replace(/\/$/, "");
  const host = headers.get("x-forwarded-host") ?? headers.get("host");
  const proto = headers.get("x-forwarded-proto") ?? "http";
  if (!host) throw new Error("Cannot work out the app URL; set APP_URL.");
  return `${proto}://${host}`;
}
