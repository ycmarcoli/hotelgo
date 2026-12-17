import { type Metadata } from "next";
import { SiteHeader } from "~/app/_components/site-header";
import Link from "next/link";

import { PLANS, type Plan, type PlanId } from "~/lib/plans";
import { auth } from "~/server/auth";
import {
  getBillingStatus,
  isBillingConfigured,
  syncStripeForUser,
  type BillingStatus,
} from "~/server/stripe";
import { buttonStyles } from "./_components/button-styles";
import { PlanButton } from "./_components/plan-button";

export const metadata: Metadata = {
  title: "Plans – HotelGo",
  description: "HotelGo plans: Nomad is free, Traveler is $10 a month.",
};

const heading = "font-heading font-bold tracking-[-0.03em]";

function formatDate(date: Date) {
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export default async function PricingPage({
  searchParams,
}: {
  searchParams: Promise<{ checkout?: string }>;
}) {
  const { checkout } = await searchParams;
  const session = await auth();
  const billingEnabled = isBillingConfigured();

  let status: BillingStatus | null = null;
  if (session?.user) {
    // Back from Checkout: pull the new subscription now rather than waiting
    // for the webhook, so the page already shows Traveler.
    if (checkout === "success" && billingEnabled) {
      await syncStripeForUser(session.user.id).catch((err: unknown) =>
        console.error("[stripe] Sync after checkout failed", err),
      );
    }
    status = await getBillingStatus(session.user.id);
  }

  const notice =
    checkout === "success" && status?.plan === "traveler"
      ? "You're on Traveler. Thanks for supporting HotelGo."
      : checkout === "success"
        ? "Payment received. Your plan will update in a moment, so refresh if it still says Nomad."
        : checkout === "canceled"
          ? "Checkout canceled. You haven't been charged."
          : null;

  return (
    <>
      <SiteHeader />

      <main className="mx-auto max-w-[920px] px-6 pt-10 pb-24">
        <h1 className={`${heading} text-[44px] leading-[1.05] sm:text-[56px]`}>
          Pick your plan
        </h1>
        <p className="mt-3 max-w-[520px] text-[17px] text-[#4e545b]">
          Start free. Upgrade when you travel more, and cancel anytime.
        </p>

        {notice && (
          <p
            role="status"
            className="mt-8 rounded-[18px] border border-[#e2e3de] bg-white px-5 py-4 text-[15px] font-medium"
          >
            {notice}
          </p>
        )}
        {!billingEnabled && (
          <p className="mt-8 rounded-[18px] border border-dashed border-[#e2e3de] px-5 py-4 text-[15px] text-[#4e545b]">
            Billing isn&apos;t set up on this server yet, so upgrading is turned
            off.
          </p>
        )}

        <div className="mt-10 grid gap-5 md:grid-cols-2">
          <PlanCard
            plan={PLANS.nomad}
            current={status?.plan === "nomad"}
            cta={
              <PlanCta
                planId="nomad"
                signedIn={Boolean(session)}
                status={status}
                billingEnabled={billingEnabled}
              />
            }
          />
          <PlanCard
            plan={PLANS.traveler}
            current={status?.plan === "traveler"}
            note={status?.plan === "traveler" ? renewalNote(status) : null}
            cta={
              <PlanCta
                planId="traveler"
                signedIn={Boolean(session)}
                status={status}
                billingEnabled={billingEnabled}
              />
            }
          />
        </div>

        <p className="mt-8 text-sm text-[#4e545b]">
          Prices in US dollars. Payments are handled by Stripe.
        </p>
      </main>
    </>
  );
}

function renewalNote(status: BillingStatus): string | null {
  if (status.status === "past_due") {
    return "Your last payment failed. Update your card to keep Traveler.";
  }
  if (!status.currentPeriodEnd) return null;
  const date = formatDate(status.currentPeriodEnd);
  return status.cancelAtPeriodEnd
    ? `Ends ${date}. You'll move to Nomad after that.`
    : `Renews ${date}.`;
}

function PlanCard({
  plan,
  current,
  note,
  cta,
}: {
  plan: Plan;
  current: boolean;
  note?: string | null;
  cta: React.ReactNode;
}) {
  return (
    <article
      aria-current={current ? "true" : undefined}
      className={`flex flex-col rounded-[18px] bg-white p-7 ${
        current ? "border-2 border-[#121417]" : "border border-[#e2e3de]"
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className={`${heading} text-[26px]`}>{plan.name}</h2>
        {current && (
          <span className="rounded-full bg-[#ecece7] px-3 py-1 text-[13px] font-semibold">
            Your plan
          </span>
        )}
      </div>
      <p className="mt-1 text-[15px] text-[#4e545b]">{plan.tagline}</p>

      <p className="mt-6 flex items-baseline gap-1.5">
        <span className={`${heading} text-[52px] leading-none text-[#0A7A4F]`}>
          ${plan.priceUsd}
        </span>
        <span className="text-[15px] text-[#4e545b]">
          {plan.priceUsd === 0 ? "forever" : "/ month"}
        </span>
      </p>

      <ul className="mt-6 flex flex-col gap-3 text-[15px]">
        {plan.features.map((feature) => (
          <li key={feature} className="flex items-start gap-2.5">
            <CheckIcon />
            {feature}
          </li>
        ))}
      </ul>

      <div className="mt-auto pt-8">
        {note && <p className="mb-3 text-sm text-[#4e545b]">{note}</p>}
        {cta}
      </div>
    </article>
  );
}

function PlanCta({
  planId,
  signedIn,
  status,
  billingEnabled,
}: {
  planId: PlanId;
  signedIn: boolean;
  status: BillingStatus | null;
  billingEnabled: boolean;
}) {
  if (!signedIn || !status) {
    return (
      <Link
        href={
          planId === "traveler"
            ? "/signin?callbackUrl=/upgrade"
            : "/signin?callbackUrl=/watches/new"
        }
        className={
          planId === "traveler" ? buttonStyles.primary : buttonStyles.secondary
        }
      >
        {planId === "traveler" ? "Sign in to upgrade" : "Sign in to start free"}
      </Link>
    );
  }

  const onTraveler = status.plan === "traveler";

  if (planId === "nomad") {
    if (!onTraveler) {
      return (
        <Link href="/watches/new" className={buttonStyles.secondary}>
          Create a watch
        </Link>
      );
    }
    // Downgrading means canceling Traveler, which happens in Stripe's portal.
    return billingEnabled ? (
      <PlanButton action="portal" variant="secondary">
        {status.cancelAtPeriodEnd ? "Manage billing" : "Switch to Nomad"}
      </PlanButton>
    ) : null;
  }

  if (!billingEnabled) {
    return (
      <button type="button" disabled className={buttonStyles.primary}>
        {onTraveler ? "Manage billing" : "Upgrade to Traveler"}
      </button>
    );
  }
  return onTraveler ? (
    <PlanButton action="portal" variant="primary">
      Manage billing
    </PlanButton>
  ) : (
    <PlanButton action="checkout" variant="primary">
      Upgrade to Traveler
    </PlanButton>
  );
}

function CheckIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="mt-0.5 size-[18px] shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}
