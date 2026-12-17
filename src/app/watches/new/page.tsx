import { cookies } from "next/headers";
import { SiteHeader } from "~/app/_components/site-header";
import { requireUser } from "~/lib/session";
import { WatchForm } from "./WatchForm";

export default async function NewWatch({
  searchParams,
}: {
  searchParams: Promise<{ draft?: string }>;
}) {
  const draft = (await searchParams).draft === "1";
  const user = await requireUser(
    draft ? "/watches/new?draft=1" : "/watches/new",
  );
  const cookie = draft && (await cookies()).get("hotelgo-trip")?.value;
  const trip = cookie ? Buffer.from(cookie, "base64url").toString("utf8") : "";
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-3xl px-5 pt-6 pb-20 sm:pt-10">
        <h1 className="font-heading text-4xl font-bold tracking-tight">
          {draft ? "Review your trip" : "Create a price watch"}
        </h1>
        <p className="text-muted-foreground mt-2 mb-7">
          Confirm your dates, guests and nightly budget before we start checking
          prices.
        </p>
        <WatchForm draft={draft} plan={user.plan} trip={trip} />
      </main>
    </>
  );
}
