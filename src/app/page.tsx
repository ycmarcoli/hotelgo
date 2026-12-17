import Link from "next/link";
import { ArrowRight, BellRing, MapPin, PencilLine } from "lucide-react";
import { SiteHeader } from "~/app/_components/site-header";
import { Button } from "~/components/ui/button";
import { LOWEST_INCLUDES_TAXES } from "~/lib/serpapi/config";
import { startSearchAction } from "./watches/actions";

export default function Home() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto grid max-w-[1200px] items-center gap-12 px-6 pt-10 pb-20 sm:pt-16 lg:grid-cols-[1.3fr_1fr] lg:gap-16 lg:pt-24">
        <section>
          <h1 className="font-heading text-[clamp(2.6rem,5.35vw,4.55rem)] leading-[1.03] font-bold tracking-[-0.045em]">
            Watch hotel prices.
            <br />
            Know when to book.
          </h1>
          <p className="text-muted-foreground mt-6 max-w-lg text-lg leading-relaxed">
            Pick a destination and a nightly budget. We’ll check prices for your
            dates and email you when a hotel fits.
          </p>
          <form action={startSearchAction} className="mt-9">
            <label htmlFor="trip" className="font-semibold">
              Where and when are you going?
            </label>
            <div className="bg-card border-input focus-within:ring-ring/40 mt-3 flex flex-col gap-3 rounded-2xl border p-3 shadow-sm focus-within:ring-3 sm:flex-row sm:items-center">
              <textarea
                id="trip"
                name="trip"
                rows={2}
                maxLength={400}
                required
                className="w-full resize-none px-2 py-1 outline-none"
                placeholder="Lisbon, May 10–14, two adults, a pool and a $150 nightly budget"
              />
              <Button type="submit" size="cta">
                Review trip <ArrowRight />
              </Button>
            </div>
            <Link
              className="mt-4 inline-flex items-center gap-2 text-sm font-medium underline underline-offset-4"
              href="/watches/new"
            >
              <PencilLine size={16} aria-hidden /> Fill in manually
            </Link>
          </form>
        </section>
        <aside
          className="bg-deal-soft text-deal-ink rounded-[2rem] p-5 sm:p-10"
          aria-label="Example hotel price alert"
        >
          <p className="mb-6 flex items-center gap-2 text-xs font-bold tracking-widest uppercase">
            <BellRing size={18} aria-hidden /> Sample price alert
          </p>
          <div className="bg-card text-foreground rounded-2xl p-5 shadow-[0_12px_30px_-15px_#075c3b45] sm:p-7">
            <div className="text-muted-foreground flex items-center gap-2 text-sm">
              <MapPin size={16} aria-hidden />
              Lisbon · May 10–14
            </div>
            <p className="font-heading mt-2 text-2xl font-bold">
              A stay under your budget
            </p>
            <svg viewBox="0 0 320 130" className="my-6 w-full" aria-hidden>
              <path
                d="M0 70H320"
                stroke="currentColor"
                strokeOpacity=".35"
                strokeDasharray="5 5"
              />
              <text x="0" y="90" fontSize="13" fill="currentColor">
                $150 budget
              </text>
              <path
                d="M4 18 55 34 105 16 155 48 203 31 255 87 306 110"
                fill="none"
                stroke="var(--color-deal)"
                strokeWidth="4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="306" cy="110" r="7" fill="var(--color-deal)" />
            </svg>
            <div className="border-t pt-4">
              <strong className="text-deal font-heading text-4xl">$124</strong>{" "}
              per night
              <p className="text-muted-foreground mt-1 text-sm">
                USD · {LOWEST_INCLUDES_TAXES ? "Includes" : "Before"} taxes
                &amp; fees
              </p>
            </div>
          </div>
          <p className="mt-6 text-sm">
            Your first alert is free and includes hotel names, prices and
            booking links.{" "}
            <Link
              href="/upgrade"
              className="font-semibold underline underline-offset-4"
            >
              Compare plans
            </Link>
          </p>
        </aside>
      </main>
    </>
  );
}
