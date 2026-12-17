import { eq } from "drizzle-orm";
import { type Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { SiteHeader } from "~/app/_components/site-header";
import { PlanButton } from "~/app/pricing/_components/plan-button";
import { Button } from "~/components/ui/button";
import { PLANS } from "~/lib/plans";
import { requireUser } from "~/lib/session";
import { signOut } from "~/server/auth";
import { db } from "~/server/db";
import { users } from "~/server/db/schema";
import { isBillingConfigured } from "~/server/stripe";

export const metadata: Metadata = { title: "Account – HotelGo" };

function timezones(current: string) {
  return new Set(["UTC", current, ...Intl.supportedValuesOf("timeZone")]);
}

async function updatePreferences(data: FormData) {
  "use server";
  const user = await requireUser("/account");
  const timezone = data.get("timezone");
  if (typeof timezone !== "string" || !timezones(user.timezone).has(timezone)) {
    redirect("/account?error=timezone");
  }
  await db
    .update(users)
    .set({
      timezone,
      emailAlertsEnabled: data.get("emailAlertsEnabled") === "on",
    })
    .where(eq(users.id, user.id));
  redirect("/account?saved=1");
}

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; error?: string }>;
}) {
  const user = await requireUser("/account");
  const { saved, error } = await searchParams;
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-2xl space-y-5 px-5 pt-10 pb-20">
        <h1 className="font-heading text-4xl font-bold tracking-tight sm:text-5xl">
          Account
        </h1>
        <section className="bg-card space-y-5 rounded-2xl border p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-heading text-xl font-bold">
                {PLANS[user.plan].name} plan
              </h2>
              <p className="text-muted-foreground break-all">{user.email}</p>
            </div>
            {user.plan === "nomad" && (
              <Button asChild size="pill">
                <Link href="/upgrade">Upgrade to Traveler</Link>
              </Button>
            )}
          </div>
          {user.stripeCustomerId && isBillingConfigured() && (
            <PlanButton action="portal" variant="secondary">
              Manage billing
            </PlanButton>
          )}
        </section>
        <form
          action={updatePreferences}
          className="bg-card space-y-6 rounded-2xl border p-6 sm:p-8"
        >
          <h2 className="font-heading text-xl font-bold">Alert preferences</h2>
          <label className="flex items-start gap-3">
            <input
              name="emailAlertsEnabled"
              type="checkbox"
              className="accent-primary mt-1 size-5 shrink-0"
              defaultChecked={user.emailAlertsEnabled}
            />
            <span>
              <span className="font-medium">Email me when prices drop</span>
              <span className="text-muted-foreground mt-1 block text-sm">
                With email turned off, watches keep running and alerts still
                appear on your dashboard.
              </span>
            </span>
          </label>
          <label className="block space-y-2">
            <span className="font-medium">Time zone</span>
            <select
              name="timezone"
              defaultValue={user.timezone}
              className="border-input bg-background h-12 w-full rounded-lg border px-3"
            >
              {[...timezones(user.timezone)].map((zone) => (
                <option key={zone} value={zone}>
                  {zone.replaceAll("_", " ")}
                </option>
              ))}
            </select>
          </label>
          <div className="flex flex-wrap items-center gap-4">
            <Button type="submit" size="pill">
              Save preferences
            </Button>
            {saved === "1" && <p role="status">Preferences saved.</p>}
            {error && <p role="alert">Choose a time zone from the list.</p>}
          </div>
        </form>
        <form
          action={async () => {
            "use server";
            await signOut({ redirectTo: "/" });
          }}
        >
          <Button type="submit" variant="link">
            Sign out
          </Button>
        </form>
      </main>
    </>
  );
}
