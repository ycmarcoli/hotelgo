import Link from "next/link";
import { redirect } from "next/navigation";
import { verifyUnsubscribeToken } from "~/lib/email/unsubscribe";
import { applyUnsubscribe } from "~/lib/watches/manage";
import { env } from "~/env";
import { db } from "~/server/db";
import { Button } from "~/components/ui/button";
import { SiteHeader } from "~/app/_components/site-header";

// A GET from an email scanner must not change preferences.
async function confirm(token: string) {
  "use server";
  const payload = verifyUnsubscribeToken(token, env.AUTH_SECRET ?? "");
  if (!payload) redirect("/unsubscribe");
  await applyUnsubscribe(db, payload);
  redirect("/unsubscribe?done=" + (payload.watchId ? "watch" : "all"));
}
export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; done?: string }>;
}) {
  const { token, done } = await searchParams;
  const data =
    typeof token === "string" &&
    verifyUnsubscribeToken(token, env.AUTH_SECRET ?? "");
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-lg px-6 py-20">
        <h1 className="font-heading text-3xl font-bold">
          {data
            ? data.watchId
              ? "Pause this watch?"
              : "Turn off all price alert emails?"
            : done === "watch"
              ? "Your watch is paused."
              : done === "all"
                ? "Alert emails are off."
                : "This link is invalid."}
        </h1>
        {data && token && (
          <form className="my-6 space-y-5" action={confirm.bind(null, token)}>
            <p>
              {data.watchId
                ? "We’ll stop checking this watch. Your other watches will keep running."
                : "Your watches will keep running. You can turn emails back on in your account."}
            </p>
            <Button size="pill" type="submit">
              {data.watchId ? "Pause watch" : "Unsubscribe from all alerts"}
            </Button>
          </form>
        )}
        <Link className="mt-6 inline-block underline" href="/account">
          Account settings
        </Link>
      </main>
    </>
  );
}
