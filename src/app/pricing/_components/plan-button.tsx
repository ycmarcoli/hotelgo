"use client";

import { useState } from "react";

import { api } from "~/trpc/react";

import { buttonStyles } from "./button-styles";

/**
 * Sends the user to Stripe: Checkout to upgrade, or the billing portal to
 * manage, downgrade or cancel.
 */
export function PlanButton({
  action,
  variant,
  children,
}: {
  action: "checkout" | "portal";
  variant: keyof typeof buttonStyles;
  children: React.ReactNode;
}) {
  const [error, setError] = useState<string | null>(null);
  const handlers = {
    onSuccess: ({ url }: { url: string }) => window.location.assign(url),
    onError: (e: { message: string }) => setError(e.message),
  };
  const checkout = api.billing.createCheckoutSession.useMutation(handlers);
  const portal = api.billing.createPortalSession.useMutation(handlers);
  const mutation = action === "checkout" ? checkout : portal;
  // Stays "pending" through the redirect so the button can't be pressed twice.
  const busy = mutation.isPending || mutation.isSuccess;

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        className={buttonStyles[variant]}
        disabled={busy}
        onClick={() => {
          setError(null);
          mutation.mutate();
        }}
      >
        {busy ? "Opening Stripe..." : children}
      </button>
      {error && (
        <p role="alert" className="text-sm text-[oklch(0.577_0.245_27.325)]">
          {error}
        </p>
      )}
    </div>
  );
}
