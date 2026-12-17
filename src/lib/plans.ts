/**
 * HotelGo plans. Safe to import from client and server code.
 *
 * Nomad is free and needs nothing in Stripe. Traveler is a monthly Stripe
 * subscription whose price is found by its lookup key, so no price ID has to
 * be copied into env vars. `pnpm stripe:setup` creates that price.
 */

export type PlanId = "nomad" | "traveler";
export const PLAN_LIMITS = {
  nomad: { area: 1, hotel: 0 },
  traveler: { area: 5, hotel: 20 },
} as const;
export function canCreateWatch(
  plan: PlanId,
  kind: "area" | "hotel",
  active: { area: number; hotel: number },
) {
  const limit = PLAN_LIMITS[plan][kind];
  if (!limit) return { ok: false, reason: "upgrade_required" } as const;
  if (active[kind] >= limit)
    return { ok: false, reason: "limit_reached" } as const;
  return { ok: true } as const;
}

export type Plan = {
  id: PlanId;
  name: string;
  tagline: string;
  /** Monthly price in whole US dollars. */
  priceUsd: number;
  features: string[];
};

/** Keep in sync with `TRAVELER_LOOKUP_KEY` in scripts/stripe-setup.ts. */
export const TRAVELER_PRICE_LOOKUP_KEY = "hotelgo_traveler_monthly";

/**
 * What each plan includes, from section 2 of
 * docs/superpowers/specs/2026-12-16-hotelgo-price-alerts-design.md.
 * Keep the numbers in sync with the watch limits the app enforces.
 */
export const PLANS: Record<PlanId, Plan> = {
  nomad: {
    id: "nomad",
    name: "Nomad",
    tagline: "Watch one destination for free.",
    priceUsd: 0,
    features: [
      "1 active area watch at a time",
      "One full price alert per account, with prices and booking links",
      "Later alerts show how many hotels match your budget",
    ],
  },
  traveler: {
    id: "traveler",
    name: "Traveler",
    tagline: "One good price drop can cover the month.",
    priceUsd: 10,
    features: [
      "Up to 5 active area watches",
      "Up to 20 active watches on specific hotels",
      "Every alert in full, with price, booking site and link",
      "Cancel anytime",
    ],
  },
};

/**
 * Stripe statuses that still grant Traveler. `past_due` keeps access while
 * Stripe retries a failed payment; once retries run out Stripe moves the
 * subscription to `canceled` or `unpaid` and the user drops to Nomad.
 */
const PAID_STATUSES = new Set(["active", "trialing", "past_due"]);

export function planForStatus(status: string | null | undefined): PlanId {
  return status && PAID_STATUSES.has(status) ? "traveler" : "nomad";
}
