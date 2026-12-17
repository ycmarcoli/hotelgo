import { and, eq, lte } from "drizzle-orm";
import type { Db } from "~/lib/db/client";
import { validateWatchFilter, type WatchFilter } from "~/lib/filter/schema";
import { canCreateWatch } from "~/lib/plans";
import type { Plan } from "~/lib/types";
import { users, watches } from "~/server/db/schema";

export type CreateOptions = {
  propertyToken?: string;
  hotelName?: string;
  createdVia: "form" | "ai";
};
type CreateResult =
  | { ok: true; watchId: string }
  | {
      ok: false;
      errors: string[];
      reason?: "upgrade_required" | "limit_reached";
    };

export async function createWatch(
  db: Db,
  user: { id: string; plan: Plan },
  filter: WatchFilter,
  opts: CreateOptions,
  today: string,
): Promise<CreateResult> {
  const errors = validateWatchFilter(filter, today);
  if (filter.check_in === today)
    errors.push("Watches end on check-in day. Choose a future check-in date.");
  if (errors.length) return { ok: false, errors };
  return db.transaction(async (tx) => {
    // Serialize slot allocation with other saves and subscription changes.
    const [owner] = await tx
      .select({ plan: users.plan })
      .from(users)
      .where(eq(users.id, user.id))
      .for("update");
    if (!owner) return { ok: false, errors: ["Please sign in again."] };
    // Free expired slots even when the local worker is asleep.
    await tx
      .update(watches)
      .set({ status: "ended" })
      .where(
        and(
          eq(watches.userId, user.id),
          eq(watches.status, "active"),
          lte(watches.checkIn, today),
        ),
      );
    const active = await tx
      .select({ kind: watches.kind })
      .from(watches)
      .where(and(eq(watches.userId, user.id), eq(watches.status, "active")));
    const counts = { area: 0, hotel: 0 };
    for (const row of active) counts[row.kind]++;
    const allowed = canCreateWatch(owner.plan, filter.kind, counts);
    if (!allowed.ok)
      return {
        ...allowed,
        errors: [
          allowed.reason === "upgrade_required"
            ? "Hotel watches require Traveler."
            : `You’ve reached your active ${filter.kind} watch limit.`,
        ],
      };
    const hotel = filter.kind === "hotel";
    if (hotel && (!opts.propertyToken?.trim() || !opts.hotelName?.trim()))
      return { ok: false, errors: ["hotel must be selected"] };
    if (
      hotel &&
      (filter.amenities.length ||
        filter.min_guest_rating ||
        filter.min_hotel_class ||
        filter.free_cancellation_only)
    ) {
      return {
        ok: false,
        errors: [
          "Hotel class, ratings, amenities and cancellation filters are only available for area watches.",
        ],
      };
    }
    const [created] = await tx
      .insert(watches)
      .values({
        userId: user.id,
        kind: filter.kind,
        placeQuery: hotel ? null : filter.place_query.trim(),
        hotelName: hotel ? opts.hotelName : null,
        propertyToken: hotel ? opts.propertyToken : null,
        checkIn: filter.check_in,
        checkOut: filter.check_out,
        adults: filter.adults,
        childrenAges: filter.children_ages,
        maxPricePerNight: filter.max_price_per_night.amount,
        minHotelClass: filter.min_hotel_class,
        minGuestRating: filter.min_guest_rating,
        amenities: filter.amenities,
        freeCancellationOnly: filter.free_cancellation_only,
        createdVia: opts.createdVia,
      })
      .returning({ id: watches.id });
    return { ok: true, watchId: created!.id };
  });
}
