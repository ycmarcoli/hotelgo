import { HotelFinder } from "~/app/_components/hotel-finder";
import { SiteHeader } from "~/app/_components/site-header";

export default function Home() {
  return (
    <div className="bg-background text-foreground min-h-screen">
      <SiteHeader />
      <main>
        <HotelFinder />
      </main>
      <footer className="border-border border-t">
        <div className="text-muted-foreground mx-auto flex max-w-[1200px] flex-wrap justify-between gap-3 px-6 py-6 text-sm">
          <span>© HotelGo</span>
          <span>Prices include taxes and fees where the site shows them.</span>
        </div>
      </footer>
    </div>
  );
}
