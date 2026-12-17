/**
 * One-time Stripe setup for HotelGo. Safe to run again: it only creates what
 * is missing.
 *
 *   pnpm stripe:setup
 *   pnpm stripe:setup --webhook-url=https://your-domain/api/stripe/webhook
 *   pnpm stripe:setup --live      (required when STRIPE_SECRET_KEY is live)
 *
 * Creates:
 *   1. The "HotelGo Traveler" product with a $10/month price, found by the app
 *      through its lookup key.
 *   2. A billing portal configuration (update card, invoices, cancel at
 *      period end) that the app uses for "Manage billing".
 *   3. With --webhook-url: a webhook endpoint, and prints its signing secret.
 *
 * Runs on Node's built-in TypeScript support, so it imports nothing from src/.
 * Keep the constants below in sync with src/lib/plans.ts, src/server/stripe.ts
 * and src/app/api/stripe/webhook/route.ts.
 */
import Stripe from "stripe";

const TRAVELER_LOOKUP_KEY = "hotelgo_traveler_monthly";
const TRAVELER_PRICE_CENTS = 1000;
const PORTAL_METADATA_KEY = "hotelgo_portal";
const WEBHOOK_EVENTS: Stripe.WebhookEndpointCreateParams.EnabledEvent[] = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
  "customer.subscription.pending_update_applied",
  "customer.subscription.pending_update_expired",
  "invoice.paid",
  "invoice.payment_failed",
  "invoice.payment_action_required",
  "invoice.marked_uncollectible",
];

const args = process.argv.slice(2);
const webhookUrl = args
  .find((a) => a.startsWith("--webhook-url="))
  ?.slice("--webhook-url=".length);

const key = process.env.STRIPE_SECRET_KEY;
if (!key) {
  console.error("STRIPE_SECRET_KEY is not set in .env.");
  process.exit(1);
}
const live = key.startsWith("sk_live_") || key.startsWith("rk_live_");
if (live && !args.includes("--live")) {
  console.error("That's a live key. Re-run with --live if you mean it.");
  process.exit(1);
}

const stripe = new Stripe(key);
console.log(`Setting up Stripe (${live ? "LIVE" : "test"} mode)\n`);

// 1. Traveler product and price
const { data: prices } = await stripe.prices.list({
  lookup_keys: [TRAVELER_LOOKUP_KEY],
  active: true,
  limit: 1,
});
if (prices[0]) {
  console.log(`- Traveler price already exists: ${prices[0].id}`);
} else {
  const product = await stripe.products.create({
    name: "HotelGo Traveler",
    description: "The HotelGo Traveler plan, billed monthly.",
    metadata: { plan: "traveler" },
  });
  const price = await stripe.prices.create({
    product: product.id,
    currency: "usd",
    unit_amount: TRAVELER_PRICE_CENTS,
    recurring: { interval: "month" },
    lookup_key: TRAVELER_LOOKUP_KEY,
    nickname: "Traveler monthly",
  });
  console.log(`- Created Traveler product ${product.id} and price ${price.id}`);
}

// 2. Billing portal configuration
const { data: configs } = await stripe.billingPortal.configurations.list({
  active: true,
  limit: 100,
});
const portal = configs.find(
  (c) => c.metadata?.[PORTAL_METADATA_KEY] === "true",
);
if (portal) {
  console.log(`- Billing portal configuration already exists: ${portal.id}`);
} else {
  const created = await stripe.billingPortal.configurations.create({
    name: "HotelGo",
    metadata: { [PORTAL_METADATA_KEY]: "true" },
    business_profile: { headline: "Manage your HotelGo plan" },
    features: {
      customer_update: { enabled: true, allowed_updates: ["email", "address"] },
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      subscription_cancel: {
        enabled: true,
        mode: "at_period_end",
        cancellation_reason: {
          enabled: true,
          options: ["too_expensive", "unused", "missing_features", "other"],
        },
      },
    },
  });
  console.log(`- Created billing portal configuration ${created.id}`);
}

// 3. Webhook endpoint (production / staging)
if (webhookUrl) {
  const { data: endpoints } = await stripe.webhookEndpoints.list({
    limit: 100,
  });
  const existing = endpoints.find((e) => e.url === webhookUrl);
  if (existing) {
    console.log(
      `- Webhook endpoint already exists: ${existing.id}. Its signing secret is shown in the Stripe dashboard.`,
    );
  } else {
    const endpoint = await stripe.webhookEndpoints.create({
      url: webhookUrl,
      enabled_events: WEBHOOK_EVENTS,
      description: "HotelGo billing",
    });
    console.log(`- Created webhook endpoint ${endpoint.id} -> ${webhookUrl}`);
    console.log(
      `  Set STRIPE_WEBHOOK_SECRET=${endpoint.secret} on that deployment. Stripe won't show it again here.`,
    );
  }
} else {
  console.log(
    "\nLocal webhooks: run `stripe listen --forward-to localhost:3000/api/stripe/webhook`\n" +
      "and put the whsec_... it prints in .env as STRIPE_WEBHOOK_SECRET.",
  );
}

console.log("\nDone.");
