import { env } from "~/env";
import { type Db } from "~/lib/db/client";
import {
  getOrCreateStripeCustomer,
  getPortalConfigurationId,
  getStripe,
  getTravelerPriceId,
} from "~/server/stripe";

function configuredOrigin() {
  if (!env.APP_URL) throw new Error("Set APP_URL for Stripe redirects.");
  return env.APP_URL.replace(/\/$/, "");
}

export async function createCheckoutUrl(
  db: Db,
  user: {
    id: string;
    email?: string | null;
    name?: string | null;
    stripeCustomerId?: string | null;
  },
  origin = configuredOrigin(),
): Promise<string> {
  const [customer, price] = await Promise.all([
    getOrCreateStripeCustomer(db, user),
    getTravelerPriceId(),
  ]);
  const session = await getStripe().checkout.sessions.create({
    mode: "subscription",
    customer,
    client_reference_id: user.id,
    line_items: [{ price, quantity: 1 }],
    allow_promotion_codes: true,
    subscription_data: { metadata: { userId: user.id } },
    success_url: origin + "/dashboard?upgraded=1",
    cancel_url: origin + "/upgrade",
  });
  if (!session.url) throw new Error("Stripe didn't return a checkout page.");
  return session.url;
}

export async function createPortalUrl(
  user: { stripeCustomerId: string },
  origin = configuredOrigin(),
): Promise<string> {
  const session = await getStripe().billingPortal.sessions.create({
    customer: user.stripeCustomerId,
    configuration: await getPortalConfigurationId(),
    return_url: origin + "/account",
  });
  return session.url;
}
