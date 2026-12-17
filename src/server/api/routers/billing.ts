import { TRPCError } from "@trpc/server";

import { createCheckoutUrl, createPortalUrl } from "~/lib/billing/stripe";
import { createTRPCRouter, protectedProcedure } from "~/server/api/trpc";
import {
  appOrigin,
  getBillingStatus,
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

    return {
      url: await createCheckoutUrl(ctx.db, user, appOrigin(ctx.headers)),
    };
  }),

  /** Opens Stripe's billing portal to change card, see invoices or cancel. */
  createPortalSession: protectedProcedure.mutation(async ({ ctx }) => {
    requireBilling();
    const { user } = ctx.session;

    const customer = await ctx.db.query.subscriptions.findFirst({
      where: (sub, { eq }) => eq(sub.userId, user.id),
      columns: { stripeCustomerId: true },
    });
    if (!customer) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "There's no billing account to manage yet.",
      });
    }
    return { url: await createPortalUrl(customer, appOrigin(ctx.headers)) };
  }),
});
