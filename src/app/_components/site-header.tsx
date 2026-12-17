import Link from "next/link";

import { Button } from "~/components/ui/button";

import { LogoMark } from "./icons";

export function SiteHeader() {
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
        <Button
          asChild
          variant="ink-outline"
          size="pill"
          className="px-[18px] font-semibold"
        >
          <Link href="/api/auth/signin">Sign in</Link>
        </Button>
      </nav>
    </header>
  );
}
