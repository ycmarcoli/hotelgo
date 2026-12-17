import Link from "next/link";

import { Button } from "~/components/ui/button";
import { auth } from "~/server/auth";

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
        <Link
          className="hover:text-deal px-2 text-sm font-medium"
          href="/upgrade"
        >
          Plans
        </Link>
        {session?.user ? (
          <>
            <Link
              className="hover:text-deal px-2 text-sm font-medium"
              href="/dashboard"
            >
              My watches
            </Link>
            <Button asChild variant="ink-outline" size="pill">
              <Link href="/account">Account</Link>
            </Button>
          </>
        ) : (
          <Button asChild variant="ink-outline" size="pill">
            <Link href="/signin">Sign in</Link>
          </Button>
        )}
      </nav>
    </header>
  );
}
