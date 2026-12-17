import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import type { Hotel, HotelBadge } from "~/lib/hotels";

import { PinIcon } from "./icons";

const badgeVariant = {
  cheapest: "deal",
  closest: "near",
  savings: "secondary",
} as const satisfies Record<HotelBadge["kind"], string>;

export function HotelCard({
  hotel,
  badge,
}: {
  hotel: Hotel;
  badge: HotelBadge;
}) {
  return (
    <Card className="hover:border-foreground gap-3.5 rounded-[18px] border-[1.5px] p-5 text-base shadow-none ring-0 transition motion-safe:hover:-translate-y-0.5">
      <div className="flex items-center justify-between gap-2">
        <Badge variant={badgeVariant[badge.kind]} size="lg">
          {badge.label}
        </Badge>
        <span className="text-muted-foreground inline-flex items-center gap-1 text-sm">
          <PinIcon size={14} />
          {hotel.distanceMi} mi
        </span>
      </div>
      <div>
        <h3 className="font-heading m-0 text-[21px] font-bold tracking-[-0.01em]">
          {hotel.name}
        </h3>
        <p className="text-muted-foreground mt-0.5 text-sm">
          {hotel.area} ·{" "}
          <strong className="text-foreground">{hotel.rating.toFixed(1)}</strong>{" "}
          guest rating
        </p>
      </div>
      <div className="border-input flex items-end justify-between gap-3 border-t border-dashed pt-3.5">
        <div>
          <p className="flex items-baseline gap-1">
            <span className="font-heading text-deal text-[34px] leading-none font-bold">
              ${hotel.pricePerNight}
            </span>
            <span className="text-muted-foreground text-sm">/ night</span>
          </p>
          <p className="text-muted-foreground mt-1.5 text-[13px]">
            Lowest of {hotel.sitesCompared} sites · next best{" "}
            <s>${hotel.nextBestPrice}</s>
          </p>
        </div>
        <Button asChild size="card" className="flex-none hover:bg-black">
          <a href={hotel.dealUrl}>
            View deal<span className="sr-only"> at {hotel.name}</span>
          </a>
        </Button>
      </div>
    </Card>
  );
}
