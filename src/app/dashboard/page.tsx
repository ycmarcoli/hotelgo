import Link from "next/link";
import {
  ArrowUpRight,
  Bell,
  Building2,
  MapPin,
  Plus,
  LockKeyhole,
} from "lucide-react";
import { SiteHeader } from "~/app/_components/site-header";
import { Button } from "~/components/ui/button";
import { requireUser } from "~/lib/session";
import { db } from "~/server/db";
import { getDashboard } from "~/lib/dashboard/queries";
import { priceLabel } from "~/lib/email/render";
import { PLANS } from "~/lib/plans";
import { isBillingConfigured, syncStripeForUser } from "~/server/stripe";
import { book, remove, copyHotel } from "./actions";

export const metadata = { title: "My watches – HotelGo" };

export default async function Dashboard({
  searchParams,
}: {
  searchParams: Promise<{ upgraded?: string; issue?: string; added?: string }>;
}) {
  const user = await requireUser();
  const { upgraded, issue, added } = await searchParams;
  if (
    upgraded === "1" &&
    isBillingConfigured() &&
    user.stripeCustomerId &&
    user.plan === "nomad"
  )
    await syncStripeForUser(user.id).catch(() =>
      console.warn("Waiting for Stripe webhook"),
    );
  const { plan, watches } = await getDashboard(db, user.id);
  const traveler = plan === "traveler";
  const format = new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: user.timezone,
  });
  const dates = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  const notice =
    issue === "limit_reached"
      ? "You’ve reached the active hotel watch limit."
      : issue === "expired"
        ? "These dates have passed. Create a watch for a future stay."
        : issue
          ? "That alert is no longer available."
          : added === "1"
            ? "Hotel watch added."
            : upgraded === "1"
              ? traveler
                ? "Traveler is active. Your full alert history is available."
                : "Waiting for your subscription to update. Refresh in a moment."
              : "";
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-4xl px-5 pt-8 pb-24 sm:pt-14">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="font-heading text-4xl font-bold tracking-tight sm:text-5xl">
            My watches
          </h1>
          <Button asChild size="pill">
            <Link href="/watches/new">
              <Plus /> New watch
            </Link>
          </Button>
        </div>
        <p className="text-muted-foreground mt-3 mb-8 text-sm">
          {PLANS[plan].name} ·{" "}
          {watches.filter((w) => w.status === "active").length} active · USD{" "}
          {priceLabel} · {user.timezone}
        </p>
        {notice && (
          <p
            role="status"
            className="bg-near-soft text-near-ink mb-4 rounded-xl p-4"
          >
            {notice}
          </p>
        )}
        {!user.emailAlertsEnabled && (
          <p className="mb-5 rounded-xl bg-amber-50 p-4">
            Alert emails are off.{" "}
            <Link className="underline" href="/account">
              Update preferences
            </Link>
          </p>
        )}
        {!watches.length && (
          <section className="bg-card rounded-3xl border px-6 py-14 text-center">
            <Bell className="text-deal mx-auto mb-4 size-8" />
            <h2 className="font-heading text-2xl font-bold">
              Where are you headed?
            </h2>
            <p className="text-muted-foreground mx-auto my-4 max-w-sm">
              Tell us your dates and nightly budget. We’ll check for matches and
              email you when we find one.
            </p>
            <Button variant="ink-outline" asChild size="pill">
              <Link href="/">Describe a trip</Link>
            </Button>
          </section>
        )}
        <div className="space-y-6">
          {watches.map((w) => {
            const guests = w.adults + w.children;
            const Icon = w.kind === "hotel" ? Building2 : MapPin;
            const hidden = w.alerts.filter((a) => a.hidden).length;
            return (
              <article
                key={w.id}
                className="bg-card rounded-3xl border p-5 sm:p-7"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-muted-foreground flex items-center gap-2 text-xs font-semibold tracking-wide uppercase">
                      <Icon size={15} />
                      {w.kind} watch
                      <span
                        className={
                          w.status === "active"
                            ? "bg-deal-soft text-deal-ink rounded-full px-2 py-1"
                            : "bg-muted rounded-full px-2 py-1"
                        }
                      >
                        {w.status}
                      </span>
                    </div>
                    <h2 className="font-heading mt-2 text-2xl font-bold wrap-anywhere">
                      {w.title}
                    </h2>
                    <p className="mt-1 text-sm">
                      {dates.formatRange(
                        new Date(w.checkIn),
                        new Date(w.checkOut),
                      )}{" "}
                      · {guests} guest{guests === 1 ? "" : "s"} · ${w.budget}{" "}
                      budget
                    </p>
                  </div>
                  {w.latestLowestPrice !== null && (
                    <div>
                      <p className="text-muted-foreground text-sm">
                        Latest low · {priceLabel}
                      </p>
                      <strong className="font-heading text-deal text-3xl">
                        ${w.latestLowestPrice}
                      </strong>
                    </div>
                  )}
                </div>
                <p className="text-muted-foreground mt-3 text-sm">
                  Last checked ·{" "}
                  {w.lastCheckedAt
                    ? format.format(w.lastCheckedAt)
                    : "No checks yet"}
                </p>
                {w.status === "paused" && (
                  <p className="mt-3 text-sm">
                    {w.pauseReason === "plan" ? (
                      <Link href="/upgrade" className="underline">
                        Upgrade to resume this watch
                      </Link>
                    ) : (
                      "Paused by unsubscribe request."
                    )}
                  </p>
                )}
                {w.alerts.length > 0 && (
                  <section className="mt-5 border-t pt-4">
                    <h3 className="font-heading mb-3 text-lg font-bold">
                      Price alerts
                    </h3>
                    {hidden > 0 && (
                      <div className="bg-near-soft text-near-ink mb-3 flex flex-wrap items-center gap-2 rounded-xl p-4 text-sm">
                        <LockKeyhole size={16} />
                        {hidden} hidden match{hidden === 1 ? "" : "es"}{" "}
                        <span aria-hidden className="blur-sm select-none">
                          Hotel · $000
                        </span>
                        <Link
                          className="ml-auto font-semibold underline"
                          href="/upgrade"
                        >
                          Upgrade to see
                        </Link>
                      </div>
                    )}
                    {w.alerts
                      .filter((a) => !a.hidden)
                      .map((a) => (
                        <div
                          id={"alert-" + a.id}
                          key={a.id}
                          className="flex flex-wrap items-center justify-between gap-3 py-3"
                        >
                          <div className="min-w-0">
                            <p className="font-medium wrap-anywhere">
                              {a.name} ·{" "}
                              <span className="text-deal font-bold">
                                ${a.price}{" "}
                                <span className="text-muted-foreground text-xs font-normal">
                                  {priceLabel}
                                </span>
                              </span>
                            </p>
                            <p className="text-muted-foreground mt-1 text-sm">
                              {format.format(a.createdAt)}
                              {a.freeCancellation && " · Free cancellation"}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {a.link && (
                              <Button asChild variant="link">
                                <a
                                  href={a.link}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  {a.source ?? "View hotel"}
                                  <ArrowUpRight />
                                </a>
                              </Button>
                            )}
                            {w.kind === "area" &&
                              w.status === "active" &&
                              (traveler ? (
                                <form action={copyHotel.bind(null, a.id)}>
                                  <Button variant="secondary">
                                    Watch this hotel
                                  </Button>
                                </form>
                              ) : (
                                <Button variant="secondary" asChild>
                                  <Link href="/upgrade">
                                    Watch this hotel · Traveler
                                  </Link>
                                </Button>
                              ))}
                          </div>
                        </div>
                      ))}
                  </section>
                )}
                <footer className="mt-5 flex flex-wrap items-center gap-4 border-t pt-4">
                  {(w.status === "active" || w.status === "paused") && (
                    <form action={book.bind(null, w.id)}>
                      <Button variant="outline">Mark booked</Button>
                    </form>
                  )}
                  <details className="ml-auto text-sm">
                    <summary className="text-muted-foreground cursor-pointer">
                      Delete
                    </summary>
                    <form
                      className="mt-2 flex flex-wrap items-center gap-2"
                      action={remove.bind(null, w.id)}
                    >
                      Delete this watch and its alerts?
                      <Button variant="destructive">Confirm deletion</Button>
                    </form>
                  </details>
                </footer>
              </article>
            );
          })}
        </div>
      </main>
    </>
  );
}
