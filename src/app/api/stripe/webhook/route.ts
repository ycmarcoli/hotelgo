import type Stripe from "stripe";

import { env } from "~/env";
import {
  getStripe,
  isBillingConfigured,
  syncStripeCustomer,
} from "~/server/stripe";

/**
 * Stripe webhook. Point Stripe at /api/stripe/webhook (or run
 * `stripe listen --forward-to localhost:3000/api/stripe/webhook`).
 *
 * Every event below only tells us *which customer* changed. We then re-read
 * that customer's subscription from Stripe, so ordering and retries are safe.
 */
const SYNC_EVENTS = new Set<Stripe.Event.Type>([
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
]);

function customerIdOf(event: Stripe.Event): string | null {
  const { customer } = event.data.object as {
    customer?: string | { id: string } | null;
  };
  if (!customer) return null;
  return typeof customer === "string" ? customer : customer.id;
}

export async function POST(req: Request) {
  if (!isBillingConfigured() || !env.STRIPE_WEBHOOK_SECRET) {
    return new Response("Stripe billing is not configured", { status: 503 });
  }

  const signature = req.headers.get("stripe-signature");
  if (!signature) {
    return new Response("Missing stripe-signature header", { status: 400 });
  }

  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(
      await req.text(),
      signature,
      env.STRIPE_WEBHOOK_SECRET,
    );
  } catch (err) {
    console.warn("[stripe] Webhook signature check failed", err);
    return new Response("Invalid signature", { status: 400 });
  }

  if (SYNC_EVENTS.has(event.type)) {
    const customerId = customerIdOf(event);
    if (customerId) {
      try {
        await syncStripeCustomer(customerId);
      } catch (err) {
        // A 500 makes Stripe retry the event later.
        console.error(`[stripe] Sync failed for ${event.type}`, err);
        return new Response("Sync failed", { status: 500 });
      }
    }
  }

  return Response.json({ received: true });
}
