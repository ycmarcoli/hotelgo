import { TRPCError } from "@trpc/server";

import { createTRPCRouter, protectedProcedure } from "~/server/api/trpc";
import {
  appOrigin,
  getBillingStatus,
  getOrCreateStripeCustomer,
  getPortalConfigurationId,
  getStripe,
  getTravelerPriceId,
  isBillingConfigured,
} from "~/server/stripe";

function requireBilling() {
  if (!isBillingConfigured()) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Billing isn't set up yet.",
    });
  }
}

export const billingRouter = createTRPCRouter({
  /** The signed-in user's plan. */
  status: protectedProcedure.query(async ({ ctx }) => ({
    ...(await getBillingStatus(ctx.session.user.id)),
    billingEnabled: isBillingConfigured(),
  })),

  /** Starts Stripe Checkout for Traveler and returns the page to send them to. */
  createCheckoutSession: protectedProcedure.mutation(async ({ ctx }) => {
    requireBilling();
    const { user } = ctx.session;

    const current = await getBillingStatus(user.id);
    if (current.plan === "traveler") {
      throw new TRPCError({
        code: "CONFLICT",
        message: "You're already on Traveler.",
      });
    }

    const origin = appOrigin(ctx.headers);
    const [customer, price] = await Promise.all([
      getOrCreateStripeCustomer(user),
      getTravelerPriceId(),
    ]);

    const session = await getStripe().checkout.sessions.create({
      mode: "subscription",
      customer,
      client_reference_id: user.id,
      line_items: [{ price, quantity: 1 }],
      allow_promotion_codes: true,
      subscription_data: { metadata: { userId: user.id } },
      success_url: `${origin}/pricing?checkout=success`,
      cancel_url: `${origin}/pricing?checkout=canceled`,
    });

    if (!session.url) {
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "Stripe didn't return a checkout page.",
      });
    }
    return { url: session.url };
  }),

  /** Opens Stripe's billing portal to change card, see invoices or cancel. */
  createPortalSession: protectedProcedure.mutation(async ({ ctx }) => {
    requireBilling();
    const { user } = ctx.session;

    const status = await getBillingStatus(user.id);
    if (!status.hasBillingAccount) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "There's no billing account to manage yet.",
      });
    }

    const [customer, configuration] = await Promise.all([
      getOrCreateStripeCustomer(user),
      getPortalConfigurationId(),
    ]);
    const session = await getStripe().billingPortal.sessions.create({
      customer,
      configuration,
      return_url: `${appOrigin(ctx.headers)}/pricing`,
    });
    return { url: session.url };
  }),
});
