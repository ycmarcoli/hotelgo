/**
 * HotelGo plans. Safe to import from client and server code.
 *
 * Nomad is free and needs nothing in Stripe. Traveler is a monthly Stripe
 * subscription whose price is found by its lookup key, so no price ID has to
 * be copied into env vars. `pnpm stripe:setup` creates that price.
 */

export type PlanId = "nomad" | "traveler";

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

// TODO: replace the feature lists with what each plan actually includes.
export const PLANS: Record<PlanId, Plan> = {
  nomad: {
    id: "nomad",
    name: "Nomad",
    tagline: "Find the cheapest stay, free.",
    priceUsd: 0,
    features: ["Search and compare hotel prices", "Free forever"],
  },
  traveler: {
    id: "traveler",
    name: "Traveler",
    tagline: "For people who travel often.",
    priceUsd: 10,
    features: ["Everything in Nomad", "Cancel anytime"],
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
