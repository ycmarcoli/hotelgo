import { expect, test, vi } from "vitest";

import { createCheckoutUrl, createPortalUrl } from "~/lib/billing/stripe";
import { db } from "~/server/db";
import { users } from "~/server/db/schema";
import { getBillingStatus, syncStripeCustomer } from "~/server/stripe";

vi.mock("server-only", () => ({}));
vi.mock("~/env", () => ({
  env: {
    APP_URL: "https://hotel.test/",
    STRIPE_PRICE_TRAVELER: "price_traveler",
    STRIPE_SECRET_KEY: "testing-only",
  },
}));
vi.mock("~/server/db", async () => {
  const { createTestDb } = await import("~/lib/db/test-db");
  return { db: await createTestDb() };
});

const stripe = vi.hoisted(() => ({
  customers: { create: vi.fn().mockResolvedValue({ id: "cus_checkout" }) },
  checkout: {
    sessions: {
      create: vi.fn().mockResolvedValue({ url: "https://checkout.test" }),
    },
  },
  billingPortal: {
    configurations: { list: vi.fn().mockResolvedValue({ data: [] }) },
    sessions: {
      create: vi.fn().mockResolvedValue({ url: "https://portal.test" }),
    },
  },
  subscriptions: { list: vi.fn() },
}));
vi.mock("stripe", () => ({
  default: class {
    constructor() {
      return stripe;
    }
  },
}));

test("checkout and portal reuse the customer's account and return to the right page", async () => {
  const [user] = await db
    .insert(users)
    .values({ email: "nomad@example.com" })
    .returning();
  expect(await createCheckoutUrl(db, user!)).toBe("https://checkout.test");
  await createCheckoutUrl(db, user!);
  expect(stripe.customers.create).toHaveBeenCalledTimes(1);
  expect(stripe.checkout.sessions.create).toHaveBeenCalledWith(
    expect.objectContaining({
      mode: "subscription",
      customer: "cus_checkout",
      line_items: [{ price: "price_traveler", quantity: 1 }],
      success_url: "https://hotel.test/dashboard?upgraded=1",
      cancel_url: "https://hotel.test/upgrade",
    }),
  );
  const [account] = await db.select().from(users);
  expect(account?.stripeCustomerId).toBe("cus_checkout");
  expect(await createPortalUrl({ stripeCustomerId: "cus_checkout" })).toBe(
    "https://portal.test",
  );
  expect(stripe.billingPortal.sessions.create).toHaveBeenCalledWith(
    expect.objectContaining({
      customer: "cus_checkout",
      return_url: "https://hotel.test/account",
    }),
  );

  const active = {
    id: "sub_paid",
    status: "active",
    items: {
      data: [
        { price: { id: "price_traveler" }, current_period_end: 1900000000 },
      ],
    },
    cancel_at_period_end: true,
  };
  // A future cancellation keeps access, but another subscription on the same
  // account must not keep Traveler running once its own period ends.
  stripe.subscriptions.list.mockResolvedValueOnce({ data: [active] });
  await syncStripeCustomer("cus_checkout");
  expect(await getBillingStatus(user!.id)).toMatchObject({
    plan: "traveler",
    cancelAtPeriodEnd: true,
  });
  stripe.subscriptions.list.mockResolvedValueOnce({
    data: [
      { ...active, status: "canceled" },
      {
        ...active,
        id: "sub_other",
        items: { data: [{ price: { id: "price_other" } }] },
      },
    ],
  });
  await syncStripeCustomer("cus_checkout");
  expect(await getBillingStatus(user!.id)).toMatchObject({
    plan: "nomad",
    status: "canceled",
  });
});
