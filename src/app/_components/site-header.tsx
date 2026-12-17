import Link from "next/link";

import { Button } from "~/components/ui/button";
import { auth, signIn, signInProviders } from "~/server/auth";

import { LogoMark } from "./icons";

export async function SiteHeader() {
  const session = await auth();

  return (
    <header className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-6 py-5">
      <Link
        href="/"
        className="text-foreground flex items-center gap-2.5 no-underline"
      >
        <LogoMark />
        <span className="font-heading text-[22px] font-bold tracking-[-0.02em]">
          HotelGo
        </span>
      </Link>
      <nav aria-label="Main" className="flex flex-wrap items-center gap-2">
        <a
          href="#nearby"
          className="text-foreground hover:text-deal px-3.5 py-2.5 text-[15px] font-medium"
        >
          Nearby
        </a>
        {session?.user ? (
          <>
            <span className="text-sm">{session.user.name}</span>
            <Button asChild variant="ink-outline" size="pill">
              <Link href="/api/auth/signout">Sign out</Link>
            </Button>
          </>
        ) : signInProviders.length ? (
          signInProviders.map(({ id, name }) => (
            <form
              key={id}
              action={async () => {
                "use server";
                await signIn(id, { redirectTo: "/" });
              }}
            >
              <Button type="submit" variant="ink-outline" size="pill">
                Sign in with {name}
              </Button>
            </form>
          ))
        ) : (
          <span className="text-muted-foreground text-sm">
            {process.env.NODE_ENV === "development"
              ? "Set up Google sign-in using the instructions in README.md."
              : "Sign-in is currently unavailable."}
          </span>
        )}
      </nav>
    </header>
  );
}
