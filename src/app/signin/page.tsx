import { type Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthError } from "next-auth";
import { z } from "zod";

import { LogoMark } from "~/app/_components/icons";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { signInDestination } from "~/lib/session";
import { auth, signIn, signInProviders } from "~/server/auth";

export const metadata: Metadata = { title: "Sign in – HotelGo" };

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{
    callbackUrl?: string;
    sent?: string;
    error?: string;
  }>;
}) {
  const { callbackUrl, sent, error } = await searchParams;
  const redirectTo = signInDestination(callbackUrl);
  if ((await auth())?.user) redirect(redirectTo);

  async function emailSignIn(data: FormData) {
    "use server";
    const email = z
      .string()
      .trim()
      .email()
      .max(255)
      .safeParse(data.get("email"));
    if (email.success) {
      try {
        await signIn("resend", { email: email.data, redirectTo });
      } catch (err) {
        if (!(err instanceof AuthError)) throw err;
      }
    }
    redirect(
      "/signin?error=email&callbackUrl=" + encodeURIComponent(redirectTo),
    );
  }

  return (
    <main className="mx-auto flex min-h-[85vh] max-w-md flex-col justify-center gap-6 px-5 py-10">
      <Link
        href="/"
        className="font-heading mx-auto flex items-center gap-2.5 text-[22px] font-bold tracking-tight"
      >
        <LogoMark /> HotelGo
      </Link>
      <section className="bg-card space-y-6 rounded-3xl border p-7 sm:p-9">
        {sent === "1" ? (
          <>
            <h1 className="font-heading text-3xl font-bold">
              Check your email.
            </h1>
            <p className="text-muted-foreground">
              Open the link we sent to sign in and continue planning your trip.
            </p>
            <Link
              href="/signin"
              className="inline-block font-medium underline underline-offset-4"
            >
              Try another address
            </Link>
          </>
        ) : (
          <>
            <div className="space-y-2">
              <h1 className="font-heading text-3xl font-bold tracking-tight">
                Sign in
              </h1>
              <p className="text-muted-foreground">
                We’ll send price alerts to the email you use here.
              </p>
            </div>
            {error && (
              <p role="alert" className="text-destructive text-sm">
                We couldn’t sign you in. Check your email address and try again.
              </p>
            )}
            {signInProviders.some((p) => p.id === "resend") && (
              <form action={emailSignIn} className="space-y-4">
                <label htmlFor="email" className="block text-sm font-medium">
                  Email address
                </label>
                <Input
                  required
                  name="email"
                  id="email"
                  type="email"
                  autoComplete="email"
                  maxLength={255}
                  placeholder="you@example.com"
                  className="h-12"
                />
                <Button type="submit" size="pill" className="w-full">
                  Email me a sign-in link
                </Button>
              </form>
            )}
            {signInProviders
              .filter((p) => p.id !== "resend")
              .map(({ id, name }) => (
                <form
                  key={id}
                  action={async () => {
                    "use server";
                    await signIn(id, { redirectTo });
                  }}
                >
                  <Button
                    type="submit"
                    size="pill"
                    variant="ink-outline"
                    className="w-full"
                  >
                    Continue with {name}
                  </Button>
                </form>
              ))}
            {!signInProviders.length && (
              <p role="status">Sign-in is currently unavailable.</p>
            )}
          </>
        )}
      </section>
    </main>
  );
}
